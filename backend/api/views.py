"""REST API views for RouteShield."""

from datetime import datetime, timedelta, timezone
import math
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .services.checkpoints import (
    ALLOWED_INTERVALS,
    generate_checkpoints,
    haversine_miles,
    parse_departure_time,
)
from .services.heatmap import generate_corridor_heatmap
from .services.recommendation import recommend_best_route
from .services.risk import evaluate_checkpoint_risk
from .services.routing import (
    RoutingServiceError,
    fetch_truck_routes,
    geocode_location,
)
from .services.weather import fetch_hourly_weather_batch, match_weather_to_eta


@api_view(["GET"])
def health_check(request):
    """Return basic service health status."""
    return Response({"status": "ok", "service": "routeshield-backend"})


@api_view(["GET"])
def geocode_view(request):
    """GET /api/geocode/?q=Chicago, IL"""
    query = request.query_params.get("q", "").strip()
    if not query:
        return Response(
            {"error": "Query parameter 'q' is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    try:
        results = geocode_location(query)
        return Response({"results": results})
    except RoutingServiceError as exc:
        return Response({"error": str(exc)}, status=exc.status_code)


@api_view(["POST"])
def routes_view(request):
    """
    POST /api/routes/
    Body:
      - origin: {lat, lon} or string
      - destination: {lat, lon} or string
      - departure_time: ISO-8601 string
      - load_weight_lb: number
      - interval_miles: 10 | 25 | 50 (default 25)
    """
    data = request.data or {}

    try:
        interval_miles = int(data.get("interval_miles", 25))
    except (TypeError, ValueError):
        return Response(
            {"error": "interval_miles must be an integer (10, 25, or 50)."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if interval_miles not in ALLOWED_INTERVALS:
        return Response(
            {"error": "interval_miles must be 10, 25, or 50."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        raw_weight = float(data.get("load_weight_lb", 0))
        if not math.isfinite(raw_weight) or raw_weight < 0:
            raise ValueError("negative")
        load_unit = str(data.get("load_unit", "lb")).lower().strip()
        if load_unit == "kg":
            load_weight_lb = round(raw_weight * 2.2046226218, 2)
        elif load_unit == "lb":
            load_weight_lb = raw_weight
        else:
            return Response(
                {"error": "load_unit must be 'lb' or 'kg'.", "field": "load"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if load_weight_lb > 200000:
            return Response(
                {
                    "error": "Load weight exceeds maximum supported limit (200,000 lb / 90,718 kg).",
                    "field": "load",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
    except (TypeError, ValueError):
        return Response(
            {
                "error": "Load weight must be a valid non-negative number.",
                "field": "load",
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    departure_raw = data.get("departure_time")
    if not departure_raw or not isinstance(departure_raw, str):
        return Response(
            {
                "error": "Departure date and time is required.",
                "field": "departure",
            },
            status=status.HTTP_400_BAD_REQUEST,
        )
    try:
        departure_utc = parse_departure_time(departure_raw)
    except ValueError:
        return Response(
            {
                "error": "Invalid departure_time format. Use ISO-8601.",
                "field": "departure",
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    now_utc = datetime.now(timezone.utc)
    if departure_utc < now_utc - timedelta(minutes=5):
        nearest = (now_utc + timedelta(hours=1)).replace(
            minute=0, second=0, microsecond=0
        )
        return Response(
            {
                "error": (
                    "Departure time cannot be in the past. "
                    f"Try {nearest.strftime('%Y-%m-%d %H:%M UTC')} or later."
                ),
                "field": "departure",
                "suggested_departure_utc": nearest.isoformat(),
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        origin_pt = _resolve_point(data.get("origin"), "origin")
        dest_pt = _resolve_point(data.get("destination"), "destination")
    except ValueError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except RoutingServiceError as exc:
        return Response({"error": str(exc)}, status=exc.status_code)

    if haversine_miles(
        origin_pt["lon"], origin_pt["lat"], dest_pt["lon"], dest_pt["lat"]
    ) < 0.01:
        return Response(
            {
                "error": "Origin and destination cannot be the same location. Choose a different destination.",
                "field": "destination",
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        routes = fetch_truck_routes(
            origin_pt["lat"],
            origin_pt["lon"],
            dest_pt["lat"],
            dest_pt["lon"],
            max_alternatives=2,
        )
    except RoutingServiceError as exc:
        return Response({"error": str(exc)}, status=exc.status_code)

    # Generate checkpoints for all routes
    all_points: list[tuple[float, float]] = []
    for route in routes:
        cps = generate_checkpoints(
            coordinates=route["geometry"]["coordinates"],
            total_duration_seconds=route["duration_seconds"],
            departure_utc=departure_utc,
            interval_miles=interval_miles,
            travel_time_waypoints=route.pop("travel_time_waypoints", None),
        )
        route["checkpoints"] = cps
        for cp in cps:
            all_points.append((cp["lat"], cp["lon"]))

    # Batch-fetch Open-Meteo forecasts for all checkpoints across all routes
    forecasts = fetch_hourly_weather_batch(all_points, forecast_hours=49)

    for route in routes:
        for cp in route["checkpoints"]:
            fc = forecasts.get((cp["lat"], cp["lon"]), {"available": False})
            weather = match_weather_to_eta(fc, cp["eta_utc"])
            cp["weather"] = weather
            cp["risk"] = evaluate_checkpoint_risk(weather, load_weight_lb)

    recommendation = recommend_best_route(routes)

    return Response(
        {
            "origin": origin_pt,
            "destination": dest_pt,
            "departure_time_utc": departure_utc.isoformat(),
            "load_weight_lb": load_weight_lb,
            "interval_miles": interval_miles,
            "recommendation": recommendation,
            "routes": routes,
        }
    )


@api_view(["POST"])
def weather_heatmap_view(request):
    """
    POST /api/weather/heatmap/
    Body:
      - coordinates: [[lon, lat], ...]
      - grid_size: optional int (2..7, default 5)
    """
    data = request.data or {}
    coordinates = data.get("coordinates")
    if not isinstance(coordinates, list) or len(coordinates) < 2:
        return Response(
            {"error": "coordinates must be a list of at least 2 [lon, lat] points."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        grid_size = int(data.get("grid_size", 5))
    except (TypeError, ValueError):
        grid_size = 5

    try:
        heatmap = generate_corridor_heatmap(coordinates, grid_size=grid_size)
        return Response(heatmap)
    except ValueError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)


def _resolve_point(value, field_name: str) -> dict:
    if isinstance(value, dict) and "lat" in value and "lon" in value:
        return {
            "label": str(value.get("label", f"{value['lat']}, {value['lon']}")),
            "lat": float(value["lat"]),
            "lon": float(value["lon"]),
        }
    if isinstance(value, str) and value.strip():
        matches = geocode_location(value.strip(), limit=1)
        if not matches:
            raise RoutingServiceError(
                f"Could not geocode {field_name}: '{value}'.", status_code=404
            )
        return matches[0]
    raise ValueError(
        f"'{field_name}' must be a location string or {{lat, lon}} object."
    )
