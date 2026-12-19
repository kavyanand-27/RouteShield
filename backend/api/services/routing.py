"""TomTom geocoding and truck routing service."""

import os
import re
from typing import Any
from urllib.parse import quote

import requests


TOMTOM_GEOCODE_URL = "https://api.tomtom.com/search/2/geocode/{query}.json"
TOMTOM_ROUTE_URL = (
    "https://api.tomtom.com/routing/1/calculateRoute/{origin}:{destination}/json"
)
METERS_PER_MILE = 1609.344


class RoutingServiceError(Exception):
    """Raised when TomTom API configuration or upstream requests fail."""

    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


def _get_api_key() -> str:
    api_key = os.getenv("TOMTOM_API_KEY", "").strip()
    if not api_key:
        raise RoutingServiceError(
            "TOMTOM_API_KEY is not configured on the server.", status_code=500
        )
    return api_key


def geocode_location(query: str, limit: int = 5) -> list[dict[str, Any]]:
    """Geocode a location string using TomTom Search API."""
    cleaned = " ".join(query.split())
    pair = re.fullmatch(r"([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)", cleaned)
    if pair:
        lat, lon = map(float, pair.groups())
        if abs(lat) > 90 or abs(lon) > 180:
            raise RoutingServiceError("Latitude or longitude is out of range.", 400)
        return [{"label": cleaned, "lat": lat, "lon": lon}]
    if not cleaned:
        raise RoutingServiceError("Location query cannot be empty.", status_code=400)

    api_key = _get_api_key()
    url = TOMTOM_GEOCODE_URL.format(query=quote(cleaned, safe=""))
    params = {
        "key": api_key,
        "limit": max(1, min(limit, 10)),
    }

    try:
        resp = requests.get(url, params=params, timeout=15)
        if resp.status_code == 429:
            raise RoutingServiceError("Location search is busy. Please retry shortly.", 429)
        resp.raise_for_status()
        if not resp.json().get("results"):
            # Try fuzzy search for partial names, spelling variants and landmarks.
            resp = requests.get(url.replace("/2/geocode/", "/2/search/", 1),
                                params=params, timeout=10)
            resp.raise_for_status()
    except requests.Timeout as exc:
        raise RoutingServiceError("TomTom geocoding request timed out.", 504) from exc
    except requests.RequestException as exc:
        raise RoutingServiceError("TomTom geocoding request failed.", 502) from exc

    data = resp.json()
    results = []
    for item in data.get("results", []):
        pos = item.get("position", {})
        addr = item.get("address", {})
        if "lat" not in pos or "lon" not in pos:
            continue
        label = addr.get("freeformAddress") or cleaned
        name = item.get("poi", {}).get("name")
        country = addr.get("country")
        if name and name.casefold() not in label.casefold():
            label = f"{name}, {label}"
        if country and not label.casefold().endswith(country.casefold()):
            label = f"{label}, {country}"
        results.append(
            {
                "label": label,
                "lat": float(pos["lat"]),
                "lon": float(pos["lon"]),
                "country": addr.get("countryCode", ""),
                "state": addr.get("countrySubdivision", ""),
                "municipality": addr.get("municipality", ""),
            }
        )
    return results


def _extract_route_name(route: dict[str, Any], index: int, used_names: set[str]) -> str:
    """
    Derive a distinguishable route label from TomTom guidance roadNumbers
    across the entire route, falling back to Route A, Route B, Route C.
    """
    guidance = route.get("guidance", {})
    instructions = guidance.get("instructions", [])
    road_counts: dict[str, int] = {}
    for instr in instructions:
        for rn in instr.get("roadNumbers", []):
            if rn:
                road_counts[rn] = road_counts.get(rn, 0) + 1

    # Sort highways by frequency across the route
    ranked_roads = [
        rn for rn, _ in sorted(road_counts.items(), key=lambda x: -x[1])
    ]
    for rn in ranked_roads:
        if rn not in used_names:
            used_names.add(rn)
            return rn

    if len(ranked_roads) >= 2:
        combo = f"{ranked_roads[0]} / {ranked_roads[1]}"
        if combo not in used_names:
            used_names.add(combo)
            return combo

    fallback = f"Route {chr(ord('A') + index)}"
    used_names.add(fallback)
    return fallback


