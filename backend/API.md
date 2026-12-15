# RouteShield Backend API Reference

Base URL (local dev): `http://127.0.0.1:8000/api/`

## 1. Health Check
`GET /api/health/`

Response `200 OK`:
```json
{
  "status": "ok",
  "service": "routeshield-backend"
}
```

## 2. Geocode Location
`GET /api/geocode/?q=Chicago,%20IL`

Response `200 OK`:
```json
{
  "results": [
    {
      "label": "Chicago, IL",
      "lat": 41.883229,
      "lon": -87.632398,
      "country": "US",
      "state": "IL",
      "municipality": "Chicago"
    }
  ]
}
```

## 3. Analyze Truck Routes
`POST /api/routes/`

Request Body:
```json
{
  "origin": "Chicago, IL",
  "destination": "Indianapolis, IN",
  "departure_time": "2026-12-16T08:00:00-06:00",
  "load_weight_lb": 32000,
  "interval_miles": 25
}
```
- `origin` / `destination`: string or `{"lat": number, "lon": number, "label"?: string}`
- `interval_miles`: `10`, `25`, or `50` (default `25`)

Response `200 OK`:
```json
{
  "origin": { "label": "Chicago, IL", "lat": 41.883229, "lon": -87.632398 },
  "destination": { "label": "Indianapolis, IN", "lat": 39.7684, "lon": -86.1581 },
  "departure_time_utc": "2026-12-16T14:00:00+00:00",
  "load_weight_lb": 32000.0,
  "interval_miles": 25,
  "recommendation": {
    "recommended_route_id": "route-1",
    "no_travel_advised": false,
    "insufficient_forecast_coverage": false,
    "reason": "Selected I-65 S (183.46 mi, 175.2 min): 0.0 Severe mi, 0.0 High mi, avg risk 1.0."
  },
  "routes": [
    {
      "id": "route-1",
      "name": "I-65 S",
      "distance_miles": 183.46,
      "duration_seconds": 10512,
      "duration_minutes": 175.2,
      "recommended": true,
      "geometry": {
        "type": "LineString",
        "coordinates": [[-87.6324, 41.8832], "..."]
      },
      "risk_summary": {
        "has_no_travel": false,
        "insufficient_forecast_coverage": false,
        "highest_risk": "Low",
        "severe_miles": 0.0,
        "high_miles": 0.0,
        "moderate_miles": 0.0,
        "low_miles": 183.48,
        "unknown_miles": 0.0,
        "average_risk_score": 1.0
      },
      "checkpoints": [
        {
          "index": 0,
          "lat": 41.883229,
          "lon": -87.632398,
          "mile_marker": 0.0,
          "segment_miles": 0.0,
          "eta_utc": "2026-12-16T14:00:00+00:00",
          "is_origin": true,
          "is_destination": false,
          "weather": {
            "available": true,
            "wind_mph": 8.4,
            "rain_in_hr": 0.0,
            "snow_in_hr": 0.0,
            "forecast_time_utc": "2026-12-16T14:00"
          },
          "risk": {
            "level": "Low",
            "score": 1,
            "reasons": ["All conditions within Low thresholds..."]
          }
        }
      ]
    }
  ]
}
```

## 4. Corridor Weather Heatmap (0–48h Slider)
`POST /api/weather/heatmap/`

Request Body:
```json
{
  "coordinates": [[-87.6324, 41.8832], [-86.1581, 39.7684]],
  "grid_size": 5
}
```

Response `200 OK`:
- Returns `forecast_hours: 49` (hours `0` through `48` inclusive).
```json
{
  "bounds": { "min_lat": 39.4184, "max_lat": 42.2332, "min_lon": -87.9824, "max_lon": -85.8081 },
  "forecast_hours": 49,
  "frames": [
    {
      "hour_offset": 0,
      "time_utc": "2026-12-15T17:00",
      "points": [
        { "lat": 39.4184, "lon": -87.9824, "wind_mph": 6.2, "rain_in_hr": 0.0, "snow_in_hr": 0.0 }
      ]
    }
  ]
}
```
