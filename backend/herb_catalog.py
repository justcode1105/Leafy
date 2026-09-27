"""Small, deployable starter herb catalog used by the garden search API."""

from __future__ import annotations

import time
from typing import Any
from urllib.parse import quote

import httpx


INATURALIST_TAXA_URL = "https://api.inaturalist.org/v1/taxa"
PLANTAE_TAXON_ID = 47126
REMOTE_CACHE_SECONDS = 6 * 60 * 60
_remote_search_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}
_remote_taxa_by_id: dict[int, dict[str, Any]] = {}

_HERBS: list[dict[str, Any]] = [
    {
        "id": "aloe-vera",
        "name": "Aloe Vera",
        "scientific_name": "Aloe barbadensis miller",
        "family": "Asphodelaceae",
        "growth_habit": "Succulent",
        "growth_duration_days_min": 180,
        "growth_duration_days_max": 365,
        "watering": "Every 14 days; allow the soil to dry between watering",
        "interval": 14,
        "sunlight": "Bright indirect light",
        "soil": "Well-draining sandy soil",
        "common_uses": "Skin care, ornamental plant",
        "medicinal_value": "Traditionally used topically for minor skin soothing; avoid ingesting unprocessed aloe latex.",
        "active_compounds": "Aloin, polysaccharides",
        "toxicity_level": "Moderate",
        "parts_used": "Inner leaf gel",
        "preparation_methods": "Fresh inner gel for topical use",
        "summary": "A drought-tolerant succulent commonly grown for its soothing inner leaf gel.",
        "uses": ["Skin soothing", "Ornamental plant"],
        "sunlight_label": "Bright indirect light",
    },
    {
        "id": "lemongrass",
        "name": "Lemongrass",
        "scientific_name": "Cymbopogon citratus",
        "family": "Poaceae",
        "growth_habit": "Perennial grass",
        "growth_duration_days_min": 90,
        "growth_duration_days_max": 120,
        "watering": "Every 3 days; keep soil lightly moist",
        "interval": 3,
        "sunlight": "Full sun",
        "soil": "Loose, fertile, well-drained soil",
        "common_uses": "Culinary seasoning, tea infusion",
        "medicinal_value": "Commonly used as a culinary herb and in traditional tea infusions.",
        "active_compounds": "Citral, essential oils",
        "toxicity_level": "Low",
        "parts_used": "Leaves and stems",
        "preparation_methods": "Fresh or dried leaves steeped as tea; stems used in cooking",
        "summary": "A fragrant, warm-climate grass used in cooking and herbal tea.",
        "uses": ["Tea infusion", "Cooking", "Aromatic garden plant"],
        "sunlight_label": "Full sun",
    },
    {
        "id": "mint",
        "name": "Mint",
        "scientific_name": "Mentha spp.",
        "family": "Lamiaceae",
        "growth_habit": "Perennial herb",
        "growth_duration_days_min": 60,
        "growth_duration_days_max": 90,
        "watering": "Every 2 days; keep soil evenly moist",
        "interval": 2,
        "sunlight": "Partial sun",
        "soil": "Rich, moist soil; grow in a container to limit spreading",
        "common_uses": "Culinary seasoning, tea infusion",
        "medicinal_value": "Aromatic leaves are commonly used in food and herbal infusions.",
        "active_compounds": "Menthol, volatile oils",
        "toxicity_level": "Low",
        "parts_used": "Leaves",
        "preparation_methods": "Fresh leaves used in food or steeped as tea",
        "summary": "A fast-spreading aromatic herb for teas and cooking; containers help control its growth.",
        "uses": ["Tea", "Cooking", "Aromatic garden plant"],
        "sunlight_label": "Partial sun",
    },
    {
        "id": "basil",
        "name": "Basil",
        "scientific_name": "Ocimum basilicum",
        "family": "Lamiaceae",
        "growth_habit": "Annual herb",
        "growth_duration_days_min": 60,
        "growth_duration_days_max": 90,
        "watering": "Every 2 days; keep lightly moist",
        "interval": 2,
        "sunlight": "Warm, bright light",
        "soil": "Rich, well-drained loam",
        "common_uses": "Culinary seasoning, tea infusion",
        "medicinal_value": "A popular culinary herb; traditional uses vary by region.",
        "active_compounds": "Eugenol, linalool",
        "toxicity_level": "Low",
        "parts_used": "Leaves",
        "preparation_methods": "Fresh leaves used in cooking or steeped as tea",
        "summary": "A warm-season culinary herb that benefits from regular harvesting of its tips.",
        "uses": ["Cooking", "Tea", "Aromatic garden plant"],
        "sunlight_label": "Warm, bright light",
    },
    {
        "id": "rosemary",
        "name": "Rosemary",
        "scientific_name": "Salvia rosmarinus",
        "family": "Lamiaceae",
        "growth_habit": "Perennial shrub",
        "growth_duration_days_min": 90,
        "growth_duration_days_max": 120,
        "watering": "Every 5 days; let the soil dry slightly between watering",
        "interval": 5,
        "sunlight": "Full sun",
        "soil": "Sandy, well-drained soil",
        "common_uses": "Culinary seasoning, ornamental plant",
        "medicinal_value": "A fragrant culinary herb traditionally used in food and infusions.",
        "active_compounds": "Rosmarinic acid, essential oils",
        "toxicity_level": "Low",
        "parts_used": "Leaves",
        "preparation_methods": "Fresh or dried leaves used in cooking",
        "summary": "A woody, drought-tolerant aromatic herb suited to sunny, well-drained sites.",
        "uses": ["Cooking", "Aromatic garden plant", "Pollinator-friendly planting"],
        "sunlight_label": "Full sun",
    },
    {
        "id": "thyme",
        "name": "Thyme",
        "scientific_name": "Thymus vulgaris",
        "family": "Lamiaceae",
        "growth_habit": "Perennial herb",
        "growth_duration_days_min": 90,
        "growth_duration_days_max": 120,
        "watering": "Every 4 days; avoid waterlogged soil",
        "interval": 4,
        "sunlight": "Full sun",
        "soil": "Light, well-drained soil",
        "common_uses": "Culinary seasoning, tea infusion",
        "medicinal_value": "A culinary herb traditionally used in food and infusions.",
        "active_compounds": "Thymol, carvacrol",
        "toxicity_level": "Low",
        "parts_used": "Leaves",
        "preparation_methods": "Fresh or dried leaves used in cooking or steeped as tea",
        "summary": "A compact aromatic herb that grows best with sunshine and good drainage.",
        "uses": ["Cooking", "Tea", "Aromatic garden plant"],
        "sunlight_label": "Full sun",
    },
    {
        "id": "coriander",
        "name": "Coriander",
        "scientific_name": "Coriandrum sativum",
        "family": "Apiaceae",
        "growth_habit": "Annual herb",
        "growth_duration_days_min": 40,
        "growth_duration_days_max": 60,
        "watering": "Every 2 days; keep soil evenly moist",
        "interval": 2,
        "sunlight": "Partial sun",
        "soil": "Moist, fertile, well-drained soil",
        "common_uses": "Culinary seasoning, fresh garnish",
        "medicinal_value": "A widely used culinary herb; traditional uses vary by region.",
        "active_compounds": "Linalool, flavonoids",
        "toxicity_level": "Low",
        "parts_used": "Leaves and seeds",
        "preparation_methods": "Fresh leaves used as garnish; dried seeds used as spice",
        "summary": "A quick-growing herb harvested for fresh leaves and aromatic seeds.",
        "uses": ["Cooking", "Fresh garnish", "Seeds as spice"],
        "sunlight_label": "Partial sun",
    },
    {
        "id": "catnip",
        "name": "Catnip",
        "scientific_name": "Nepeta cataria",
        "family": "Lamiaceae",
        "growth_habit": "Perennial herb",
        "growth_duration_days_min": 90,
        "growth_duration_days_max": 120,
        "watering": "Every 4 days; water when the surface begins to dry",
        "interval": 4,
        "sunlight": "Full sun to partial shade",
        "soil": "Moderately fertile, well-drained soil",
        "common_uses": "Ornamental plant, tea infusion",
        "medicinal_value": "An aromatic plant sometimes used in traditional herbal infusions.",
        "active_compounds": "Nepetalactone, essential oils",
        "toxicity_level": "Low",
        "parts_used": "Leaves and flowering tops",
        "preparation_methods": "Leaves may be dried for aromatic sachets or infusions",
        "summary": "A hardy aromatic herb that attracts cats and can be grown in a garden bed or pot.",
        "uses": ["Ornamental plant", "Aromatic garden plant", "Traditional infusion"],
        "sunlight_label": "Full sun to partial shade",
    },
]


