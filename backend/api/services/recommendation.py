"""Route ranking and recommendation engine."""

from typing import Any


def summarize_route_risk(checkpoints: list[dict[str, Any]]) -> dict[str, Any]:
    """
    Compute segment-distance-weighted risk metrics for a route's checkpoints.
    """
    severe_miles = 0.0
    high_miles = 0.0
    moderate_miles = 0.0
    low_miles = 0.0
    unknown_miles = 0.0
    has_no_travel = False

    weighted_score_sum = 0.0
    known_miles = 0.0
    highest_level = "Low"
    order = {"Unknown": 0, "Low": 1, "Moderate": 2, "High": 3, "Severe": 4, "No Travel": 5}

    for cp in checkpoints:
        seg_miles = float(cp.get("segment_miles", 0.0))
        risk = cp.get("risk", {})
        level = risk.get("level", "Unknown")
        score = risk.get("score")

        if order.get(level, 0) > order.get(highest_level, 0):
            highest_level = level

        if level == "No Travel":
            has_no_travel = True
        elif level == "Severe":
            severe_miles += seg_miles
        elif level == "High":
            high_miles += seg_miles
        elif level == "Moderate":
            moderate_miles += seg_miles
        elif level == "Low":
            low_miles += seg_miles
        else:
            unknown_miles += seg_miles

        if score is not None and seg_miles > 0:
            weighted_score_sum += score * seg_miles
            known_miles += seg_miles

    avg_risk = round(weighted_score_sum / known_miles, 3) if known_miles > 0 else None
    if known_miles == 0 and unknown_miles > 0 and not has_no_travel:
        highest_level = "Unknown"

    return {
        "has_no_travel": has_no_travel,
        "insufficient_forecast_coverage": unknown_miles > 0,
        "highest_risk": highest_level,
        "severe_miles": round(severe_miles, 2),
        "high_miles": round(high_miles, 2),
        "moderate_miles": round(moderate_miles, 2),
        "low_miles": round(low_miles, 2),
        "unknown_miles": round(unknown_miles, 2),
        "average_risk_score": avg_risk,
    }


def recommend_best_route(routes: list[dict[str, Any]]) -> dict[str, Any]:
    """
    Exclude routes with No Travel conditions and rank remaining routes by:
      1. Fewest Severe miles
      2. Fewest High miles
      3. Lowest distance-weighted average risk
      4. Shortest travel time
    """
    for route in routes:
        route["risk_summary"] = summarize_route_risk(route.get("checkpoints", []))
        route["recommended"] = False

    eligible = [r for r in routes if not r["risk_summary"]["has_no_travel"]]
    if not eligible:
        return {
            "recommended_route_id": None,
            "no_travel_advised": True,
            "insufficient_forecast_coverage": any(
                r["risk_summary"]["insufficient_forecast_coverage"] for r in routes
            ),
            "reason": (
                "All available routes contain No Travel weather or load-weight "
                "conditions. Delay departure until conditions improve."
            ),
        }

    # If all eligible routes have completely unavailable weather, suppress recommendation
    if all(r["risk_summary"]["average_risk_score"] is None for r in eligible):
        return {
            "recommended_route_id": None,
            "no_travel_advised": False,
            "insufficient_forecast_coverage": True,
            "reason": (
                "Weather forecast unavailable for all routes. "
                "Cannot verify safest route."
            ),
        }

    eligible.sort(
        key=lambda r: (
            r["risk_summary"]["insufficient_forecast_coverage"],
            r["risk_summary"]["severe_miles"],
            r["risk_summary"]["high_miles"],
            r["risk_summary"]["average_risk_score"]
            if r["risk_summary"]["average_risk_score"] is not None
            else float("inf"),
            r["duration_seconds"],
        )
    )

    best = eligible[0]
    best["recommended"] = True
    rs = best["risk_summary"]

    coverage_note = (
        f" Note: {rs['unknown_miles']} mi had unavailable weather forecasts."
        if rs["insufficient_forecast_coverage"]
        else ""
    )
    risk_text = (
        f"avg risk {rs['average_risk_score']}"
        if rs["average_risk_score"] is not None
        else "Weather unavailable"
    )
    reason = (
        f"Selected {best['name']} ({best['distance_miles']} mi, "
        f"{best['duration_minutes']} min): {rs['severe_miles']} Severe mi, "
        f"{rs['high_miles']} High mi, {risk_text}."
        f"{coverage_note}"
    )

    return {
        "recommended_route_id": best["id"],
        "no_travel_advised": False,
        "insufficient_forecast_coverage": rs["insufficient_forecast_coverage"],
        "reason": reason,
    }
