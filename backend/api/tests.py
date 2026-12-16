"""Automated tests for RouteShield risk, checkpoint, and recommendation engines."""

from datetime import datetime, timezone
from django.test import SimpleTestCase

from api.services.checkpoints import generate_checkpoints, parse_departure_time
from api.services.recommendation import recommend_best_route
from api.services.risk import (
    classify_rain,
    classify_snow,
    classify_wind,
    evaluate_checkpoint_risk,
)


class RiskClassificationTests(SimpleTestCase):
    def test_wind_thresholds(self):
        self.assertEqual(classify_wind(24.9), "Low")
        self.assertEqual(classify_wind(25.0), "Moderate")
        self.assertEqual(classify_wind(34.9), "Moderate")
        self.assertEqual(classify_wind(35.0), "High")
        self.assertEqual(classify_wind(44.9), "High")
        self.assertEqual(classify_wind(45.0), "Severe")
        self.assertEqual(classify_wind(54.9), "Severe")
        self.assertEqual(classify_wind(55.0), "No Travel")

    def test_rain_thresholds(self):
        self.assertEqual(classify_rain(0.09), "Low")
        self.assertEqual(classify_rain(0.10), "Moderate")
        self.assertEqual(classify_rain(0.24), "Moderate")
        self.assertEqual(classify_rain(0.25), "High")
        self.assertEqual(classify_rain(0.49), "High")
        self.assertEqual(classify_rain(0.50), "Severe")
        self.assertEqual(classify_rain(1.00), "Severe")
        self.assertEqual(classify_rain(1.01), "No Travel")

    def test_snow_thresholds(self):
        self.assertEqual(classify_snow(0.49), "Low")
        self.assertEqual(classify_snow(0.5), "Moderate")
        self.assertEqual(classify_snow(0.99), "Moderate")
        self.assertEqual(classify_snow(1.0), "High")
        self.assertEqual(classify_snow(1.99), "High")
        self.assertEqual(classify_snow(2.0), "Severe")
        self.assertEqual(classify_snow(3.0), "Severe")
        self.assertEqual(classify_snow(3.1), "No Travel")

    def test_load_weight_rules(self):
        # >= 55 mph -> No Travel for any load
        res = evaluate_checkpoint_risk(
            {"available": True, "wind_mph": 55.0, "rain_in_hr": 0.0, "snow_in_hr": 0.0},
            load_weight_lb=10000,
        )
        self.assertEqual(res["level"], "No Travel")

        # 45-54 mph + > 30,000 lb -> No Travel
        res_heavy = evaluate_checkpoint_risk(
            {"available": True, "wind_mph": 46.0, "rain_in_hr": 0.0, "snow_in_hr": 0.0},
            load_weight_lb=32000,
        )
        self.assertEqual(res_heavy["level"], "No Travel")

        # 45-54 mph + <= 30,000 lb -> Severe (not No Travel)
        res_light = evaluate_checkpoint_risk(
            {"available": True, "wind_mph": 46.0, "rain_in_hr": 0.0, "snow_in_hr": 0.0},
            load_weight_lb=28000,
        )
        self.assertEqual(res_light["level"], "Severe")

        # 35-44 mph + > 40,000 lb -> Severe
        res_very_heavy = evaluate_checkpoint_risk(
            {"available": True, "wind_mph": 38.0, "rain_in_hr": 0.0, "snow_in_hr": 0.0},
            load_weight_lb=42000,
        )
        self.assertEqual(res_very_heavy["level"], "Severe")

    def test_unavailable_weather_never_assumes_low_risk(self):
        res = evaluate_checkpoint_risk({"available": False}, load_weight_lb=20000)
        self.assertEqual(res["level"], "Unknown")
        self.assertIsNone(res["score"])


