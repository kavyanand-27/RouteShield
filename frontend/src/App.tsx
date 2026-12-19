import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { ChevronDown, ChevronUp, Route } from "lucide-react";
import { ForecastTimeline } from "./components/ForecastTimeline";
import { MapView } from "./components/MapView";
import { RouteOptionsList } from "./components/RouteOptionsList";
import { TripPlanner, type FieldErrors } from "./components/TripPlanner";
import { type UnitSystem } from "./utils/units";
import tzLookup from "tz-lookup";
import { geocodeLocation, fetchRoutes, fetchWeatherHeatmap } from "./services/api";
import type {
  GeocodeResult,
  HeatmapResponse,
  RouteOption,
  RouteRecommendation,
  WeatherLayer,
} from "./types/api";

async function resolvePlace(text: string, selected: GeocodeResult | undefined, field: string) {
  if (selected) return selected;
  const [match] = await geocodeLocation(text.trim());
  if (!match) throw new Error("No matching " + field + ". Add a country or use latitude, longitude.");
  return match;
}

function zoneFor(place?: GeocodeResult) {
  if (!place) return "America/Chicago";
  const zone = tzLookup(place.lat, place.lon);
  return new Intl.DateTimeFormat("en", {timeZone: zone}).resolvedOptions().timeZone;
}