def _extract_travel_time_waypoints(route: dict[str, Any]) -> list[tuple[float, int]]:
    """
    Extract (cumulative_miles, cumulative_seconds) waypoints from TomTom
    guidance instructions for more accurate ETA interpolation.
    """
    waypoints: list[tuple[float, int]] = [(0.0, 0)]
    instructions = route.get("guidance", {}).get("instructions", [])
    for instr in instructions:
        offset_m = instr.get("routeOffsetInMeters")
        time_s = instr.get("travelTimeInSeconds")
        if offset_m is not None and time_s is not None:
            miles = float(offset_m) / METERS_PER_MILE
            secs = int(time_s)
            if miles > waypoints[-1][0] and secs >= waypoints[-1][1]:
                waypoints.append((miles, secs))
    return waypoints


def fetch_truck_routes(
    origin_lat: float,
    origin_lon: float,
    dest_lat: float,
    dest_lon: float,
    max_alternatives: int = 2,
) -> list[dict[str, Any]]:
    """
    Fetch up to 3 truck routes (1 primary + 2 alternatives) from TomTom Routing API.
    Handles fewer than 3 returned routes gracefully.
    """
    api_key = _get_api_key()
    origin_str = f"{origin_lat},{origin_lon}"
    dest_str = f"{dest_lat},{dest_lon}"
    url = TOMTOM_ROUTE_URL.format(origin=origin_str, destination=dest_str)

    params = {
        "key": api_key,
        "travelMode": "truck",
        "maxAlternatives": max(0, min(max_alternatives, 2)),
        "routeType": "fastest",
        "traffic": "true",
        "instructionsType": "text",
        "sectionType": "traffic",
    }

    try:
        resp = requests.get(url, params=params, timeout=20)
        resp.raise_for_status()
    except requests.Timeout as exc:
        raise RoutingServiceError("TomTom routing request timed out.", 504) from exc
    except requests.RequestException as exc:
        raise RoutingServiceError("TomTom routing request failed.", 502) from exc

    data = resp.json()
    raw_routes = data.get("routes", [])
    if not raw_routes:
        raise RoutingServiceError(
            "No truck routes found between origin and destination.", status_code=404
        )

    parsed_routes: list[dict[str, Any]] = []
    used_names: set[str] = set()
    for idx, route in enumerate(raw_routes):
        summary = route.get("summary", {})
        legs = route.get("legs", [])
        coordinates: list[list[float]] = []
        for leg in legs:
            for pt in leg.get("points", []):
                lat = pt.get("latitude")
                lon = pt.get("longitude")
                if lat is not None and lon is not None:
                    coordinates.append([float(lon), float(lat)])

        if len(coordinates) < 2:
            continue

        distance_miles = float(summary.get("lengthInMeters", 0)) / METERS_PER_MILE
        duration_seconds = int(summary.get("travelTimeInSeconds", 0))

        parsed_routes.append(
            {
                "id": f"route-{idx + 1}",
                "name": _extract_route_name(route, idx, used_names),
                "distance_miles": round(distance_miles, 2),
                "duration_seconds": duration_seconds,
                "duration_minutes": round(duration_seconds / 60.0, 1),
                "travel_time_waypoints": _extract_travel_time_waypoints(route),
                "geometry": {
                    "type": "LineString",
                    "coordinates": coordinates,
                },
            }
        )

    if not parsed_routes:
        raise RoutingServiceError(
            "TomTom returned routes without usable geometry.", status_code=502
        )

    return parsed_routes