class CheckpointGenerationTests(SimpleTestCase):
    def test_checkpoints_and_etas(self):
        # ~69 miles per degree of latitude
        coords = [[-87.6298, 41.8781], [-87.6298, 40.8781]]
        dep = parse_departure_time("2026-12-16T08:00:00-06:00")
        cps = generate_checkpoints(
            coords, total_duration_seconds=3600, departure_utc=dep, interval_miles=25
        )
        self.assertTrue(cps[0]["is_origin"])
        self.assertTrue(cps[-1]["is_destination"])
        self.assertEqual(cps[0]["mile_marker"], 0.0)
        self.assertGreaterEqual(len(cps), 3)
        # Destination ETA should be departure + 1 hour
        dest_eta = datetime.fromisoformat(cps[-1]["eta_utc"])
        self.assertEqual(dest_eta, datetime(2026, 12, 16, 15, 0, tzinfo=timezone.utc))


class RecommendationTests(SimpleTestCase):
    def test_excludes_no_travel_and_ranks_by_priority(self):
        routes = [
            {
                "id": "r1",
                "name": "Route 1",
                "distance_miles": 180,
                "duration_seconds": 10000,
                "duration_minutes": 166.7,
                "checkpoints": [
                    {"segment_miles": 100, "risk": {"level": "No Travel", "score": 5}},
                ],
            },
            {
                "id": "r2",
                "name": "Route 2",
                "distance_miles": 200,
                "duration_seconds": 12000,
                "duration_minutes": 200.0,
                "checkpoints": [
                    {"segment_miles": 100, "risk": {"level": "High", "score": 3}},
                    {"segment_miles": 100, "risk": {"level": "Low", "score": 1}},
                ],
            },
            {
                "id": "r3",
                "name": "Route 3",
                "distance_miles": 210,
                "duration_seconds": 13000,
                "duration_minutes": 216.7,
                "checkpoints": [
                    {"segment_miles": 200, "risk": {"level": "Low", "score": 1}},
                ],
            },
        ]
        rec = recommend_best_route(routes)
        self.assertFalse(rec["no_travel_advised"])
        self.assertEqual(rec["recommended_route_id"], "r3")

    def test_all_routes_blocked_advises_no_travel(self):
        routes = [
            {
                "id": "r1",
                "name": "Route 1",
                "distance_miles": 180,
                "duration_seconds": 10000,
                "duration_minutes": 166.7,
                "checkpoints": [
                    {"segment_miles": 100, "risk": {"level": "No Travel", "score": 5}},
                ],
            }
        ]
        rec = recommend_best_route(routes)
        self.assertTrue(rec["no_travel_advised"])
        self.assertIsNone(rec["recommended_route_id"])


