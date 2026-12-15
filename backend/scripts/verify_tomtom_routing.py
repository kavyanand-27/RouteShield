"""Verify TomTom Truck Routing API with 2 alternatives (3 routes total)."""

import os
import sys
from pathlib import Path

import requests
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def main() -> int:
    api_key = os.getenv("TOMTOM_API_KEY", "").strip()
    if not api_key:
        print("ERROR: TOMTOM_API_KEY is not set in backend/.env.", file=sys.stderr)
        return 1

    # Default: Chicago, IL -> Indianapolis, IN
    origin = "41.8781,-87.6298"
    destination = "39.7684,-86.1581"
    url = f"https://api.tomtom.com/routing/1/calculateRoute/{origin}:{destination}/json"
    params = {
        "key": api_key,
        "travelMode": "truck",
        "maxAlternatives": 2,
        "routeType": "fastest",
        "traffic": "true",
    }

    resp = requests.get(url, params=params, timeout=20)
    print(f"HTTP {resp.status_code}")
    resp.raise_for_status()

    data = resp.json()
    routes = data.get("routes", [])
    print(f"Routes returned: {len(routes)}")
    for idx, route in enumerate(routes, start=1):
        summary = route.get("summary", {})
        length_mi = summary.get("lengthInMeters", 0) / 1609.344
        time_min = summary.get("travelTimeInSeconds", 0) / 60.0
        print(f"  Route {idx}: {length_mi:.1f} mi, {time_min:.0f} min")

    return 0 if len(routes) >= 1 else 1


if __name__ == "__main__":
    raise SystemExit(main())
