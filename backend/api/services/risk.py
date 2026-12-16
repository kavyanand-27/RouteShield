"""Weather and load-weight risk classification engine."""

from typing import Any

RISK_ORDER = {
    "Low": 1,
    "Moderate": 2,
    "High": 3,
    "Severe": 4,
    "No Travel": 5,
    "Unknown": 0,
}


def classify_wind(wind_mph: float) -> str:
    """Classify wind speed (mph) into risk level."""
    if wind_mph >= 55.0:
        return "No Travel"
    if wind_mph >= 45.0:
        return "Severe"
    if wind_mph >= 35.0:
        return "High"
    if wind_mph >= 25.0:
        return "Moderate"
    return "Low"


def classify_rain(rain_in_hr: float) -> str:
    """
    Classify rain rate (in/hr).
    Boundary convention for overlapping table values:
    0.25 -> High [0.25, 0.50), 0.50 -> Severe [0.50, 1.00], >1.00 -> No Travel.
    """
    if rain_in_hr > 1.00:
        return "No Travel"
    if rain_in_hr >= 0.50:
        return "Severe"
    if rain_in_hr >= 0.25:
        return "High"
    if rain_in_hr >= 0.10:
        return "Moderate"
    return "Low"


def classify_snow(snow_in_hr: float) -> str:
    """
    Classify snow rate (in/hr).
    Boundary convention for overlapping table values:
    1.0 -> High [1.0, 2.0), 2.0 -> Severe [2.0, 3.0], >3.0 -> No Travel.
    """
    if snow_in_hr > 3.0:
        return "No Travel"
    if snow_in_hr >= 2.0:
        return "Severe"
    if snow_in_hr >= 1.0:
        return "High"
    if snow_in_hr >= 0.5:
        return "Moderate"
    return "Low"


def evaluate_checkpoint_risk(
    weather: dict[str, Any], load_weight_lb: float
) -> dict[str, Any]:
    """
    Evaluate weather + load-weight risk at a single checkpoint.
    Uses the highest applicable risk across wind, rain, snow, and load rules.
    Never assumes Low risk when weather is unavailable.
    """
    if not weather.get("available"):
        return {
            "level": "Unknown",
            "score": None,
            "reasons": ["Weather forecast unavailable; risk cannot be verified."],
        }

    raw_wind = weather.get("wind_mph")
    raw_rain = weather.get("rain_in_hr")
    raw_snow = weather.get("snow_in_hr")

    missing = [
        name
        for name, val in (
            ("wind_mph", raw_wind),
            ("rain_in_hr", raw_rain),
            ("snow_in_hr", raw_snow),
        )
        if val is None
    ]
    if missing:
        return {
            "level": "Unknown",
            "score": None,
            "reasons": [
                f"Weather forecast incomplete (missing {', '.join(missing)}); risk cannot be verified."
            ],
        }

    wind = float(raw_wind)
    rain = float(raw_rain)
    snow = float(raw_snow)

    wind_risk = classify_wind(wind)
    rain_risk = classify_rain(rain)
    snow_risk = classify_snow(snow)

    candidates = [
        (wind_risk, f"Wind {wind:.1f} mph ({wind_risk})"),
        (rain_risk, f"Rain {rain:.2f} in/hr ({rain_risk})"),
        (snow_risk, f"Snow {snow:.2f} in/hr ({snow_risk})"),
    ]

    # Load-weight escalation rules from assessment PDF
    if wind >= 55.0:
        candidates.append(
            ("No Travel", f"Wind >= 55 mph ({wind:.1f} mph) -> No Travel for any load")
        )
    elif 45.0 <= wind < 55.0 and load_weight_lb > 30000:
        candidates.append(
            (
                "No Travel",
                f"Wind {wind:.1f} mph with load {load_weight_lb:,.0f} lb (>30,000 lb) -> No Travel",
            )
        )
    elif 35.0 <= wind < 45.0 and load_weight_lb > 40000:
        candidates.append(
            (
                "Severe",
                f"Wind {wind:.1f} mph with load {load_weight_lb:,.0f} lb (>40,000 lb) -> Severe",
            )
        )

    highest_level = max(candidates, key=lambda item: RISK_ORDER[item[0]])[0]
    reasons = [
        desc for lvl, desc in candidates if lvl == highest_level and lvl != "Low"
    ]
    if not reasons:
        reasons = [
            f"All conditions within Low thresholds (wind {wind:.1f} mph, rain {rain:.2f} in/hr, snow {snow:.2f} in/hr)."
        ]

    return {
        "level": highest_level,
        "score": RISK_ORDER[highest_level],
        "reasons": reasons,
    }
