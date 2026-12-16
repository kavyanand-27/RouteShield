"""Open-Meteo hourly weather service with batching and caching."""

from datetime import datetime, timezone
from typing import Any

import requests
from django.core.cache import cache

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
WEATHER_CACHE_TTL_SECONDS = 900  # 15 minutes


def _cache_key(lat: float, lon: float) -> str:
    return f"weather:v1:{round(lat, 2)}:{round(lon, 2)}"


def fetch_hourly_weather_batch(
    points: list[tuple[float, float]],
    forecast_hours: int = 49,
) -> dict[tuple[float, float], dict[str, Any]]:
    """
    Fetch Open-Meteo forecasts (mph, inch/hr) for a list of (lat, lon) points.
    Deduplicates by rounded (lat, lon) cache key and batches uncached points
    into a single Open-Meteo request.
    """
    results: dict[tuple[float, float], dict[str, Any]] = {}
    uncached_by_key: dict[str, tuple[float, float]] = {}
    pt_to_key: dict[tuple[float, float], str] = {}

    for lat, lon in points:
        key = _cache_key(lat, lon)
        pt_to_key[(lat, lon)] = key
        cached = cache.get(key)
        if cached is not None:
            results[(lat, lon)] = cached
        elif key not in uncached_by_key:
            uncached_by_key[key] = (round(lat, 2), round(lon, 2))

    if not uncached_by_key:
        return results

    unique_pts = list(uncached_by_key.values())
    unique_keys = list(uncached_by_key.keys())

    fetched_by_key: dict[str, dict[str, Any]] = {}
    chunk_size = 15
    headers = {"User-Agent": "RouteShield/1.0"}

    for start in range(0, len(unique_pts), chunk_size):
        chunk_pts = unique_pts[start : start + chunk_size]
        chunk_keys = unique_keys[start : start + chunk_size]

        lats = ",".join(f"{lat:.2f}" for lat, _ in chunk_pts)
        lons = ",".join(f"{lon:.2f}" for _, lon in chunk_pts)
        params = {
            "latitude": lats,
            "longitude": lons,
            "hourly": "wind_speed_10m,rain,snowfall",
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "forecast_hours": max(1, min(forecast_hours, 168)),
            "timezone": "UTC",
        }

        payload = None
        for attempt in range(3):
            try:
                resp = requests.get(
                    OPEN_METEO_URL, params=params, headers=headers, timeout=20
                )
                if resp.status_code == 429 or resp.status_code >= 500:
                    import time

                    time.sleep(0.5 * (attempt + 1))
                    continue
                resp.raise_for_status()
                payload = resp.json()
                break
            except requests.RequestException:
                if attempt == 2:
                    payload = None

        if payload is None:
            for key in chunk_keys:
                fetched_by_key[key] = {"available": False, "hourly": {}}
            continue

        items = payload if isinstance(payload, list) else [payload]
        for key, item in zip(chunk_keys, items):
            hourly = item.get("hourly", {}) if isinstance(item, dict) else {}
            times = hourly.get("time", [])
            if not times:
                fetched_by_key[key] = {"available": False, "hourly": {}}
            else:
                entry = {"available": True, "hourly": hourly}
                cache.set(key, entry, WEATHER_CACHE_TTL_SECONDS)
                fetched_by_key[key] = entry

    for pt, key in pt_to_key.items():
        if pt not in results:
            results[pt] = fetched_by_key.get(key, {"available": False, "hourly": {}})

    return results


def match_weather_to_eta(
    forecast: dict[str, Any], eta_utc_iso: str
) -> dict[str, Any]:
    """
    Match a checkpoint's UTC ETA to the nearest Open-Meteo hourly slot.
    Returns available=False if forecast data is missing or out of range.
    """
    if not forecast.get("available"):
        return {
            "available": False,
            "wind_mph": None,
            "rain_in_hr": None,
            "snow_in_hr": None,
            "forecast_time_utc": None,
        }

    hourly = forecast.get("hourly", {})
    times: list[str] = hourly.get("time", [])
    winds: list[float | None] = hourly.get("wind_speed_10m", [])
    rains: list[float | None] = hourly.get("rain", [])
    snows: list[float | None] = hourly.get("snowfall", [])

    if not times:
        return {
            "available": False,
            "wind_mph": None,
            "rain_in_hr": None,
            "snow_in_hr": None,
            "forecast_time_utc": None,
        }

    eta_dt = datetime.fromisoformat(eta_utc_iso.replace("Z", "+00:00")).astimezone(
        timezone.utc
    )

    best_idx = 0
    best_diff = float("inf")
    for idx, t_str in enumerate(times):
        slot_dt = datetime.fromisoformat(t_str).replace(tzinfo=timezone.utc)
        diff = abs((slot_dt - eta_dt).total_seconds())
        if diff < best_diff:
            best_diff = diff
            best_idx = idx

    wind = winds[best_idx] if best_idx < len(winds) else None
    rain = rains[best_idx] if best_idx < len(rains) else None
    snow = snows[best_idx] if best_idx < len(snows) else None

    if wind is None and rain is None and snow is None:
        return {
            "available": False,
            "wind_mph": None,
            "rain_in_hr": None,
            "snow_in_hr": None,
            "forecast_time_utc": times[best_idx],
        }

    return {
        "available": True,
        "wind_mph": round(float(wind or 0.0), 1),
        "rain_in_hr": round(float(rain or 0.0), 2),
        "snow_in_hr": round(float(snow or 0.0), 2),
        "forecast_time_utc": times[best_idx],
    }