def _regional_profile(
    slug: str,
    name: str,
    scientific_name: str,
    family: str,
    aliases: list[str],
    *,
    summary: str = "A plant grown in African gardens; verify growing needs for your local climate.",
    uses: list[str] | None = None,
) -> dict[str, Any]:
    """Create a curated searchable profile without inventing medicinal facts."""
    return {
        "id": slug,
        "name": name,
        "scientific_name": scientific_name,
        "family": family,
        "aliases": aliases,
        "growth_habit": "Plant",
        "growth_duration_days_min": None,
        "growth_duration_days_max": None,
        "watering": "Water according to local rainfall, soil, and horticultural guidance",
        "interval": 3,
        "sunlight": "Check local growing guidance for this species",
        "soil": "Check local growing guidance for this species",
        "common_uses": "Traditional and culinary uses vary by region; verify with reliable local sources",
        "medicinal_value": "No medicinal or safety claims are supplied here. Confirm identity and consult reliable local sources before use.",
        "active_compounds": "Not supplied",
        "toxicity_level": "Unknown",
        "parts_used": "Not supplied",
        "preparation_methods": "Not supplied",
        "summary": summary,
        "uses": uses or [],
        "sunlight_label": "Check local growing guidance",
    }


_REGIONAL_HERBS = [
    _regional_profile("zumbani", "Zumbani", "Lippia javanica", "Verbenaceae", [
                      "fever tea", "musukusuku"], summary="A southern African aromatic shrub; frequently called fever tea in regional sources.", uses=["Traditional aromatic infusion", "Hedging"]),
    _regional_profile("african-wormwood", "African Wormwood", "Artemisia afra", "Asteraceae",
                      ["African sage", "umhlonyane", "mhlonyane"], summary="A strongly aromatic southern African shrub known by several regional names.", uses=["Aromatic garden plant", "Traditional use; verify locally"]),
    _regional_profile("african-basil", "African Basil", "Ocimum gratissimum", "Lamiaceae",
                      ["clove basil", "wild basil", "rumbudzi"], summary="A warm-climate aromatic basil grown for its fragrant leaves.", uses=["Cooking", "Aromatic garden plant"]),
    _regional_profile("moringa", "Moringa", "Moringa oleifera", "Moringaceae", [
                      "drumstick tree", "murungai", "moringa tree"], summary="A drought-tolerant edible-leaved tree grown in tropical and subtropical regions.", uses=["Food plant", "Shade tree"]),
    _regional_profile("rooibos", "Rooibos", "Aspalathus linearis", "Fabaceae", [
                      "red bush", "redbush tea"], summary="A fynbos shrub native to South Africa; cultivation is climate- and soil-specific.", uses=["Herbal infusion"]),
    _regional_profile("african-potato", "African Potato", "Hypoxis hemerocallidea", "Hypoxidaceae",
                      ["yellow stars", "star flower"], summary="A southern African geophyte; wild populations may be vulnerable to harvesting pressure.", uses=["Indigenous garden plant"]),
    _regional_profile("buchu", "Buchu", "Agathosma betulina", "Rutaceae", [
                      "round-leaf buchu"], summary="A fragrant shrub from the Cape Floristic Region with specialized cultivation needs.", uses=["Aromatic garden plant"]),
    _regional_profile("imphepho", "Imphepho", "Helichrysum odoratissimum", "Asteraceae", [
                      "everlasting", "strawflower"], summary="An aromatic southern African everlasting; common names can refer to multiple Helichrysum species.", uses=["Aromatic garden plant"]),
    _regional_profile("african-ginger", "African Ginger", "Siphonochilus aethiopicus", "Zingiberaceae",
                      ["wild ginger", "isifudu"], summary="A southern African ginger relative; check local conservation guidance before sourcing.", uses=["Indigenous garden plant"]),
    _regional_profile("devils-claw", "Devil's Claw", "Harpagophytum procumbens", "Pedaliaceae",
                      ["grapple plant", "wood spider"], summary="A Kalahari-region plant that should only be sourced from responsible, traceable cultivation.", uses=["Indigenous garden plant"]),
    _regional_profile("baobab", "Baobab", "Adansonia digitata", "Malvaceae", [
                      "upside-down tree", "muwuyu", "umkhomo"], summary="An iconic African tree with edible fruit; requires ample space and a warm climate.", uses=["Food plant", "Shade tree"]),
    _regional_profile("marula", "Marula", "Sclerocarya birrea", "Anacardiaceae", [
                      "mupfura", "morula", "umganu"], summary="A culturally important southern African fruit tree suited to warm, dry regions.", uses=["Food plant", "Shade tree"]),
    _regional_profile("wild-garlic", "Wild Garlic", "Tulbaghia violacea", "Amaryllidaceae",
                      ["society garlic", "isihaqa"], summary="A hardy southern African bulb with garlic-scented leaves and flowers.", uses=["Edible leaves", "Ornamental plant"]),
    _regional_profile("african-dream-root", "African Dream Root", "Silene capensis", "Caryophyllaceae",
                      ["ubulawu"], summary="A southern African plant with culturally specific use; identification and safety require care.", uses=["Indigenous garden plant"]),
    _regional_profile("oregano", "Oregano", "Origanum vulgare", "Lamiaceae", [
                      "wild marjoram"], summary="A sun-loving Mediterranean culinary herb that prefers well-drained soil.", uses=["Cooking", "Aromatic garden plant"]),
    _regional_profile("lavender", "Lavender", "Lavandula angustifolia", "Lamiaceae", [
                      "English lavender"], summary="A fragrant Mediterranean shrub that prefers full sun and well-drained soil.", uses=["Aromatic garden plant", "Pollinator-friendly planting"]),
    _regional_profile("sage", "Common Sage", "Salvia officinalis", "Lamiaceae", [
                      "garden sage"], summary="A drought-tolerant culinary shrub suited to sunny, well-drained sites.", uses=["Cooking", "Aromatic garden plant"]),
    _regional_profile("chamomile", "German Chamomile", "Matricaria chamomilla", "Asteraceae", [
                      "German chamomile", "mayweed"], summary="An annual flowering herb grown for its flowers and pollinator value.", uses=["Aromatic garden plant", "Traditional infusion; verify locally"]),
    _regional_profile("parsley", "Parsley", "Petroselinum crispum", "Apiaceae", [
                      "garden parsley"], summary="A biennial culinary herb usually grown as an annual in gardens.", uses=["Cooking", "Fresh garnish"]),
    _regional_profile("dill", "Dill", "Anethum graveolens", "Apiaceae", [
                      "dill weed"], summary="An annual culinary herb whose leaves and seeds are used in cooking.", uses=["Cooking", "Pollinator-friendly planting"]),
    _regional_profile("fennel", "Fennel", "Foeniculum vulgare", "Apiaceae", [
                      "common fennel"], summary="A tall aromatic herb grown for leaves, seeds, and sometimes its bulb.", uses=["Cooking", "Pollinator-friendly planting"]),
]

