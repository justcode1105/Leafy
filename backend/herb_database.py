"""Local herb search with optional Trefle and Perenual enrichment."""

import csv
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote

import requests


class HerbDatabase:
    """Search the bundled medicinal herb dataset and enrich records when possible."""

    CYCLE_DURATIONS = {
        "annual": (90, 120),
        "biennial": (365, 730),
        "perennial": (730, 3650),
        "herbaceous": (60, 120),
    }

    GROWING_GUIDE = {
        "ocimum basilicum": {"duration": (60, 90), "watering": "Every 2-3 days"},
        "mentha spicata": {"duration": (60, 90), "watering": "Every 2-3 days"},
        "ocimum gratissimum": {"duration": (70, 100), "watering": "Every 3-4 days"},
        "ocimum sanctum": {"duration": (70, 100), "watering": "Every 2-3 days"},
        "cymbopogon": {"duration": (90, 120), "watering": "Every 3-4 days"},
        "moringa oleifera": {"duration": (90, 180), "watering": "Every 4-7 days"},
        "aloe vera": {"duration": (180, 365), "watering": "Every 14-21 days"},
        "artemisia vulgaris": {"duration": (90, 120), "watering": "Every 3-4 days"},
        "centella asiatica": {"duration": (60, 90), "watering": "Every 2-3 days"},
        "piper betle": {"duration": (120, 180), "watering": "Every 2-3 days"},
    }

    COMMON_NAME_SCIENTIFIC_NAMES = {
        "marjoram": "Origanum majorana",
        "sweet marjoram": "Origanum majorana",
        "peppermint": "Mentha x piperita",
        "basil": "Ocimum basilicum",
        "rosemary": "Salvia rosmarinus",
        "thyme": "Thymus vulgaris",
        "oregano": "Origanum vulgare",
        "sage": "Salvia officinalis",
        "parsley": "Petroselinum crispum",
        "lavender": "Lavandula angustifolia",
    }

    def __init__(self, csv_path: Optional[str] = None):
        default_path = Path(__file__).parent / "Herbalist" / "medicinal.csv"
        self.csv_path = Path(csv_path or os.getenv(
            "HERB_DATABASE_PATH", default_path))
        self.records = self._load_records()
        self.trefle_key = os.getenv("TREFLE_API_KEY")
        self.perenual_key = os.getenv("PERENUAL_API_KEY")

    def _load_records(self) -> List[Dict[str, Any]]:
        with self.csv_path.open("r", encoding="utf-8-sig", newline="") as file:
            return [self._normalise_record(row, index) for index, row in enumerate(csv.DictReader(file), 1)]

    def get_all(self) -> List[Dict[str, Any]]:
        """Return the bundled herb records for list views and price lookup."""
        return list(self.records)

    @staticmethod
    def _normalise_record(row: Dict[str, str], index: int) -> Dict[str, Any]:
        scientific_name = (row.get("Scientificname") or "").strip()
        common_name = (row.get("Biologicalname") or scientific_name).strip()
        growth_habit = (row.get("GrowthHabit") or "").strip()
        duration_min, duration_max = HerbDatabase._duration_from_habit(
            growth_habit)
        guide = HerbDatabase.GROWING_GUIDE.get(scientific_name.lower(), {})
        duration_min, duration_max = guide.get(
            "duration", (duration_min, duration_max))
        watering = guide.get("watering", HerbDatabase._watering_interval(
            row.get("CommonUses") or ""))
        return {
            "id": f"local-{index}",
            "scientific_name": scientific_name,
            "name": common_name,
            "common_name": common_name,
            "family": (row.get("Family") or "").strip(),
            "medicinal_value": (row.get("Medicinalvalue") or "").strip(),
            "common_uses": (row.get("CommonUses") or "").strip(),
            "active_compounds": (row.get("ActiveCompounds") or "").strip(),
            "toxicity_level": (row.get("ToxicityLevel") or "").strip(),
            "geographical_distribution": (row.get("GeographicalDistribution") or "").strip(),
            "growth_habit": growth_habit,
            "parts_used": (row.get("PartsUsed") or "").strip(),
            "preparation_methods": (row.get("PreparationMethods") or "").strip(),
            "conservation_status": (row.get("ConservationStatus") or "").strip(),
            "interval": HerbDatabase._watering_days(watering),
            "watering": watering,
            "maturityDays": duration_max,
            "growth_duration_days_min": duration_min,
            "growth_duration_days_max": duration_max,
            "image_url": f"https://commons.wikimedia.org/wiki/Special:FilePath/{quote(scientific_name)}.jpg?width=240" if scientific_name else None,
            "source": "local medicinal dataset",
        }

    @staticmethod
    def _duration_from_habit(habit: str) -> Tuple[Optional[int], Optional[int]]:
        habit_lower = habit.lower()
        for cycle, duration in HerbDatabase.CYCLE_DURATIONS.items():
            if cycle in habit_lower:
                return duration
        return None, None

    @staticmethod
    def _watering_interval(text: str) -> int:
        text_lower = text.lower()
        if any(word in text_lower for word in ("succulent", "drought", "dry")):
            return 7
        return 3

    @staticmethod
    def _watering_days(watering: str) -> int:
        if isinstance(watering, int):
            return watering
        numbers = [int(value) for value in watering.split()
                   if value.rstrip('-').isdigit()]
        return numbers[0] if numbers else 3

    def search(self, query: str, limit: int = 8) -> List[Dict[str, Any]]:
        term = query.strip().lower()
        if not term:
            return []

        def score(record: Dict[str, Any]) -> Tuple[int, str]:
            name = record["name"].lower()
            scientific = record["scientific_name"].lower()
            if name.startswith(term) or scientific.startswith(term):
                rank = 0
            elif term in name or term in scientific:
                rank = 1
            elif term in record["family"].lower():
                rank = 2
            else:
                rank = 3
            return rank, name

        matches = [
            record for record in self.records if self._matches(record, term)]
        return sorted(matches, key=score)[: max(1, min(limit, 25))]

    @staticmethod
    def _matches(record: Dict[str, Any], term: str) -> bool:
        searchable = " ".join(
            str(record.get(field, ""))
            for field in ("name", "scientific_name", "family", "common_uses")
        ).lower()
        return term in searchable

    def details(self, scientific_name: str) -> Optional[Dict[str, Any]]:
        record = next(
            (item for item in self.records if item["scientific_name"].lower(
            ) == scientific_name.lower()),
            None,
        )
        if not record:
            return None

        enriched = dict(record)
        trefle = self._fetch_trefle(
            scientific_name) if self.trefle_key else None
        perenual = self._fetch_perenual(
            scientific_name) if self.perenual_key else None
        if trefle:
            enriched.update(
                {key: value for key, value in trefle.items() if value})
        if perenual:
            enriched.update(
                {key: value for key, value in perenual.items() if value})
            if perenual.get("default_image", {}).get("small"):
                enriched["image_url"] = perenual["default_image"]["small"]
        return enriched

    def find_by_name(self, name: str) -> Optional[Dict[str, Any]]:
        """Find a local record by common or scientific name."""
        term = name.strip().lower()
        return next(
            (
                record for record in self.records
                if term == record["name"].lower()
                or term == record["scientific_name"].lower()
                or term in record["name"].lower()
                or term in record["scientific_name"].lower()
            ),
            None,
        )

    def image_for_name(self, name: str) -> str:
        """Return a public herb image URL when the local CSV has no match."""
        record = self.find_by_name(name)
        scientific_name = record["scientific_name"] if record else self.COMMON_NAME_SCIENTIFIC_NAMES.get(
            name.strip().lower(), name.strip()
        )
        return f"https://commons.wikimedia.org/wiki/Special:FilePath/{quote(scientific_name)}.jpg?width=800"

    def _fetch_trefle(self, name: str) -> Optional[Dict[str, Any]]:
        try:
            response = requests.get(
                "https://trefle.io/api/v1/plants/search",
                params={"token": self.trefle_key, "q": name, "limit": 1},
                timeout=8,
            )
            response.raise_for_status()
            plants = response.json().get("data", [])
            return plants[0] if plants else None
        except requests.RequestException:
            return None

    def _fetch_perenual(self, name: str) -> Optional[Dict[str, Any]]:
        try:
            response = requests.get(
                "https://perenual.com/api/species-list",
                params={"key": self.perenual_key, "q": name, "page": 1},
                timeout=8,
            )
            response.raise_for_status()
            plants = response.json().get("data", [])
            return plants[0] if plants else None
        except requests.RequestException:
            return None


herb_database = HerbDatabase()
