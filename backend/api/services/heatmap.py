"""Corridor weather heatmap service for 0-48h forecast slider."""

from datetime import datetime, timedelta, timezone
from typing import Any

from .weather import fetch_hourly_weather_batch


def generate_corridor_heatmap(
    coordinates: list[list[float]],
    grid_size: int = 5,
    forecast_hours: int = 49,
) -> dict[str, Any]:
    """
    Build a 0-48h corridor weather grid from route coordinates.
    Returns all hourly frames in one response so the frontend slider
    can scrub without making additional API calls.
    """
    if not coordinates:
        raise ValueError("coordinates cannot be empty.")

    lons = [pt[0] for pt in coordinates]
    lats = [pt[1] for pt in coordinates]

    min_lon, max_lon = min(lons), max(lons)
    min_lat, max_lat = min(lats), max(lats)

    # Pad bounding box slightly (~0.35 deg) to cover the corridor
    pad = 0.35
    min_lon -= pad
    max_lon += pad
    min_lat -= pad
    max_lat += pad

    grid_size = max(2, min(grid_size, 7))
    lat_step = (max_lat - min_lat) / (grid_size - 1)
    lon_step = (max_lon - min_lon) / (grid_size - 1)

    grid_points: list[tuple[float, float]] = []
    for i in range(grid_size):
        for j in range(grid_size):
            lat = round(min_lat + i * lat_step, 4)
            lon = round(min_lon + j * lon_step, 4)
            grid_points.append((lat, lon))

    forecasts = fetch_hourly_weather_batch(grid_points, forecast_hours=forecast_hours)

    # Cached points may start at different hours. Keep every grid slot.
    start = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    frames: list[dict[str, Any]] = []
    for offset in range(forecast_hours):
        stamp = (start + timedelta(hours=offset)).strftime("%Y-%m-%dT%H:%M")
        points = []
        for pt in grid_points:
            fc = forecasts.get(pt, {})
            hourly = fc.get("hourly", {}) if fc.get("available") else {}
            times = hourly.get("time", [])
            index = times.index(stamp) if stamp in times else None
            point = {"lat": pt[0], "lon": pt[1]}
            for field, source in (("wind_mph", "wind_speed_10m"),
                                  ("rain_in_hr", "rain"), ("snow_in_hr", "snowfall")):
                values = hourly.get(source) or []
                value = values[index] if index is not None and index < len(values) else None
                point[field] = float(value) if value is not None else None
            points.append(point)
        frames.append({"hour_offset": offset, "time_utc": stamp, "points": points})

    return {
        "bounds": {
            "min_lat": round(min_lat, 4),
            "max_lat": round(max_lat, 4),
            "min_lon": round(min_lon, 4),
            "max_lon": round(max_lon, 4),
        },
        "forecast_hours": len(frames),
        "frames": frames,
    }