class ExtendedEdgeCaseTests(SimpleTestCase):
    def test_unknown_weather_cannot_beat_verified_low_route(self):
        routes = [
            {
                "id": "r_unknown",
                "name": "Route A",
                "distance_miles": 150,
                "duration_seconds": 8000,
                "duration_minutes": 133.3,
                "checkpoints": [
                    {"segment_miles": 150, "risk": {"level": "Unknown", "score": None}},
                ],
            },
            {
                "id": "r_verified",
                "name": "Route B",
                "distance_miles": 180,
                "duration_seconds": 10000,
                "duration_minutes": 166.7,
                "checkpoints": [
                    {"segment_miles": 180, "risk": {"level": "Low", "score": 1}},
                ],
            },
        ]
        rec = recommend_best_route(routes)
        self.assertEqual(rec["recommended_route_id"], "r_verified")
        self.assertFalse(rec["insufficient_forecast_coverage"])

    def test_recommendation_tie_breaking_by_travel_time(self):
        routes = [
            {
                "id": "r_slow",
                "name": "Route A",
                "distance_miles": 200,
                "duration_seconds": 14000,
                "duration_minutes": 233.3,
                "checkpoints": [
                    {"segment_miles": 200, "risk": {"level": "Low", "score": 1}},
                ],
            },
            {
                "id": "r_fast",
                "name": "Route B",
                "distance_miles": 200,
                "duration_seconds": 11000,
                "duration_minutes": 183.3,
                "checkpoints": [
                    {"segment_miles": 200, "risk": {"level": "Low", "score": 1}},
                ],
            },
        ]
        rec = recommend_best_route(routes)
        self.assertEqual(rec["recommended_route_id"], "r_fast")

    def test_segment_distances_sum_to_route_distance(self):
        coords = [[-87.6298, 41.8781], [-86.8753, 40.4167], [-86.1581, 39.7684]]
        dep = parse_departure_time("2026-12-16T08:00:00-06:00")
        cps = generate_checkpoints(
            coords, total_duration_seconds=10800, departure_utc=dep, interval_miles=25
        )
        total_seg = sum(cp["segment_miles"] for cp in cps)
        self.assertAlmostEqual(total_seg, cps[-1]["mile_marker"], delta=0.1)

    def test_api_input_validation(self):
        from rest_framework.test import APIClient

        client = APIClient(HTTP_HOST="localhost")
        self.assertEqual(client.get("/api/geocode/").status_code, 400)
        self.assertEqual(
            client.post("/api/routes/", {"interval_miles": 15}, format="json").status_code,
            400,
        )
        self.assertEqual(
            client.post(
                "/api/routes/",
                {
                    "origin": "Chicago, IL",
                    "destination": "Indianapolis, IN",
                    "departure_time": "bad-date",
                    "load_weight_lb": 32000,
                    "interval_miles": 25,
                },
                format="json",
            ).status_code,
            400,
        )
        self.assertEqual(
            client.post(
                "/api/weather/heatmap/", {"coordinates": [[-87.6, 41.8]]}, format="json"
            ).status_code,
            400,
        )

    def test_all_routes_missing_weather_suppresses_recommendation(self):
        routes = [
            {
                "id": "r1",
                "name": "Route A",
                "distance_miles": 180,
                "duration_seconds": 10000,
                "duration_minutes": 166.7,
                "checkpoints": [
                    {"segment_miles": 180, "risk": {"level": "Unknown", "score": None}},
                ],
            },
            {
                "id": "r2",
                "name": "Route B",
                "distance_miles": 210,
                "duration_seconds": 12000,
                "duration_minutes": 200.0,
                "checkpoints": [
                    {"segment_miles": 210, "risk": {"level": "Unknown", "score": None}},
                ],
            },
        ]
        rec = recommend_best_route(routes)
        self.assertIsNone(rec["recommended_route_id"])
        self.assertTrue(rec["insufficient_forecast_coverage"])
        self.assertFalse(rec["no_travel_advised"])
        self.assertEqual(routes[0]["risk_summary"]["highest_risk"], "Unknown")

    def test_missing_individual_weather_value_returns_unknown(self):
        res = evaluate_checkpoint_risk(
            {"available": True, "wind_mph": None, "rain_in_hr": 0.0, "snow_in_hr": 0.0},
            load_weight_lb=32000,
        )
        self.assertEqual(res["level"], "Unknown")
        self.assertIsNone(res["score"])
        self.assertIn("wind_mph", res["reasons"][0])

    def test_eta_outside_forecast_coverage_returns_unavailable(self):
        from api.services.weather import match_weather_to_eta

        forecast = {
            "available": True,
            "hourly": {
                "time": ["2026-12-16T12:00", "2026-12-16T13:00"],
                "wind_speed_10m": [10.0, 12.0],
                "rain": [0.0, 0.0],
                "snowfall": [0.0, 0.0],
            },
        }
        # 5 hours after last available slot -> outside 1.5h tolerance
        matched = match_weather_to_eta(forecast, "2026-12-16T18:00:00+00:00")
        self.assertFalse(matched["available"])

    def test_checkpoint_intervals_10_25_50(self):
        coords = [[-87.6298, 41.8781], [-87.6298, 40.3781]]  # ~103.6 miles
        dep = parse_departure_time("2026-12-16T14:00:00+00:00")
        for interval in (10, 25, 50):
            cps = generate_checkpoints(
                coords, total_duration_seconds=5400, departure_utc=dep, interval_miles=interval
            )
            self.assertTrue(cps[0]["is_origin"])
            self.assertTrue(cps[-1]["is_destination"])
            self.assertEqual(cps[0]["eta_utc"], dep.isoformat())
            self.assertGreater(len(cps), 2)
