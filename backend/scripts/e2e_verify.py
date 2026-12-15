"""End-to-end verification of RouteShield Phase 02 REST APIs."""

import os
import sys
import time
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

import django  # noqa: E402

django.setup()

from rest_framework.test import APIClient  # noqa: E402


def main() -> int:
    client = APIClient(HTTP_HOST="localhost")

    t0 = time.perf_counter()
    r_geo = client.get("/api/geocode/", {"q": "Chicago, IL"})
    t_geo = time.perf_counter() - t0
    geo_data = r_geo.json()
    print(
        f"GET /api/geocode/ -> {r_geo.status_code} in {t_geo:.2f}s, "
        f"results={len(geo_data.get('results', []))}"
    )

    t0 = time.perf_counter()
    r_routes = client.post(
        "/api/routes/",
        {
            "origin": "Chicago, IL",
            "destination": "Indianapolis, IN",
            "departure_time": "2026-12-16T08:00:00-06:00",
            "load_weight_lb": 32000,
            "interval_miles": 25,
        },
        format="json",
    )
    t_routes = time.perf_counter() - t0
    data = r_routes.json()
    print(f"POST /api/routes/ -> {r_routes.status_code} in {t_routes:.2f}s")
    print("Recommendation:", data.get("recommendation"))
    for rt in data.get("routes", []):
        print(
            f"  {rt['id']} ({rt['name']}): {rt['distance_miles']} mi, "
            f"{rt['duration_minutes']} min, checkpoints={len(rt['checkpoints'])}, "
            f"summary={rt['risk_summary']}"
        )

    coords = data["routes"][0]["geometry"]["coordinates"]
    t0 = time.perf_counter()
    r_heat = client.post(
        "/api/weather/heatmap/",
        {"coordinates": coords, "grid_size": 5},
        format="json",
    )
    t_heat = time.perf_counter() - t0
    hdata = r_heat.json()
    pts = len(hdata["frames"][0]["points"]) if hdata.get("frames") else 0
    print(
        f"POST /api/weather/heatmap/ -> {r_heat.status_code} in {t_heat:.2f}s, "
        f"frames={hdata.get('forecast_hours')}, points_per_frame={pts}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
