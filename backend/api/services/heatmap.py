"""Corridor weather heatmap service for 0-48h forecast slider."""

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

    # Determine common time axis from first available point
    times: list[str] = []
    for pt in grid_points:
        fc = forecasts.get(pt, {})
        if fc.get("available"):
            times = fc["hourly"].get("time", [])
            if times:
                break

    frames: list[dict[str, Any]] = []
    for hour_idx, t_str in enumerate(times[:forecast_hours]):
        points_data: list[dict[str, Any]] = []
        for pt in grid_points:
            fc = forecasts.get(pt, {})
            if not fc.get("available"):
                continue
            hourly = fc["hourly"]
            winds = hourly.get("wind_speed_10m", [])
            rains = hourly.get("rain", [])
            snows = hourly.get("snowfall", [])
            points_data.append(
                {
                    "lat": pt[0],
                    "lon": pt[1],
                    "wind_mph": round(float(winds[hour_idx] or 0.0), 1)
                    if hour_idx < len(winds)
                    else 0.0,
                    "rain_in_hr": round(float(rains[hour_idx] or 0.0), 2)
                    if hour_idx < len(rains)
                    else 0.0,
                    "snow_in_hr": round(float(snows[hour_idx] or 0.0), 2)
                    if hour_idx < len(snows)
                    else 0.0,
                }
            )
        frames.append(
            {
                "hour_offset": hour_idx,
                "time_utc": t_str,
                "points": points_data,
            }
        )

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
