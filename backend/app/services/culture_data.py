"""Structured, source-linked records for the public culture directory."""

import json
from pathlib import Path


_DATA_FILE = Path(__file__).resolve().parents[1] / "data" / "culture_items.json"
CULTURE_ITEMS = json.loads(_DATA_FILE.read_text(encoding="utf-8"))


def find_culture_item(item_id: str):
    return next((item for item in CULTURE_ITEMS if item["id"] == item_id), None)


def search_culture_items(*, q: str = "", item_type: str = "", category: str = "", region: str = ""):
    query = q.strip().casefold()
    region_query = region.strip().casefold()
    results = []
    for item in CULTURE_ITEMS:
        if item_type and item["type"] != item_type:
            continue
        if category and item["category"] != category:
            continue
        if region_query and region_query not in item["region"].casefold():
            continue
        searchable = " ".join((
            item["name"], item["category_label"], item["subcategory"], item["region"],
            item["description"], item["cultural_background"], item["verification_status"],
            " ".join(item["modern_design_ideas"]),
        )).casefold()
        if query and query not in searchable:
            continue
        results.append(item)
    return results
