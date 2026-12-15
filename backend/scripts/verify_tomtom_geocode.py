"""Verify TomTom Search/Geocoding API using TOMTOM_API_KEY from backend/.env."""

import os
import sys
from pathlib import Path
from urllib.parse import quote

import requests
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def main() -> int:
    api_key = os.getenv("TOMTOM_API_KEY", "").strip()
    if not api_key:
        print("ERROR: TOMTOM_API_KEY is not set in backend/.env.", file=sys.stderr)
        return 1

    query = sys.argv[1] if len(sys.argv) > 1 else "Chicago, IL"
    url = f"https://api.tomtom.com/search/2/geocode/{quote(query)}.json"
    params = {"key": api_key, "limit": 1, "countrySet": "US"}

    resp = requests.get(url, params=params, timeout=15)
    print(f"HTTP {resp.status_code}")
    resp.raise_for_status()

    data = resp.json()
    results = data.get("results", [])
    if not results:
        print("No geocoding results returned.")
        return 1

    top = results[0]
    pos = top.get("position", {})
    addr = top.get("address", {}).get("freeformAddress", "")
    print(f"Query: {query}")
    print(f"Matched: {addr}")
    print(f"Coordinates: lat={pos.get('lat')}, lon={pos.get('lon')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
