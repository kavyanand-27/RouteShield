import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpDown,
  Calendar,
  MapPin,
  RotateCcw,
  Truck,
} from "lucide-react";
import { geocodeLocation } from "../services/api";
import type { GeocodeResult } from "../types/api";

interface TripPlannerProps {
  origin: string;
  destination: string;
  departureLocal: string;
  originTzAbbr: string;
  loadWeightLb: string;
  intervalMiles: 10 | 25 | 50;
  loading: boolean;
  error: string | null;
  onChangeOrigin: (val: string, tzState?: string) => void;
  onChangeDestination: (val: string) => void;
  onSwapLocations: () => void;
  onChangeDeparture: (val: string) => void;
  onChangeLoadWeight: (val: string) => void;
  onChangeInterval: (val: 10 | 25 | 50) => void;
  onSubmit: () => void;
  onReset: () => void;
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

function formatLoadDisplay(val: string): string {
  const num = Number(val);
  if (!val || Number.isNaN(num)) return "";
  return `${num.toLocaleString("en-US")} lb`;
}

export function TripPlanner({
  origin,
  destination,
  departureLocal,
  originTzAbbr,
  loadWeightLb,
  intervalMiles,
  loading,
  error,
  onChangeOrigin,
  onChangeDestination,
  onSwapLocations,
  onChangeDeparture,
  onChangeLoadWeight,
  onChangeInterval,
  onSubmit,
  onReset,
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
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, []);

  const triggerAutocomplete = (field: "origin" | "dest", query: string) => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    if (query.trim().length < 3) {
      if (field === "origin") setOriginSuggestions([]);
      else setDestSuggestions([]);
      return;
    }

    debounceRef.current = window.setTimeout(async () => {
      try {
        const results = await geocodeLocation(query);
        if (field === "origin") setOriginSuggestions(results);
        else setDestSuggestions(results);
      } catch {
        // Silently ignore autocomplete network errors; submit will validate
      }
    }, 300);
  };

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
      <div className="flex items-center justify-between">
        <h1 className="text-[20px] font-bold tracking-tight text-[#101010]">
          Plan a trip
        </h1>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4B5563] hover:text-[#101010] transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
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
              onBlur={() => setTimeout(() => setActiveField(null), 180)}
              onChange={(e) => {
                onChangeOrigin(e.target.value);
                triggerAutocomplete("origin", e.target.value);
              }}
              placeholder="Origin (e.g. Chicago, IL)"
              aria-label="Origin"
              className="w-full h-9 px-3 text-[13px] font-medium bg-white border border-[#D1D5DB] rounded-lg text-[#101010] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#101010] transition-colors"
            />
            {activeField === "origin" && originSuggestions.length > 0 && (
              <ul className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#E5E7EB] rounded-lg shadow-lg max-h-44 overflow-y-auto">
                {originSuggestions.map((item, idx) => (
                  <li key={`${item.label}-${idx}`}>
                    <button
                      type="button"
                      onMouseDown={() => {
                        onChangeOrigin(item.label, item.state);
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
              onBlur={() => setTimeout(() => setActiveField(null), 180)}
              onChange={(e) => {
                onChangeDestination(e.target.value);
                triggerAutocomplete("dest", e.target.value);
              }}
              placeholder="Destination (e.g. Indianapolis, IN)"
              aria-label="Destination"
              className="w-full h-9 px-3 text-[13px] font-medium bg-white border border-[#D1D5DB] rounded-lg text-[#101010] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#101010] transition-colors"
            />
            {activeField === "dest" && destSuggestions.length > 0 && (
              <ul className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#E5E7EB] rounded-lg shadow-lg max-h-44 overflow-y-auto">
                {destSuggestions.map((item, idx) => (
                  <li key={`${item.label}-${idx}`}>
                    <button
                      type="button"
                      onMouseDown={() => {
                        onChangeDestination(item.label);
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

        <label className="block min-w-0 border border-[#D1D5DB] rounded-lg px-2.5 py-1.5 focus-within:border-[#101010] hover:border-[#9CA3AF] transition-colors">
          <span className="block text-[10px] font-medium text-[#6B7280] leading-tight">
            Load
          </span>
          <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
            <Truck className="w-3.5 h-3.5 text-[#4B5563] shrink-0" />
            <input
              type={loadFocused ? "number" : "text"}
              min={0}
              step={500}
              aria-label="Load weight in pounds"
              value={loadFocused ? loadWeightLb : formatLoadDisplay(loadWeightLb)}
              onFocus={() => setLoadFocused(true)}
              onBlur={() => setLoadFocused(false)}
              onChange={(e) => onChangeLoadWeight(e.target.value)}
              placeholder="32,000 lb"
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
                {val} mi
              </button>
            );
          })}
        </div>
      </div>

      {/* Validation / API Error */}
      {error && (
        <div
          role="alert"
          className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
        >
          {error}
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
