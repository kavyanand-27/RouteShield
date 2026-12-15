"""Checkpoint generation and ETA interpolation along route geometry."""

import math
from datetime import datetime, timedelta, timezone
from typing import Any

EARTH_RADIUS_MILES = 3958.7613
ALLOWED_INTERVALS = {10, 25, 50}


def haversine_miles(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    """Calculate great-circle distance in miles between two (lon, lat) points."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)

    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return EARTH_RADIUS_MILES * c


def parse_departure_time(departure_str: str) -> datetime:
    """Parse ISO-8601 departure string into a timezone-aware UTC datetime."""
    cleaned = departure_str.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _interpolate_eta_seconds(
    target_mile: float,
    total_miles: float,
    total_duration_seconds: int,
    waypoints: list[tuple[float, int]] | None,
) -> float:
    """Interpolate elapsed travel seconds using TomTom waypoints if available."""
    if waypoints and len(waypoints) >= 2:
        for i in range(1, len(waypoints)):
            m1, t1 = waypoints[i - 1]
            m2, t2 = waypoints[i]
            if target_mile <= m2:
                if m2 > m1:
                    ratio = max(0.0, min(1.0, (target_mile - m1) / (m2 - m1)))
                    return t1 + ratio * (t2 - t1)
                return float(t1)
        # Beyond last waypoint, scale remaining distance to total_duration_seconds
        last_m, last_t = waypoints[-1]
        if total_miles > last_m and total_duration_seconds > last_t:
            ratio = max(0.0, min(1.0, (target_mile - last_m) / (total_miles - last_m)))
            return last_t + ratio * (total_duration_seconds - last_t)
        return float(total_duration_seconds)

    progress = target_mile / total_miles if total_miles > 0 else 0.0
    return total_duration_seconds * progress


def generate_checkpoints(
    coordinates: list[list[float]],
    total_duration_seconds: int,
    departure_utc: datetime,
    interval_miles: int = 25,
    travel_time_waypoints: list[tuple[float, int]] | None = None,
) -> list[dict[str, Any]]:
    """
    Generate checkpoints at `interval_miles` (10, 25, or 50) along `coordinates`.
    Always includes origin (mile 0.0) and destination (total miles).
    Calculates each checkpoint's ETA proportionally to cumulative distance.
    """
    if interval_miles not in ALLOWED_INTERVALS:
        raise ValueError(f"interval_miles must be one of {sorted(ALLOWED_INTERVALS)}")
    if len(coordinates) < 2:
        raise ValueError("Route must contain at least 2 coordinates.")

    # Precompute cumulative distances along the polyline
    cum_distances: list[float] = [0.0]
    for i in range(1, len(coordinates)):
        lon1, lat1 = coordinates[i - 1]
        lon2, lat2 = coordinates[i]
        seg = haversine_miles(lon1, lat1, lon2, lat2)
        cum_distances.append(cum_distances[-1] + seg)

    total_miles = cum_distances[-1]
    if total_miles <= 0:
        lon0, lat0 = coordinates[0]
        return [
            {
                "index": 0,
                "lat": lat0,
                "lon": lon0,
                "mile_marker": 0.0,
                "segment_miles": 0.0,
                "eta_utc": departure_utc.isoformat(),
                "is_origin": True,
                "is_destination": True,
            }
        ]

    # Build target mile markers: 0, interval, 2*interval, ..., total_miles
    targets: list[float] = [0.0]
    next_mile = float(interval_miles)
    while next_mile < total_miles - 0.5:
        targets.append(next_mile)
        next_mile += float(interval_miles)
    targets.append(total_miles)

    checkpoints: list[dict[str, Any]] = []
    seg_idx = 0

    for idx, target_mile in enumerate(targets):
        while (
            seg_idx < len(cum_distances) - 2
            and cum_distances[seg_idx + 1] < target_mile
        ):
            seg_idx += 1

        d_start = cum_distances[seg_idx]
        d_end = cum_distances[seg_idx + 1]
        lon1, lat1 = coordinates[seg_idx]
        lon2, lat2 = coordinates[seg_idx + 1]

        if d_end > d_start:
            ratio = max(0.0, min(1.0, (target_mile - d_start) / (d_end - d_start)))
        else:
            ratio = 0.0

        lon = lon1 + ratio * (lon2 - lon1)
        lat = lat1 + ratio * (lat2 - lat1)

        elapsed_seconds = _interpolate_eta_seconds(
            target_mile, total_miles, total_duration_seconds, travel_time_waypoints
        )
        eta_dt = departure_utc + timedelta(seconds=elapsed_seconds)
        prev_mile = checkpoints[-1]["mile_marker"] if checkpoints else 0.0
        segment_miles = round(target_mile - prev_mile, 2)

        checkpoints.append(
            {
                "index": idx,
                "lat": round(lat, 6),
                "lon": round(lon, 6),
                "mile_marker": round(target_mile, 2),
                "segment_miles": segment_miles,
                "eta_utc": eta_dt.isoformat(),
                "is_origin": idx == 0,
                "is_destination": idx == len(targets) - 1,
            }
        )

    return checkpoints
