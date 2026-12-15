"""Verify Open-Meteo Forecast API (no API key required)."""

import sys
import requests


def main() -> int:
    # Default: Lafayette, IN
    lat = float(sys.argv[1]) if len(sys.argv) > 1 else 40.4167
    lon = float(sys.argv[2]) if len(sys.argv) > 2 else -86.8753

    url = "https://api.open-meteo.com/v1/forecast"
    params = {
        "latitude": lat,
        "longitude": lon,
        "hourly": "wind_speed_10m,rain,snowfall",
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "forecast_hours": 48,
    }

    resp = requests.get(url, params=params, timeout=15)
    print(f"HTTP {resp.status_code}")
    resp.raise_for_status()

    data = resp.json()
    hourly = data.get("hourly", {})
    times = hourly.get("time", [])
    winds = hourly.get("wind_speed_10m", [])
    rains = hourly.get("rain", [])
    snows = hourly.get("snowfall", [])

    print(f"Location: lat={lat}, lon={lon}")
    print(f"Hourly points returned: {len(times)}")
    if times:
        print(
            f"First hour ({times[0]}): wind={winds[0]} mph, "
            f"rain={rains[0]} in, snow={snows[0]} in"
        )
    return 0 if times else 1


if __name__ == "__main__":
    raise SystemExit(main())
