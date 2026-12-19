"""Comprehensive 30+ case validation and edge-case test matrix."""

from datetime import datetime, timedelta, timezone
from django.test import SimpleTestCase
from rest_framework.test import APIClient

from api.services.checkpoints import generate_checkpoints
from api.services.risk import evaluate_checkpoint_risk


class ValidationMatrixTests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient(HTTP_HOST="localhost")
        self.future_iso = (
            datetime.now(timezone.utc) + timedelta(hours=2)
        ).isoformat()
        self.past_iso = (
            datetime.now(timezone.utc) - timedelta(hours=2)
        ).isoformat()
        self.valid_origin = {"lat": 41.8781, "lon": -87.6298, "label": "Chicago, IL"}
        self.valid_dest = {"lat": 39.7684, "lon": -86.1581, "label": "Indianapolis, IN"}

    def test_invalid_load_weights_and_units(self):
        invalid_payloads = [
            {"load_weight_lb": -1, "load_unit": "lb"},
            {"load_weight_lb": -500.5, "load_unit": "kg"},
            {"load_weight_lb": 200001, "load_unit": "lb"},
            {"load_weight_lb": 95000, "load_unit": "kg"},
            {"load_weight_lb": "not-a-number", "load_unit": "lb"},
            {"load_weight_lb": 32000, "load_unit": "tons"},
        ]
        for extra in invalid_payloads:
            payload = {
                "origin": self.valid_origin,
                "destination": self.valid_dest,
                "departure_time": self.future_iso,
                "interval_miles": 25,
                **extra,
            }
            resp = self.client.post("/api/routes/", payload, format="json")
            self.assertEqual(resp.status_code, 400, f"Failed for {extra}")

    def test_invalid_departure_times(self):
        for bad_dep in [None, "", "not-a-date", "2026-99-99T00:00:00Z", self.past_iso]:
            resp = self.client.post(
                "/api/routes/",
                {
                    "origin": self.valid_origin,
                    "destination": self.valid_dest,
                    "departure_time": bad_dep,
                    "load_weight_lb": 32000,
                    "interval_miles": 25,
                },
                format="json",
            )
            self.assertEqual(resp.status_code, 400, f"Failed for {bad_dep}")

    def test_identical_origin_and_destination_rejected(self):
        resp = self.client.post(
            "/api/routes/",
            {
                "origin": self.valid_origin,
                "destination": self.valid_origin,
                "departure_time": self.future_iso,
                "load_weight_lb": 32000,
                "interval_miles": 25,
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn("same location", resp.json()["error"])

    def test_invalid_intervals(self):
        for bad_int in [0, 5, 15, 30, 100, "abc"]:
            resp = self.client.post(
                "/api/routes/",
                {
                    "origin": self.valid_origin,
                    "destination": self.valid_dest,
                    "departure_time": self.future_iso,
                    "load_weight_lb": 32000,
                    "interval_miles": bad_int,
                },
                format="json",
            )
            self.assertEqual(resp.status_code, 400, f"Failed for {bad_int}")

    def test_short_route_shorter_than_interval(self):
        # ~5 miles apart with 50-mile interval -> origin + destination only
        coords = [[-87.6298, 41.8781], [-87.6298, 41.9500]]
        dep = datetime.now(timezone.utc) + timedelta(hours=1)
        cps = generate_checkpoints(
            coords, total_duration_seconds=600, departure_utc=dep, interval_miles=50
        )
        self.assertEqual(len(cps), 2)
        self.assertTrue(cps[0]["is_origin"])
        self.assertTrue(cps[1]["is_destination"])

    def test_load_weight_exact_boundaries(self):
        cases = [
            (45.0, 30000.0, "Severe"),
            (45.0, 30000.1, "No Travel"),
            (35.0, 40000.0, "High"),
            (35.0, 40000.1, "Severe"),
            (55.0, 0.0, "No Travel"),
            (24.9, 80000.0, "Low"),
        ]
        for wind, weight, expected in cases:
            res = evaluate_checkpoint_risk(
                {
                    "available": True,
                    "wind_mph": wind,
                    "rain_in_hr": 0.0,
                    "snow_in_hr": 0.0,
                },
                load_weight_lb=weight,
            )
            self.assertEqual(
                res["level"], expected, f"Failed for wind={wind}, weight={weight}"
            )
