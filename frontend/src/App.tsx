import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { ChevronDown, ChevronUp } from "lucide-react";
import { ForecastTimeline } from "./components/ForecastTimeline";
import { MapView } from "./components/MapView";
import { RouteOptionsList } from "./components/RouteOptionsList";
import { TripPlanner } from "./components/TripPlanner";
import { fetchRoutes, fetchWeatherHeatmap } from "./services/api";
import type {
  HeatmapResponse,
  RouteOption,
  RouteRecommendation,
  WeatherLayer,
} from "./types/api";

const STATE_TZ_MAP: Record<string, { iana: string; abbr: string }> = {
  IL: { iana: "America/Chicago", abbr: "CT" },
  TX: { iana: "America/Chicago", abbr: "CT" },
  MO: { iana: "America/Chicago", abbr: "CT" },
  MN: { iana: "America/Chicago", abbr: "CT" },
  WI: { iana: "America/Chicago", abbr: "CT" },
  TN: { iana: "America/Chicago", abbr: "CT" },
  IN: { iana: "America/New_York", abbr: "ET" },
  NY: { iana: "America/New_York", abbr: "ET" },
  OH: { iana: "America/New_York", abbr: "ET" },
  MI: { iana: "America/New_York", abbr: "ET" },
  GA: { iana: "America/New_York", abbr: "ET" },
  FL: { iana: "America/New_York", abbr: "ET" },
  PA: { iana: "America/New_York", abbr: "ET" },
  CO: { iana: "America/Denver", abbr: "MT" },
  UT: { iana: "America/Denver", abbr: "MT" },
  AZ: { iana: "America/Phoenix", abbr: "MST" },
  CA: { iana: "America/Los_Angeles", abbr: "PT" },
  WA: { iana: "America/Los_Angeles", abbr: "PT" },
  OR: { iana: "America/Los_Angeles", abbr: "PT" },
  NV: { iana: "America/Los_Angeles", abbr: "PT" },
};

function resolveOriginTimezone(
  originText: string,
  stateHint?: string,
  lonHint?: number
): { iana: string; abbr: string } {
  if (stateHint && STATE_TZ_MAP[stateHint.toUpperCase()]) {
    return STATE_TZ_MAP[stateHint.toUpperCase()];
  }
  const match = originText.toUpperCase().match(/\b([A-Z]{2})\b/);
  if (match && STATE_TZ_MAP[match[1]]) {
    return STATE_TZ_MAP[match[1]];
  }
  if (typeof lonHint === "number") {
    if (lonHint >= -85) return { iana: "America/New_York", abbr: "ET" };
    if (lonHint >= -102) return { iana: "America/Chicago", abbr: "CT" };
    if (lonHint >= -115) return { iana: "America/Denver", abbr: "MT" };
    return { iana: "America/Los_Angeles", abbr: "PT" };
  }
  return { iana: "America/Chicago", abbr: "CT" };
}

function formatInTimezone(localIso: string, ianaTz: string): string {
  // Convert YYYY-MM-DDTHH:mm wall-clock in ianaTz to UTC ISO-8601
  const [datePart, timePart] = localIso.split("T");
  if (!datePart || !timePart) return new Date(localIso).toISOString();
  const approxUtc = new Date(`${datePart}T${timePart}:00Z`);
  const tzString = approxUtc.toLocaleString("en-US", { timeZone: ianaTz });
  const utcString = approxUtc.toLocaleString("en-US", { timeZone: "UTC" });
  const offsetMs = new Date(utcString).getTime() - new Date(tzString).getTime();
  return new Date(approxUtc.getTime() + offsetMs).toISOString();
}

