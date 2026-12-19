import { AlertTriangle, Check } from "lucide-react";
import type { RouteOption, RouteRecommendation } from "../types/api";
import { formatDistance, type UnitSystem } from "../utils/units";

interface RouteOptionsListProps {
  routes: RouteOption[];
  recommendation: RouteRecommendation | null;
  selectedRouteId: string | null;
  loading: boolean;
  unitSystem: UnitSystem;
  onSelectRoute: (routeId: string) => void;
}

function formatDuration(minutes: number): string {
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

export function RouteOptionsList({
  routes,
  recommendation,
  selectedRouteId,
  loading,
  unitSystem,
  onSelectRoute,
}: RouteOptionsListProps) {
  if (loading) {
    return (
      <div className="space-y-3 pt-2">
        <h2 className="text-base font-bold text-[#101010]">Route options</h2>
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="p-3.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] animate-pulse space-y-2.5"
          >
            <div className="flex justify-between">
              <div className="h-4 w-24 bg-[#E5E7EB] rounded" />
              <div className="h-4 w-20 bg-[#E5E7EB] rounded" />
            </div>
            <div className="h-3 w-32 bg-[#E5E7EB] rounded" />
            <div className="h-1.5 w-full bg-[#E5E7EB] rounded-full" />
          </div>
        ))}
      </div>
    );
  }

  if (!routes.length) {
    return (
      <div className="pt-2">
        <h2 className="text-base font-bold text-[#101010] mb-1.5">
          Route options
        </h2>
        <p className="text-xs text-[#6B7280] leading-relaxed">
          Enter an origin, destination, departure time, and load weight to
          compare truck routes and weather risk.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 pt-1">
      <h2 className="text-[15px] font-bold text-[#101010]">Route options</h2>

      {recommendation?.no_travel_advised && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs text-red-800">
            <p className="font-semibold">No Travel Advised</p>
            <p className="mt-0.5 leading-relaxed">{recommendation.reason}</p>
          </div>
        </div>
      )}

      {!recommendation?.no_travel_advised &&
        recommendation?.insufficient_forecast_coverage && (
          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-800 leading-relaxed">
              {recommendation.recommended_route_id
                ? "Some checkpoints are missing weather forecasts. Risk cannot be fully verified for those segments."
                : recommendation.reason}
            </p>
          </div>
        )}

      <div className="space-y-2">
        {routes.map((route) => {
          const isSelected = route.id === selectedRouteId;
          const rs = route.risk_summary;
          const totalMiles =
            rs.low_miles +
              rs.moderate_miles +
              rs.high_miles +
              rs.severe_miles +
              rs.unknown_miles || 1;

          const lowPct = (rs.low_miles / totalMiles) * 100;
          const modPct = (rs.moderate_miles / totalMiles) * 100;
          const highPct = (rs.high_miles / totalMiles) * 100;
          const sevPct = (rs.severe_miles / totalMiles) * 100;
          const unkPct = (rs.unknown_miles / totalMiles) * 100;

          const bgClass = route.recommended
            ? "bg-[#EEFBC8] border-[#D7EE92]"
            : isSelected
              ? "bg-[#F3F4F6] border-[#101010]"
              : "bg-white border-[#E5E7EB] hover:border-[#D1D5DB]";

          const subtitle = route.recommended
            ? "Recommended · Lowest risk"
            : rs.has_no_travel
              ? "No Travel · Blocked"
              : `${rs.highest_risk} risk`;

          return (
            <button
              key={route.id}
              type="button"
              onClick={() => onSelectRoute(route.id)}
              className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${bgClass}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                      isSelected
                        ? "bg-[#101010] text-white"
                        : "border border-[#9CA3AF] bg-white"
                    }`}
                  >
                    {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                  <div>
                    <div className="text-sm font-bold text-[#101010]">
                      {route.name}
                    </div>
                    <div className="text-xs text-[#4B5563] mt-0.5">
                      {subtitle}
                    </div>
                  </div>
                </div>

                <div className="text-xs font-semibold text-[#101010] whitespace-nowrap">
                  {formatDuration(route.duration_minutes)} ·{" "}
                  {formatDistance(route.distance_miles, unitSystem)}
                </div>
              </div>

              {/* Risk Distribution Bar (~9px) */}
              <div className="mt-2.5 h-[9px] w-full rounded-full bg-[#E5E7EB] overflow-hidden flex">
                {lowPct > 0 && (
                  <div
                    style={{ width: `${lowPct}%` }}
                    className="bg-[#10B981] h-full"
                    title={`Low: ${rs.low_miles} mi`}
                  />
                )}
                {modPct > 0 && (
                  <div
                    style={{ width: `${modPct}%` }}
                    className="bg-[#F59E0B] h-full"
                    title={`Moderate: ${rs.moderate_miles} mi`}
                  />
                )}
                {highPct > 0 && (
                  <div
                    style={{ width: `${highPct}%` }}
                    className="bg-[#F97316] h-full"
                    title={`High: ${rs.high_miles} mi`}
                  />
                )}
                {sevPct > 0 && (
                  <div
                    style={{ width: `${sevPct}%` }}
                    className="bg-[#EF4444] h-full"
                    title={`Severe: ${rs.severe_miles} mi`}
                  />
                )}
                {unkPct > 0 && (
                  <div
                    style={{ width: `${unkPct}%` }}
                    className="bg-[#9CA3AF] h-full"
                    title={`Unknown: ${rs.unknown_miles} mi`}
                  />
                )}
              </div>
            </button>
          );
        })}
      </div>

      {recommendation && !recommendation.no_travel_advised && (
        <p className="text-[11px] text-[#6B7280] leading-relaxed pt-0.5">
          {(() => {
            const rec = routes.find(
              (r) => r.id === recommendation.recommended_route_id
            );
            if (!rec) return recommendation.reason;
            const rs = rec.risk_summary;
            const riskText =
              rs.average_risk_score !== null
                ? `avg risk ${rs.average_risk_score}`
                : "Weather unavailable";
            return `Selected ${rec.name} (${formatDistance(rec.distance_miles, unitSystem, 1)}, ${rec.duration_minutes} min): ${formatDistance(rs.severe_miles, unitSystem, 1)} Severe, ${formatDistance(rs.high_miles, unitSystem, 1)} High, ${riskText}.`;
          })()}
        </p>
      )}
    </div>
  );
}
