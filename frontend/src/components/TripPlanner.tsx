import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpDown,
  Calendar,
  MapPin,
  RotateCcw,
  Truck,
  X,
} from "lucide-react";
import { geocodeLocation } from "../services/api";
import type { GeocodeResult } from "../types/api";
import type { UnitSystem } from "../utils/units";

export interface FieldErrors {
  origin?: string;
  destination?: string;
  departure?: string;
  load?: string;
}

interface TripPlannerProps {
  origin: string;
  destination: string;
  departureLocal: string;
  originTzAbbr: string;
  loadWeightLb: string;
  loadUnit: "lb" | "kg";
  unitSystem: UnitSystem;
  intervalMiles: 10 | 25 | 50;
  loading: boolean;
  error: string | null;
  retryableError?: boolean;
  fieldErrors?: FieldErrors;
  onChangeOrigin: (val: string, place?: GeocodeResult) => void;
  onChangeDestination: (val: string, place?: GeocodeResult) => void;
  onSwapLocations: () => void;
  onChangeDeparture: (val: string) => void;
  onChangeLoadWeight: (val: string) => void;
  onChangeLoadUnit: (unit: "lb" | "kg") => void;
  onChangeUnitSystem: (unitSystem: UnitSystem) => void;
  onChangeInterval: (val: 10 | 25 | 50) => void;
  onSubmit: () => void;
  onReset: () => void;
  onClose?: () => void;
}

function formatDepartureDisplay(localIso: string): string {
  if (!localIso) return "Select date & time";
  const d = new Date(localIso);
  if (Number.isNaN(d.getTime())) return localIso;
  const monthDay = d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  const time = d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  return `${monthDay}, ${time}`;
}

function formatLoadDisplay(val: string, unit: "lb" | "kg"): string {
  const num = Number(val);
  if (!val || Number.isNaN(num)) return "";
  return `${num.toLocaleString("en-US")} ${unit}`;
}