_REGIONAL_ALIASES = {
    alias.casefold(): profile["scientific_name"]
    for profile in _REGIONAL_HERBS
    for alias in profile["aliases"]
}


def _with_compatibility_fields(herb: dict[str, Any]) -> dict[str, Any]:
    """Add legacy client aliases while returning a fresh object."""
    result = dict(herb)
    if herb.get("inat_taxon_id"):
        return result
    result["common_name"] = herb["name"]
    result["growth_duration_days"] = herb["growth_duration_days_max"]
    result["maturityDays"] = herb["growth_duration_days_max"]
    result["image_url"] = (
        f"https://commons.wikimedia.org/wiki/Special:FilePath/"
        f"{quote(herb['scientific_name'])}.jpg?width=800"
    )
    result["source"] = "Leafy starter catalog"
    result["growingConditions"] = {
        "sunlight": herb["sunlight"],
        "watering": herb["watering"],
        "soil": herb["soil"],
    }
    return result


def all_herbs() -> list[dict[str, Any]]:
    return [_with_compatibility_fields(herb) for herb in _HERBS + _REGIONAL_HERBS]


def find_herb(identifier: str | int) -> dict[str, Any] | None:
    term = str(identifier).strip().casefold()
    for herb in _HERBS + _REGIONAL_HERBS:
        if term in {str(herb["id"]).casefold(), str(herb["name"]).casefold(), str(herb["scientific_name"]).casefold()}:
            return _with_compatibility_fields(herb)
    return None


