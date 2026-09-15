"""Live price scraping for configured Zimbabwean grocery retailers.

Configure PRICE_SOURCES_JSON or the TM_STORE_URL/GREENS_STORE_URL variables
with public retailer category/search pages. Prices are never generated locally.
"""

import asyncio
import json
import os
import re
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Any, Dict, List, Optional
from urllib.parse import quote_plus, urljoin

import httpx


PRICE_PATTERN = re.compile(
    r"(?:(?:USD|US\$|ZWL|ZW\$)\s*)?\d{1,3}(?:[,.]\d{3})*(?:\.\d{1,2})?")


class StoreSource:
    def __init__(self, name: str, url: str):
        self.name = name
        self.url = url


class ProductCardParser(HTMLParser):
    """Collect visible product-card text and links from ordinary HTML pages."""

    def __init__(self):
        super().__init__()
        self.cards: List[Dict[str, str]] = []
        self._stack: List[Dict[str, Any]] = []
        self._link: Optional[str] = None

    def handle_starttag(self, tag: str, attrs: List[tuple[str, Optional[str]]]):
        attributes = dict(attrs)
        classes = attributes.get("class", "") or ""
        marker = f"{classes} {attributes.get('data-testid', '')}".lower()
        is_card = tag in {"article", "li"} or any(
            token in marker for token in ("product", "item", "card", "listing")
        )
        if is_card:
            self._stack.append(
                {"name": [], "price": [], "url": "", "image": ""})
        if self._stack and tag == "a" and attributes.get("href"):
            self._stack[-1]["url"] = attributes["href"]
        if self._stack and tag == "img" and attributes.get("src"):
            self._stack[-1]["image"] = attributes["src"]

    def handle_data(self, data: str):
        if self._stack:
            text = " ".join(data.split())
            if text:
                self._stack[-1]["name"].append(text)
                self._stack[-1]["price"].extend(PRICE_PATTERN.findall(text))

    def handle_endtag(self, tag: str):
        if self._stack and tag in {"article", "li", "div"}:
            card = self._stack.pop()
            text = " ".join(card["name"])
            prices = card["price"]
            if text and prices:
                self.cards.append(
                    {"text": text, "price": prices[0], "url": card["url"], "image": card["image"]})


def _configured_sources() -> List[StoreSource]:
    raw_sources = os.getenv("PRICE_SOURCES_JSON", "").strip()
    if raw_sources:
        try:
            values = json.loads(raw_sources)
            return [StoreSource(item["name"], item["url"]) for item in values if item.get("name") and item.get("url")]
        except (ValueError, TypeError, KeyError):
            return []

    sources = []
    for name, variable in (("TM", "TM_STORE_URL"), ("Greens", "GREENS_STORE_URL")):
        url = os.getenv(variable, "").strip()
        if url:
            sources.append(StoreSource(name, url))
    return sources


def _money_value(value: Any) -> Optional[float]:
    if isinstance(value, dict):
        value = value.get("price")
    if isinstance(value, (int, float)):
        return float(value)
    if not isinstance(value, str):
        return None
    match = PRICE_PATTERN.search(value.replace(",", ""))
    return float(match.group(0)) if match else None


def _walk_json_ld(value: Any, query: str, source: StoreSource, page_url: str) -> List[Dict[str, Any]]:
    found: List[Dict[str, Any]] = []
    if isinstance(value, list):
        for item in value:
            found.extend(_walk_json_ld(item, query, source, page_url))
        return found
    if not isinstance(value, dict):
        return found

    item_type = value.get("@type", "")
    is_product = item_type == "Product" or (
        isinstance(item_type, str) and "Product" in item_type)
    if is_product:
        name = str(value.get("name", "")).strip()
        price = _money_value(value.get("offers"))
        if name and price is not None and query.lower() in name.lower():
            found.append({
                "store": source.name,
                "product": name,
                "price": price,
                "currency": value.get("offers", {}).get("priceCurrency", "") if isinstance(value.get("offers"), dict) else "",
                "url": urljoin(page_url, value.get("url", page_url)),
                "image": urljoin(page_url, value.get("image", "")) if value.get("image") else None,
                "verified": True,
            })

    for child in value.values():
        found.extend(_walk_json_ld(child, query, source, page_url))
    return found


def _json_ld_prices(html: str, query: str, source: StoreSource, page_url: str) -> List[Dict[str, Any]]:
    results = []
    for raw in re.findall(r"<script[^>]+type=[\"']application/ld\+json[\"'][^>]*>(.*?)</script>", html, re.I | re.S):
        try:
            results.extend(_walk_json_ld(
                json.loads(raw), query, source, page_url))
        except json.JSONDecodeError:
            continue
    return results


async def _scrape_source(client: httpx.AsyncClient, source: StoreSource, query: str) -> Dict[str, Any]:
    page_url = source.url.format(query=quote_plus(query))
    result = {
        "store": source.name,
        "source_url": page_url,
        "status": "unavailable",
        "prices": [],
        "message": "No verified matching price was found.",
    }
    try:
        response = await client.get(page_url)
        response.raise_for_status()
        html = response.text
        prices = _json_ld_prices(html, query, source, page_url)
        if not prices:
            parser = ProductCardParser()
            parser.feed(html)
            for card in parser.cards:
                if query.lower() in card["text"].lower():
                    value = _money_value(card["price"])
                    if value is not None:
                        prices.append({
                            "store": source.name,
                            "product": card["text"][:160],
                            "price": value,
                            "currency": "",
                            "url": urljoin(page_url, card["url"] or page_url),
                            "image": urljoin(page_url, card["image"]) if card["image"] else None,
                            "verified": True,
                        })
        result["prices"] = prices[:20]
        if prices:
            result["status"] = "ok"
            result["message"] = "Live price scraped from the retailer page."
        else:
            result["message"] = "The page was reachable, but no matching structured price was found."
    except (httpx.HTTPError, UnicodeError) as error:
        result["message"] = f"Store unavailable: {error.__class__.__name__}."
    return result


async def scrape_prices(query: str) -> Dict[str, Any]:
    query = query.strip()
    sources = _configured_sources()
    if not query:
        return {"query": "", "checked_at": datetime.now(timezone.utc).isoformat(), "sources": [], "prices": [], "message": "Enter a herb name to check retailer prices."}
    if not sources:
        return {"query": query, "checked_at": datetime.now(timezone.utc).isoformat(), "sources": [], "prices": [], "message": "No retailer URLs configured. Set PRICE_SOURCES_JSON, TM_STORE_URL, or GREENS_STORE_URL."}

    async with httpx.AsyncClient(
        timeout=httpx.Timeout(12.0, connect=5.0),
        follow_redirects=True,
        headers={
            "User-Agent": "Leafy price research bot/1.0; contact your site administrator"},
    ) as client:
        sources_result = await asyncio.gather(*[_scrape_source(client, source, query) for source in sources])
    prices = [price for source in sources_result for price in source["prices"]]
    return {
        "query": query,
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "sources": sources_result,
        "prices": prices,
        "message": "Live retailer results are shown with their source URLs." if prices else "No live verified prices were returned.",
    }