export function TripPlanner({
  origin,
  destination,
  departureLocal,
  originTzAbbr,
  loadWeightLb,
  loadUnit,
  unitSystem,
  intervalMiles,
  loading,
  error,
  retryableError,
  fieldErrors,
  onChangeOrigin,
  onChangeDestination,
  onSwapLocations,
  onChangeDeparture,
  onChangeLoadWeight,
  onChangeLoadUnit,
  onChangeUnitSystem,
  onChangeInterval,
  onSubmit,
  onReset,
  onClose,
}: TripPlannerProps) {
  const [originSuggestions, setOriginSuggestions] = useState<GeocodeResult[]>(
    []
  );
  const [destSuggestions, setDestSuggestions] = useState<GeocodeResult[]>([]);
  const [activeField, setActiveField] = useState<"origin" | "dest" | null>(
    null
  );
  const [loadFocused, setLoadFocused] = useState(false);
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const [notice, setNotice] = useState("");
  const activeQuery = activeField === "origin" ? origin : destination;
  useEffect(() => {
    if (!activeField || activeQuery.trim().length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const results = await geocodeLocation(activeQuery, controller.signal);
        if (controller.signal.aborted) return;
        if (activeField === "origin") setOriginSuggestions(results);
        else setDestSuggestions(results);
        if (!results.length) setNotice("No matches. Add a country or use latitude, longitude.");
      } catch {
        if (!controller.signal.aborted) setNotice("Search unavailable. Try again shortly.");
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeField, activeQuery]);

  function clearSuggestions() {
    setOriginSuggestions([]);
    setDestSuggestions([]);
    setNotice("");
  }

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setActiveField(null);
    onSubmit();
  };

  const openDatePicker = () => {
    const el = dateInputRef.current;
    if (!el) return;
    if (typeof el.showPicker === "function") {
      try {
        el.showPicker();
      } catch {
        el.focus();
      }
    } else {
      el.focus();
    }
  };

  return (
    <form onSubmit={handleFormSubmit} className="space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[20px] font-bold tracking-tight text-[#101010]">
          Plan a trip
        </h1>
        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Unit system"
            className="inline-flex rounded-md border border-[#D1D5DB] overflow-hidden text-[10px] font-semibold"
          >
            <button
              type="button"
              onClick={() => onChangeUnitSystem("imperial")}
              className={`px-1.5 py-0.5 cursor-pointer ${
                unitSystem === "imperial"
                  ? "bg-[#101010] text-white"
                  : "bg-white text-[#4B5563] hover:bg-[#F3F4F6]"
              }`}
            >
              IMP
            </button>
            <button
              type="button"
              onClick={() => onChangeUnitSystem("metric")}
              className={`px-1.5 py-0.5 cursor-pointer ${
                unitSystem === "metric"
                  ? "bg-[#101010] text-white"
                  : "bg-white text-[#4B5563] hover:bg-[#F3F4F6]"
              }`}
            >
              MET
            </button>
          </div>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4B5563] hover:text-[#101010] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close trip planner"
              title="Close (Esc)"
              className="w-7 h-7 hidden lg:inline-flex items-center justify-center rounded-lg text-[#4B5563] hover:text-[#101010] hover:bg-[#F3F4F6] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Origin & Destination with Swap */}
      <div className="flex items-center gap-2">
        <div className="flex flex-col items-center gap-1 py-1.5">
          <span className="w-2.5 h-2.5 rounded-full border-[2.5px] border-[#101010] bg-white" />
          <span className="w-[1.5px] h-4 border-l border-dashed border-[#9CA3AF]" />
          <MapPin className="w-3.5 h-3.5 text-[#101010] fill-[#101010]" />
        </div>

        <div className="flex-1 min-w-0 space-y-1.5 relative">
          {/* Origin */}
          <div className="relative">
            <input
              type="text"
              value={origin}
              onFocus={() => setActiveField("origin")}
              onBlur={() => { clearSuggestions(); setActiveField(null); }}
              onChange={(e) => {
                onChangeOrigin(e.target.value);
                clearSuggestions();
              }}
              placeholder="Origin (e.g. Chicago, IL)"
              disabled={loading}
              aria-label="Origin"
              className="w-full h-9 px-3 text-[13px] font-medium bg-white border border-[#D1D5DB] rounded-lg text-[#101010] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#101010] transition-colors"
            />
            {activeField === "origin" && notice && <div role="status" className="text-xs text-amber-800">{notice}</div>}
            {activeField === "origin" && originSuggestions.length > 0 && (
              <ul className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#E5E7EB] rounded-lg shadow-lg max-h-44 overflow-y-auto">
                {originSuggestions.map((item, idx) => (
                  <li key={`${item.label}-${idx}`}>
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        onChangeOrigin(item.label, item);
                        setOriginSuggestions([]);
                        setActiveField(null);
                      }}
                      className="w-full text-left px-3 py-2 text-xs text-[#101010] hover:bg-[#F3F4F6] transition-colors"
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Destination */}
          <div className="relative">
            <input
              type="text"
              value={destination}
              onFocus={() => setActiveField("dest")}
              onBlur={() => { clearSuggestions(); setActiveField(null); }}
              onChange={(e) => {
                onChangeDestination(e.target.value);
                clearSuggestions();
              }}
              placeholder="Destination (e.g. Indianapolis, IN)"
              disabled={loading}
              aria-label="Destination"
              className="w-full h-9 px-3 text-[13px] font-medium bg-white border border-[#D1D5DB] rounded-lg text-[#101010] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#101010] transition-colors"
            />
            {activeField === "dest" && notice && <div role="status" className="text-xs text-amber-800">{notice}</div>}
            {activeField === "dest" && destSuggestions.length > 0 && (
              <ul className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#E5E7EB] rounded-lg shadow-lg max-h-44 overflow-y-auto">
                {destSuggestions.map((item, idx) => (
                  <li key={`${item.label}-${idx}`}>
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        onChangeDestination(item.label, item);
                        setDestSuggestions([]);
                        setActiveField(null);
                      }}
                      className="w-full text-left px-3 py-2 text-xs text-[#101010] hover:bg-[#F3F4F6] transition-colors"
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={onSwapLocations}
          aria-label="Swap origin and destination"
          className="w-8 h-8 flex items-center justify-center rounded-lg border border-[#D1D5DB] text-[#4B5563] hover:text-[#101010] hover:border-[#101010] transition-colors cursor-pointer shrink-0"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Departure & Load Weight */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div
          onClick={openDatePicker}
          className="relative min-w-0 border border-[#D1D5DB] rounded-lg px-2.5 py-1.5 focus-within:border-[#101010] hover:border-[#9CA3AF] transition-colors cursor-pointer"
        >
          <span className="block text-[10px] font-medium text-[#6B7280] leading-tight">
            Departure ({originTzAbbr})
          </span>
          <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
            <Calendar className="w-3.5 h-3.5 text-[#4B5563] shrink-0" />
            <span className="text-xs font-semibold text-[#101010] truncate">
              {formatDepartureDisplay(departureLocal)}
            </span>
          </div>
          <input
            ref={dateInputRef}
            type="datetime-local"
            aria-label="Departure date and time"
            value={departureLocal}
            onChange={(e) => onChangeDeparture(e.target.value)}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        </div>

        <label
          className={`block min-w-0 border rounded-lg px-2.5 py-1.5 focus-within:border-[#101010] hover:border-[#9CA3AF] transition-colors ${
            fieldErrors?.load ? "border-red-500" : "border-[#D1D5DB]"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="block text-[10px] font-medium text-[#6B7280] leading-tight">
              Load
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                onChangeLoadUnit(loadUnit === "lb" ? "kg" : "lb");
              }}
              className="text-[10px] font-semibold text-[#4B5563] hover:text-[#101010] uppercase cursor-pointer"
              title="Switch between lb and kg"
            >
              {loadUnit}
            </button>
          </div>
          <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
            <Truck className="w-3.5 h-3.5 text-[#4B5563] shrink-0" />
            <input
              type={loadFocused ? "number" : "text"}
              min={0}
              step="any"
              aria-label={`Load weight in ${loadUnit}`}
              value={
                loadFocused
                  ? loadWeightLb
                  : formatLoadDisplay(loadWeightLb, loadUnit)
              }
              onFocus={() => setLoadFocused(true)}
              onBlur={() => setLoadFocused(false)}
              onChange={(e) => onChangeLoadWeight(e.target.value)}
              placeholder={loadUnit === "lb" ? "32,000 lb" : "14,515 kg"}
              className="w-full min-w-0 text-xs font-semibold text-[#101010] bg-transparent focus:outline-none"
            />
          </div>
        </label>
      </div>

      {/* Checkpoint Interval Segmented Control */}
      <div>
        <span className="block text-xs font-semibold text-[#101010] mb-1">
          Checkpoints
        </span>
        <div className="grid grid-cols-3 border border-[#D1D5DB] rounded-lg overflow-hidden">
          {([10, 25, 50] as const).map((val) => {
            const active = intervalMiles === val;
            return (
              <button
                key={val}
                type="button"
                onClick={() => onChangeInterval(val)}
                className={`py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "bg-[#101010] text-white"
                    : "bg-white text-[#4B5563] hover:bg-[#F9FAFB]"
                }`}
              >
                {unitSystem === "metric"
                  ? `${Math.round(val * 1.609344)} km`
                  : `${val} mi`}
              </button>
            );
          })}
        </div>
      </div>

      {/* Validation / API Error */}
      {error && (
        <div
          role="alert"
          className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between gap-2"
        >
          <span>{error}</span>
          {retryableError && !loading && (
            <button
              type="button"
              onClick={onSubmit}
              className="px-2 py-1 rounded bg-red-600 text-white font-semibold hover:bg-red-700 shrink-0 cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Submit Button */}
      <button
        type="submit"
        disabled={loading}
        className="w-full h-10 rounded-xl bg-[#101010] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#1F2937] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
      >
        {loading ? "Comparing routes..." : "Compare routes"}
        {!loading && <ArrowRight className="w-4 h-4" />}
      </button>
    </form>
  );
}