def search_local_herbs(query: str = "", limit: int = 8) -> list[dict[str, Any]]:
    term = str(query or "").strip().casefold()
    if not term:
        return []

    alias_scientific_name = _REGIONAL_ALIASES.get(term)
    if alias_scientific_name:
        alias_matches = [
            herb for herb in _REGIONAL_HERBS
            if herb["scientific_name"].casefold() == alias_scientific_name.casefold()
        ]
        if alias_matches:
            return [_with_compatibility_fields(herb) for herb in alias_matches]

    def rank(herb: dict[str, Any]) -> tuple[int, str]:
        name = str(herb["name"]).casefold()
        scientific = str(herb["scientific_name"]).casefold()
        if name.startswith(term) or scientific.startswith(term):
            return 0, name
        if term in name or term in scientific:
            return 1, name
        return 2, name

    matches = [
        herb for herb in _HERBS + _REGIONAL_HERBS
        if term in " ".join([
            str(herb["name"]), str(herb["scientific_name"]),
            str(herb["family"]), str(herb["summary"]),
            str(herb["common_uses"]),
            " ".join(herb.get("aliases", [])),
        ]).casefold()
    ]
    safe_limit = max(1, min(int(limit), 25))
    return [_with_compatibility_fields(herb) for herb in sorted(matches, key=rank)[:safe_limit]]