function formatInTimezone(localIso: string, ianaTz: string): string {
  // Resolve the wall time at the origin independently of the browser zone.
  const wall = Date.parse(localIso + "Z");
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: ianaTz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  let utc = wall;
  for (let attempt = 0; attempt < 4; attempt++) {
    const p = Object.fromEntries(fmt.formatToParts(utc).map(part => [part.type, part.value]));
    const delta = wall - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    if (!delta) return new Date(utc).toISOString();
    utc += delta;
  }
  throw new Error("This departure time does not exist in the origin time zone. Choose another time.");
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
  const [start, setStart] = useState<GeocodeResult>();
  const [finish, setFinish] = useState<GeocodeResult>();
  const [tripZone, setTripZone] = useState("America/Chicago");
  const zoneLabel = start ? zoneFor(start).split("/").pop()!.replaceAll("_", " ") : "origin time";
  const [destination, setDestination] = useState("Indianapolis, IN");
  const [departureLocal, setDepartureLocal] = useState(
    getDefaultDepartureLocal
  );
  const [unitSystem, setUnitSystem] = useState<UnitSystem>(() => {
    const saved = localStorage.getItem("routeshield_unit_system");
    return saved === "metric" ? "metric" : "imperial";
  });
  const [loadWeightLb, setLoadWeightLb] = useState(() =>
    localStorage.getItem("routeshield_unit_system") === "metric"
      ? "14515"
      : "32000"
  );
  const [loadUnit, setLoadUnit] = useState<"lb" | "kg">(() => {
    const saved = localStorage.getItem("routeshield_load_unit");
    return saved === "kg" ? "kg" : "lb";
  });
  const [intervalMiles, setIntervalMiles] = useState<10 | 25 | 50>(25);

  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [recommendation, setRecommendation] =
    useState<RouteRecommendation | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryableError, setRetryableError] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const [weatherLayer, setWeatherLayer] = useState<WeatherLayer>("wind");
  const [heatmapData, setHeatmapData] = useState<HeatmapResponse | null>(null);
  const [hourOffset, setHourOffset] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [plannerOpen, setPlannerOpen] = useState(true);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(true);
  const heatmapAbortRef = useRef<AbortController | null>(null);
  const routesAbortRef = useRef<AbortController | null>(null);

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
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && plannerOpen) {
        setPlannerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [plannerOpen]);

  useEffect(() => {
    return () => {
      heatmapAbortRef.current?.abort();
    };
  }, []);

  const handleSwapLocations = () => {
    setStart(finish);
    setFinish(start);
    setOrigin(destination);
    setDestination(origin);
  };

  const handleReset = () => {
    heatmapAbortRef.current?.abort();
    setOrigin("");
    setStart(undefined);
    setFinish(undefined);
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



    try {
      const [from, to] = await Promise.all([
        resolvePlace(origin, start, "origin"),
        resolvePlace(destination, finish, "destination"),
      ]);
      if (from.lat === to.lat && from.lon === to.lon) throw new Error("Choose two different locations.");
      const zone = zoneFor(from);
      const isoDeparture = formatInTimezone(departureLocal, zone);
      routesAbortRef.current?.abort();
      const routesController = new AbortController();
      routesAbortRef.current = routesController;
      setRetryableError(false);
      const data = await fetchRoutes(
        {
          origin: from,
          destination: to,
          departure_time: isoDeparture,
          load_weight_lb: weight,
          load_unit: loadUnit,
          interval_miles: intervalMiles,
        },
        routesController.signal
      );
      setStart(from);
      setFinish(to);
      setOrigin(from.label);
      setDestination(to.label);
      setTripZone(zone);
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
      if (axios.isCancel(err)) return;
      if (axios.isAxiosError(err)) {
        const statusCode = err.response?.status;
        const field = err.response?.data?.field as keyof FieldErrors | undefined;
        if (field) setFieldErrors({ [field]: "Invalid" });
        setRetryableError(!statusCode || statusCode >= 500 || statusCode === 429);
        const msg =
          err.response?.data?.error || err.response?.data?.detail ||
          (err.code === "ECONNABORTED" ? "Request timed out. Please retry." : "") ||
          "Unable to calculate routes. Please check your inputs and try again.";
        setError(msg);
      } else {
        setRetryableError(true);
        setError(err instanceof Error ? err.message : "Unable to compare routes.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleChangeUnitSystem = (next: UnitSystem) => {
    localStorage.setItem("routeshield_unit_system", next);
    setUnitSystem(next);
    const nextLoadUnit = next === "metric" ? "kg" : "lb";
    if (nextLoadUnit !== loadUnit) {
      const num = Number(loadWeightLb);
      if (loadWeightLb && !Number.isNaN(num)) {
        const converted =
          nextLoadUnit === "kg"
            ? Math.round(num / 2.2046226218)
            : Math.round(num * 2.2046226218);
        setLoadWeightLb(String(converted));
      }
      localStorage.setItem("routeshield_load_unit", nextLoadUnit);
      setLoadUnit(nextLoadUnit);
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
        originTzIana={tripZone}
        unitSystem={unitSystem}
        plannerOpen={plannerOpen}
        onToggleFullMap={() => {
          setPlannerOpen((o) => !o);
          setMobileSheetOpen((o) => !o);
        }}
      />

      {/* Bottom-left floating forecast timeline (desktop) */}
      <div
        className={`hidden lg:block absolute bottom-5 left-5 z-10 pointer-events-auto transition-all duration-300 ease-out ${
          plannerOpen ? "right-[37%]" : "right-5"
        }`}
      >
        <ForecastTimeline
          hourOffset={hourOffset}
          isPlaying={isPlaying}
          weatherLayer={weatherLayer}
          frameTimeUtc={
            heatmapData?.frames[
              Math.min(hourOffset, (heatmapData?.frames.length ?? 1) - 1)
            ]?.time_utc
          }
          originTzIana={tripZone}
          onChangeHour={setHourOffset}
          onTogglePlay={() => {
            if (!isPlaying && hourOffset >= 48) {
              setHourOffset(0);
            }
            setIsPlaying((p) => !p);
          }}
        />
      </div>

      {/* Floating "Plan a trip" reopen button when desktop planner is collapsed */}
      {!plannerOpen && (
        <button
          type="button"
          onClick={() => setPlannerOpen(true)}
          aria-label="Open trip planner"
          className="hidden lg:inline-flex items-center gap-2 absolute top-5 right-5 z-20 px-4 py-2.5 rounded-xl bg-[#101010] text-white text-sm font-semibold shadow-2xl border border-white/15 hover:bg-[#1F2937] transition-all duration-200 cursor-pointer"
        >
          <Route className="w-4 h-4 text-[#C6FF00]" />
          Plan a trip
        </button>
      )}

      {/* Desktop right-side floating white planner (~33% width) */}
      <aside
        aria-hidden={!plannerOpen}
        className={`hidden lg:flex flex-col absolute top-5 right-5 bottom-5 w-[33%] min-w-[350px] max-w-[460px] z-20 bg-white rounded-2xl shadow-2xl p-4 overflow-y-auto planner-scroll transition-all duration-300 ease-out ${
          plannerOpen
            ? "translate-x-0 opacity-100"
            : "translate-x-[115%] opacity-0 pointer-events-none"
        }`}
      >
        <TripPlanner
          origin={origin}
          destination={destination}
          departureLocal={departureLocal}
          originTzAbbr={zoneLabel}
          loadWeightLb={loadWeightLb}
          loadUnit={loadUnit}
          unitSystem={unitSystem}
          intervalMiles={intervalMiles}
          loading={loading}
          error={error}
          retryableError={retryableError}
          fieldErrors={fieldErrors}
          onChangeOrigin={(val, st) => {
            setOrigin(val);
            setStart(st);
            setFieldErrors((prev) => ({ ...prev, origin: undefined }));
            setError(null);
          }}
          onChangeDestination={(val, place) => {
            setDestination(val);
            setFinish(place);
            setFieldErrors((prev) => ({ ...prev, destination: undefined }));
            setError(null);
          }}
          onSwapLocations={handleSwapLocations}
          onChangeDeparture={(val) => {
            setDepartureLocal(val);
            setFieldErrors((prev) => ({ ...prev, departure: undefined }));
            setError(null);
          }}
          onChangeLoadWeight={(val) => {
            setLoadWeightLb(val);
            setFieldErrors((prev) => ({ ...prev, load: undefined }));
            setError(null);
          }}
          onChangeLoadUnit={(unit) => {
            const num = Number(loadWeightLb);
            if (loadWeightLb && !Number.isNaN(num)) {
              const converted =
                unit === "kg"
                  ? Math.round(num / 2.2046226218)
                  : Math.round(num * 2.2046226218);
              setLoadWeightLb(String(converted));
            }
            localStorage.setItem("routeshield_load_unit", unit);
            setLoadUnit(unit);
          }}
          onChangeUnitSystem={handleChangeUnitSystem}
          onChangeInterval={setIntervalMiles}
          onSubmit={handleCompareRoutes}
          onReset={handleReset}
          onClose={() => setPlannerOpen(false)}
        />

        <div className="my-4 border-t border-[#E5E7EB]" />

        <RouteOptionsList
          routes={routes}
          recommendation={recommendation}
          selectedRouteId={selectedRouteId}
          loading={loading}
          unitSystem={unitSystem}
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
            originTzIana={tripZone}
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
              originTzAbbr={zoneLabel}
              loadWeightLb={loadWeightLb}
              loadUnit={loadUnit}
              unitSystem={unitSystem}
              intervalMiles={intervalMiles}
              loading={loading}
              error={error}
              retryableError={retryableError}
              fieldErrors={fieldErrors}
              onChangeOrigin={(val, st) => {
                setOrigin(val);
                setStart(st);
                setFieldErrors((prev) => ({ ...prev, origin: undefined }));
                setError(null);
              }}
              onChangeDestination={(val, place) => {
                setDestination(val);
                setFinish(place);
                setFieldErrors((prev) => ({ ...prev, destination: undefined }));
                setError(null);
              }}
              onSwapLocations={handleSwapLocations}
              onChangeDeparture={(val) => {
                setDepartureLocal(val);
                setFieldErrors((prev) => ({ ...prev, departure: undefined }));
                setError(null);
              }}
              onChangeLoadWeight={(val) => {
                setLoadWeightLb(val);
                setFieldErrors((prev) => ({ ...prev, load: undefined }));
                setError(null);
              }}
              onChangeLoadUnit={(unit) => {
                const num = Number(loadWeightLb);
                if (loadWeightLb && !Number.isNaN(num)) {
                  const converted =
                    unit === "kg"
                      ? Math.round(num / 2.2046226218)
                      : Math.round(num * 2.2046226218);
                  setLoadWeightLb(String(converted));
                }
                localStorage.setItem("routeshield_load_unit", unit);
            setLoadUnit(unit);
              }}
              onChangeUnitSystem={handleChangeUnitSystem}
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
              unitSystem={unitSystem}
              onSelectRoute={setSelectedRouteId}
            />
          </div>
        )}
      </div>
    </main>
  );
}

export default App;
