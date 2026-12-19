from unittest import TestCase
from unittest.mock import Mock, patch

from .services.routing import geocode_location, RoutingServiceError


class SearchTests(TestCase):
    def test_coordinates(self):
        self.assertEqual(geocode_location(" 11.0168, 76.9558 ")[0]["lon"], 76.9558)
        with self.assertRaises(RoutingServiceError):
            geocode_location("91, 22")
        with self.assertRaises(RoutingServiceError):
            geocode_location("  ")

    @patch("api.services.routing._get_api_key", return_value="test")
    @patch("api.services.routing.requests.get")
    def test_global_search(self, get, key):
        get.return_value.json.return_value = {"results": [
            {"position": {"lat": 11, "lon": 77}, "address": {
                "freeformAddress": "Coimbatore", "country": "India"}},
            {"position": {"lat": 12, "lon": 78}, "address": {"country": "India"}}
        ]}
        results = geocode_location("  A/B   Coimbatore ")
        self.assertEqual(results[0]["label"], "Coimbatore, India")
        self.assertEqual(results[1]["lat"], 12)
        self.assertNotIn("countrySet", get.call_args.kwargs["params"])
        self.assertIn("A%2FB%20Coimbatore", get.call_args.args[0])

    @patch("api.services.routing._get_api_key", return_value="test")
    @patch("api.services.routing.requests.get")
    def test_fallback(self, get, key):
        get.return_value.json.return_value = {"results": []}
        self.assertEqual(geocode_location("missing"), [])
        self.assertIn("/2/search/", get.call_args.args[0])
        get.return_value = Mock(status_code=429)
        with self.assertRaises(RoutingServiceError) as error:
            geocode_location("London")
        self.assertEqual(error.exception.status_code, 429)