def _normalize_inaturalist_taxon(taxon: dict[str, Any]) -> dict[str, Any] | None:
    scientific_name = str(taxon.get("name") or "").strip()
    common_name = str(taxon.get("preferred_common_name") or "").strip()
    if not scientific_name:
        return None

    common_name = common_name or scientific_name
    taxon_id = int(taxon["id"])
    photo = taxon.get("default_photo") or {}
    # Only surface iNaturalist photos explicitly marked for open-data use.
    image_url = photo.get("medium_url") if "inaturalist-open-data.s3.amazonaws.com" in str(
        photo.get("medium_url") or "") else None
    herb = {
        "id": f"inat-{taxon_id}",
        "inat_taxon_id": taxon_id,
        "name": common_name,
        "scientific_name": scientific_name,
        "matched_term": str(taxon.get("matched_term") or common_name),
        "family": "",
        "growth_habit": str(taxon.get("rank") or "Plant"),
        "growth_duration_days_min": None,
        "growth_duration_days_max": None,
        "watering": "Ask a local grower or extension service for species-specific watering guidance",
        "interval": 3,
        "sunlight": "Check local growing guidance for this species",
        "soil": "Check local growing guidance for this species",
        "common_uses": "Not supplied by the taxonomy provider",
        "medicinal_value": "No medicinal claims are supplied by the taxonomy provider. Verify uses with reliable local sources.",
        "active_compounds": "Not supplied",
        "toxicity_level": "Unknown",
        "parts_used": "Not supplied",
        "preparation_methods": "Not supplied",
        "summary": "Taxonomy and common-name information from iNaturalist. Growing and medicinal guidance has not been independently verified.",
        "uses": [],
        "sunlight_label": "Check local growing guidance",
        "image_url": image_url,
        "attribution": photo.get("attribution") if image_url else None,
        "source": "iNaturalist plant taxonomy",
        "source_url": f"https://www.inaturalist.org/taxa/{taxon_id}",
    }
    return _with_compatibility_fields(herb)