function getDefaultDepartureLocal(): string {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  now.setHours(now.getHours() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function App() {
  const [origin, setOrigin] = useState("Chicago, IL");
  const [originState, setOriginState] = useState<string | undefined>("IL");
  const [destination, setDestination] = useState("Indianapolis, IN");
  const [departureLocal, setDepartureLocal] = useState(
    getDefaultDepartureLocal
  );
  const [loadWeightLb, setLoadWeightLb] = useState("32000");
  const [intervalMiles, setIntervalMiles] = useState<10 | 25 | 50>(25);

  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [recommendation, setRecommendation] =
    useState<RouteRecommendation | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [weatherLayer, setWeatherLayer] = useState<WeatherLayer>("wind");
  const [heatmapData, setHeatmapData] = useState<HeatmapResponse | null>(null);
  const [hourOffset, setHourOffset] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(true);
  const heatmapAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      setHourOffset((prev) => {
        if (prev >= 48) {
          setIsPlaying(false);
          return 48;
        }
        return prev + 1;
      });
    }, 500);
    return () => window.clearInterval(id);
  }, [isPlaying]);

  useEffect(() => {
    return () => {
      heatmapAbortRef.current?.abort();
    };
  }, []);

  const handleSwapLocations = () => {
    setOrigin(destination);
    setDestination(origin);
  };

  const handleReset = () => {
    heatmapAbortRef.current?.abort();
    setOrigin("");
    setOriginState(undefined);
    setDestination("");
    setDepartureLocal(getDefaultDepartureLocal());
    setLoadWeightLb("32000");
    setIntervalMiles(25);
    setRoutes([]);
    setRecommendation(null);
    setSelectedRouteId(null);
    setHeatmapData(null);
    setError(null);
    setHourOffset(0);
    setIsPlaying(false);
  };

  const handleCompareRoutes = async () => {
    if (!origin.trim() || !destination.trim()) {
      setError("Please enter both an origin and a destination.");
      return;
    }
    const weight = Number(loadWeightLb);
    if (Number.isNaN(weight) || weight < 0) {
      setError("Please enter a valid non-negative load weight in pounds.");
      return;
    }
    if (!departureLocal) {
      setError("Please select a departure date and time.");
      return;
    }

    setLoading(true);
    setError(null);

    const originTz = resolveOriginTimezone(origin, originState);

    try {
      const isoDeparture = formatInTimezone(departureLocal, originTz.iana);
      const data = await fetchRoutes({
        origin: origin.trim(),
        destination: destination.trim(),
        departure_time: isoDeparture,
        load_weight_lb: weight,
        interval_miles: intervalMiles,
      });
      setRoutes(data.routes);
      setHeatmapData(null);
      setIsPlaying(false);
      setHourOffset(0);
      setRecommendation(data.recommendation);
      const bestId =
        data.recommendation.recommended_route_id ?? data.routes[0]?.id ?? null;
      setSelectedRouteId(bestId);

      // Fetch 49-frame corridor weather heatmap once per trip
      const bestRoute =
        data.routes.find((r) => r.id === bestId) ?? data.routes[0];
      if (bestRoute?.geometry.coordinates.length) {
        heatmapAbortRef.current?.abort();
        const controller = new AbortController();
        heatmapAbortRef.current = controller;
        fetchWeatherHeatmap(bestRoute.geometry.coordinates, 5, controller.signal)
          .then((hm) => {
            setHeatmapData(hm);
            setHourOffset(0);
          })
          .catch(() => {
            if (!controller.signal.aborted) setError("Weather overlay unavailable. Try comparing routes again.");
          });
      }
    } catch (err) {
      if (axios.isAxiosError(err)) {
        const msg =
          err.response?.data?.error ||
          "Unable to calculate routes. Please check your inputs and try again.";
        setError(msg);
      } else {
        setError("An unexpected error occurred while comparing routes.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#171A1F]">
      {/* Full-viewport interactive dark map */}
      <MapView
        routes={routes}
        selectedRouteId={selectedRouteId}
        onSelectRoute={setSelectedRouteId}
        weatherLayer={weatherLayer}
        onChangeWeatherLayer={setWeatherLayer}
        heatmapData={heatmapData}
        hourOffset={hourOffset}
        originTzIana={resolveOriginTimezone(origin, originState).iana}
      />

      {/* Bottom-left floating forecast timeline (desktop) */}
      <div className="hidden lg:block absolute bottom-5 left-5 right-[37%] z-10 pointer-events-auto">
        <ForecastTimeline
          hourOffset={hourOffset}
          isPlaying={isPlaying}
          weatherLayer={weatherLayer}
          frameTimeUtc={
            heatmapData?.frames[
              Math.min(hourOffset, (heatmapData?.frames.length ?? 1) - 1)
            ]?.time_utc
          }
          originTzIana={resolveOriginTimezone(origin, originState).iana}
          onChangeHour={setHourOffset}
          onTogglePlay={() => {
            if (!isPlaying && hourOffset >= 48) {
              setHourOffset(0);
            }
            setIsPlaying((p) => !p);
          }}
        />
      </div>

      {/* Desktop right-side floating white planner (~33% width) */}
      <aside className="hidden lg:flex flex-col absolute top-5 right-5 bottom-5 w-[33%] min-w-[350px] max-w-[460px] z-20 bg-white rounded-2xl shadow-2xl p-4 overflow-y-auto planner-scroll">
        <TripPlanner
          origin={origin}
          destination={destination}
          departureLocal={departureLocal}
          originTzAbbr={resolveOriginTimezone(origin, originState).abbr}
          loadWeightLb={loadWeightLb}
          intervalMiles={intervalMiles}
          loading={loading}
          error={error}
          onChangeOrigin={(val, st) => {
            setOrigin(val);
            setOriginState(st);
          }}
          onChangeDestination={setDestination}
          onSwapLocations={handleSwapLocations}
          onChangeDeparture={setDepartureLocal}
          onChangeLoadWeight={setLoadWeightLb}
          onChangeInterval={setIntervalMiles}
          onSubmit={handleCompareRoutes}
          onReset={handleReset}
        />

        <div className="my-4 border-t border-[#E5E7EB]" />

        <RouteOptionsList
          routes={routes}
          recommendation={recommendation}
          selectedRouteId={selectedRouteId}
          loading={loading}
          onSelectRoute={setSelectedRouteId}
        />
      </aside>

      {/* Mobile compact floating forecast timeline (visible when sheet is collapsed) */}
      {!mobileSheetOpen && (
        <div className="lg:hidden absolute bottom-14 left-3 right-3 z-10 pointer-events-auto">
          <ForecastTimeline
            hourOffset={hourOffset}
            isPlaying={isPlaying}
            weatherLayer={weatherLayer}
            frameTimeUtc={
              heatmapData?.frames[
                Math.min(hourOffset, (heatmapData?.frames.length ?? 1) - 1)
              ]?.time_utc
            }
            originTzIana={resolveOriginTimezone(origin, originState).iana}
            onChangeHour={setHourOffset}
            onTogglePlay={() => {
              if (!isPlaying && hourOffset >= 48) {
                setHourOffset(0);
              }
              setIsPlaying((p) => !p);
            }}
          />
        </div>
      )}

      {/* Mobile collapsible bottom sheet */}
      <div className="lg:hidden absolute inset-x-0 bottom-0 z-20 flex flex-col max-h-[82vh] bg-white rounded-t-2xl shadow-2xl">
        <button
          type="button"
          onClick={() => setMobileSheetOpen((o) => !o)}
          className="w-full py-2.5 px-4 flex items-center justify-between border-b border-[#E5E7EB] text-xs font-semibold text-[#101010]"
        >
          <span>{mobileSheetOpen ? "Hide trip planner" : "Plan a trip"}</span>
          {mobileSheetOpen ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronUp className="w-4 h-4" />
          )}
        </button>

        {mobileSheetOpen && (
          <div className="p-4 overflow-y-auto space-y-4">
            <TripPlanner
              origin={origin}
              destination={destination}
              departureLocal={departureLocal}
              originTzAbbr={resolveOriginTimezone(origin, originState).abbr}
              loadWeightLb={loadWeightLb}
              intervalMiles={intervalMiles}
              loading={loading}
              error={error}
              onChangeOrigin={(val, st) => {
                setOrigin(val);
                setOriginState(st);
              }}
              onChangeDestination={setDestination}
              onSwapLocations={handleSwapLocations}
              onChangeDeparture={setDepartureLocal}
              onChangeLoadWeight={setLoadWeightLb}
              onChangeInterval={setIntervalMiles}
              onSubmit={handleCompareRoutes}
              onReset={handleReset}
            />

            <div className="border-t border-[#E5E7EB]" />

            <RouteOptionsList
              routes={routes}
              recommendation={recommendation}
              selectedRouteId={selectedRouteId}
              loading={loading}
              onSelectRoute={setSelectedRouteId}
            />
          </div>
        )}
      </div>
    </main>
  );
}

export default App;
