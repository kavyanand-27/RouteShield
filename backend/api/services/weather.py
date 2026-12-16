"""Weather service with Open-Meteo primary, WeatherAPI.com fallback, and caching."""

import logging
import os
import time
from datetime import datetime, timezone
from typing import Any

import requests
from django.core.cache import cache

logger = logging.getLogger(__name__)

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
WEATHERAPI_URL = "https://api.weatherapi.com/v1/forecast.json"
WEATHER_CACHE_TTL_SECONDS = 900  # 15 minutes
OPEN_METEO_COOLDOWN_KEY = "weather:open_meteo:cooldown"
OPEN_METEO_COOLDOWN_SECONDS = 1800  # 30 minutes


def _cache_key(lat: float, lon: float) -> str:
    return f"weather:v1:{round(lat, 2)}:{round(lon, 2)}"


def _fetch_weatherapi_point(
    lat: float, lon: float, forecast_hours: int
) -> dict[str, Any]:
    """Fetch and normalize hourly forecast from WeatherAPI.com."""
    api_key = os.getenv("WEATHERAPI_KEY", "").strip()
    if not api_key:
        logger.warning("WEATHERAPI_KEY is not configured; cannot use fallback.")
        return {"available": False, "hourly": {}}

    days = max(1, min(3, (forecast_hours + 23) // 24))
    params = {
        "key": api_key,
        "q": f"{lat:.2f},{lon:.2f}",
        "days": days,
        "aqi": "no",
        "alerts": "no",
    }

    try:
        resp = requests.get(WEATHERAPI_URL, params=params, timeout=15)
        if resp.status_code >= 400:
            logger.warning(
                "WeatherAPI error status=%s reason=%s",
                resp.status_code,
                resp.text[:200].replace("\n", " "),
            )
            return {"available": False, "hourly": {}}
        data = resp.json()
    except (requests.RequestException, ValueError) as exc:
        logger.warning("WeatherAPI request exception error=%s", type(exc).__name__)
        return {"available": False, "hourly": {}}

    times: list[str] = []
    winds: list[float | None] = []
    rains: list[float | None] = []
    snows: list[float | None] = []

    now_utc = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)

    for day in data.get("forecast", {}).get("forecastday", []):
        for hr in day.get("hour", []):
            epoch = hr.get("time_epoch")
            if epoch is None:
                continue
            dt_utc = datetime.fromtimestamp(int(epoch), tz=timezone.utc)
            if dt_utc < now_utc:
                continue

            times.append(dt_utc.strftime("%Y-%m-%dT%H:%M"))
            wind_val = hr.get("wind_mph")
            precip_val = hr.get("precip_in")
            snow_cm_val = hr.get("snow_cm")

            winds.append(float(wind_val) if wind_val is not None else None)
            snow_in = (
                round(float(snow_cm_val) / 2.54, 2)
                if snow_cm_val is not None
                else None
            )
            snows.append(snow_in)

            if precip_val is None:
                rains.append(None)
            else:
                precip_in = float(precip_val)
                if snow_in is not None and snow_in > 0:
                    will_rain = int(hr.get("will_it_rain") or 0)
                    if will_rain == 0:
                        rains.append(0.0)
                    else:
                        rains.append(round(max(0.0, precip_in - snow_in * 0.1), 2))
                else:
                    rains.append(round(precip_in, 2))

            if len(times) >= forecast_hours:
                break
        if len(times) >= forecast_hours:
            break

    if not times:
        return {"available": False, "hourly": {}}

    return {
        "available": True,
        "hourly": {
            "time": times,
            "wind_speed_10m": winds,
            "rain": rains,
            "snowfall": snows,
        },
    }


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
    in_cooldown = bool(cache.get(OPEN_METEO_COOLDOWN_KEY))

    if not in_cooldown:
        chunk_size = 15
        headers = {"User-Agent": "RouteShield/1.0"}

        for start in range(0, len(unique_pts), chunk_size):
            if cache.get(OPEN_METEO_COOLDOWN_KEY):
                break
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
                    if resp.status_code == 429:
                        snippet = resp.text[:200].replace("\n", " ")
                        logger.warning(
                            "Open-Meteo HTTP 429; entering %ss cooldown. batch_size=%s reason=%s",
                            OPEN_METEO_COOLDOWN_SECONDS,
                            len(chunk_pts),
                            snippet,
                        )
                        cache.set(
                            OPEN_METEO_COOLDOWN_KEY, True, OPEN_METEO_COOLDOWN_SECONDS
                        )
                        payload = None
                        break
                    if resp.status_code >= 500:
                        snippet = resp.text[:200].replace("\n", " ")
                        logger.warning(
                            "Open-Meteo upstream status=%s batch_size=%s attempt=%s reason=%s",
                            resp.status_code,
                            len(chunk_pts),
                            attempt + 1,
                            snippet,
                        )
                        time.sleep(0.5 * (attempt + 1))
                        continue
                    if resp.status_code >= 400:
                        snippet = resp.text[:200].replace("\n", " ")
                        logger.warning(
                            "Open-Meteo client error status=%s batch_size=%s reason=%s",
                            resp.status_code,
                            len(chunk_pts),
                            snippet,
                        )
                        payload = None
                        break
                    payload = resp.json()
                    break
                except (requests.RequestException, ValueError) as exc:
                    logger.warning(
                        "Open-Meteo request exception batch_size=%s attempt=%s error=%s",
                        len(chunk_pts),
                        attempt + 1,
                        type(exc).__name__,
                    )
                    if attempt == 2:
                        payload = None

            if payload is None:
                continue

            items = payload if isinstance(payload, list) else [payload]
            for key, item in zip(chunk_keys, items):
                hourly = item.get("hourly", {}) if isinstance(item, dict) else {}
                times = hourly.get("time", [])
                if not times:
                    reason = (
                        item.get("reason", "empty hourly.time")
                        if isinstance(item, dict)
                        else "invalid payload"
                    )
                    logger.warning(
                        "Open-Meteo missing hourly data key=%s batch_size=%s reason=%s",
                        key,
                        len(chunk_pts),
                        str(reason)[:200],
                    )
                else:
                    entry = {"available": True, "hourly": hourly}
                    cache.set(key, entry, WEATHER_CACHE_TTL_SECONDS)
                    fetched_by_key[key] = entry

    # Fallback to WeatherAPI.com for any points not fulfilled by Open-Meteo
    for key, (lat, lon) in uncached_by_key.items():
        if key not in fetched_by_key:
            entry = _fetch_weatherapi_point(lat, lon, forecast_hours)
            if entry.get("available"):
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

    if best_diff > 5400:  # > 1.5 hours outside available forecast coverage
        return {
            "available": False,
            "wind_mph": None,
            "rain_in_hr": None,
            "snow_in_hr": None,
            "forecast_time_utc": None,
        }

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
        "wind_mph": round(float(wind), 1) if wind is not None else None,
        "rain_in_hr": round(float(rain), 2) if rain is not None else None,
        "snow_in_hr": round(float(snow), 2) if snow is not None else None,
        "forecast_time_utc": times[best_idx],
    }