async def search_inaturalist_plants(query: str, limit: int = 12) -> list[dict[str, Any]]:
    """Search iNaturalist's global Plantae taxonomy for regional and Western names."""
    term = str(query or "").strip()
    if len(term) < 2:
        return []

    cache_key = term.casefold()
    cached = _remote_search_cache.get(cache_key)
    if cached and time.monotonic() - cached[0] < REMOTE_CACHE_SECONDS:
        return cached[1][:max(1, min(int(limit), 25))]

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(6.0, connect=3.0)) as client:
            response = await client.get(
                INATURALIST_TAXA_URL,
                params={
                    "q": term,
                    "taxon_id": PLANTAE_TAXON_ID,
                    "rank": "species",
                    "per_page": max(1, min(int(limit), 25)),
                },
                headers={"Accept": "application/json",
                         "User-Agent": "LeafyGardenApp/1.0 (https://leafyzw.vercel.app)"},
            )
            response.raise_for_status()
            payload = response.json()
        results = []
        for taxon in payload.get("results", []):
            normalized = _normalize_inaturalist_taxon(taxon)
            if not normalized:
                continue
            searchable = " ".join((
                normalized["name"], normalized["scientific_name"],
                normalized["matched_term"],
            )).casefold()
            if cache_key not in searchable:
                continue
            results.append(normalized)
        for taxon in payload.get("results", []):
            normalized = _normalize_inaturalist_taxon(taxon)
            if normalized:
                _remote_taxa_by_id[normalized["inat_taxon_id"]] = normalized
        _remote_search_cache[cache_key] = (time.monotonic(), results)
        return results
    except (httpx.HTTPError, ValueError, TypeError) as error:
        print(f"iNaturalist plant search failed for {term!r}: {error}")
        return []


async def search_herbs(query: str = "", limit: int = 8) -> list[dict[str, Any]]:
    """Search local gardening profiles and a global plant taxonomy catalog."""
    term = str(query or "").strip()
    safe_limit = max(1, min(int(limit), 25))
    if not term:
        return []

    local_matches = search_local_herbs(term, safe_limit)
    remote_matches = await search_inaturalist_plants(term, safe_limit)
    seen = {item["scientific_name"].casefold() for item in local_matches}
    combined = list(local_matches)
    for item in remote_matches:
        scientific_name = item["scientific_name"].casefold()
        if scientific_name not in seen:
            seen.add(scientific_name)
            combined.append(item)
        if len(combined) >= safe_limit:
            break
    return combined[:safe_limit]


async def find_herb_async(identifier: str | int) -> dict[str, Any] | None:
    """Find local herbs immediately or resolve a previously searched iNaturalist taxon."""
    herb = find_herb(identifier)
    if herb:
        return herb
    term = str(identifier).strip()
    if term.startswith("inat-"):
        try:
            taxon_id = int(term.removeprefix("inat-"))
        except ValueError:
            return None
        if taxon_id in _remote_taxa_by_id:
            return _remote_taxa_by_id[taxon_id]
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(6.0, connect=3.0)) as client:
                response = await client.get(
                    f"{INATURALIST_TAXA_URL}/{taxon_id}",
                    headers={"Accept": "application/json",
                             "User-Agent": "LeafyGardenApp/1.0 (https://leafyzw.vercel.app)"},
                )
                response.raise_for_status()
            payload = response.json()
            taxon = payload.get("results", [{}])[
                0] if payload.get("results") else payload
            herb = _normalize_inaturalist_taxon(taxon)
            if herb:
                _remote_taxa_by_id[taxon_id] = herb
            return herb
        except (httpx.HTTPError, ValueError, TypeError) as error:
            print(
                f"iNaturalist taxon detail lookup failed for {taxon_id}: {error}")
    return None
