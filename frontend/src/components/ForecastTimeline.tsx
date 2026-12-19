import { Pause, Play, RotateCcw } from "lucide-react";
import type { WeatherLayer } from "../types/api";

interface ForecastTimelineProps {
  hourOffset: number;
  isPlaying: boolean;
  weatherLayer: WeatherLayer;
  frameTimeUtc?: string | null;
  originTzIana: string;
  onChangeHour: (hour: number) => void;
  onTogglePlay: () => void;
}

const LAYER_LABELS: Record<WeatherLayer, string> = {
  wind: "Wind forecast",
  rain: "Rain forecast",
  snow: "Snow forecast",
  none: "Weather hidden",
};

const TICKS = [
  { hour: 0, label: "Now" },
  { hour: 12, label: "+12h" },
  { hour: 24, label: "+24h" },
  { hour: 36, label: "+36h" },
  { hour: 48, label: "+48h" },
];

function formatFrameTime(timeUtc: string | null | undefined, ianaTz: string): string {
  if (!timeUtc) return "";
  try {
    const iso = timeUtc.endsWith("Z") ? timeUtc : `${timeUtc}:00Z`;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const formatted = d.toLocaleString("en-US", {
      timeZone: ianaTz,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    });
    if (ianaTz === "Asia/Calcutta" || ianaTz === "Asia/Kolkata") {
      return formatted.replace(/GMT\+5:30|IST/g, "IST");
    }
    return formatted;
  } catch {
    return "";
  }
}

export function ForecastTimeline({
  hourOffset,
  isPlaying,
  weatherLayer,
  frameTimeUtc,
  originTzIana,
  onChangeHour,
  onTogglePlay,
}: ForecastTimelineProps) {
  const formattedTime = formatFrameTime(frameTimeUtc, originTzIana);
  const atEnd = hourOffset >= 48 && !isPlaying;

  return (
    <div className="bg-[#171A1F]/95 border border-white/15 rounded-2xl px-4 py-2.5 shadow-2xl flex items-center gap-4 w-full">
      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={isPlaying ? "Pause forecast" : atEnd ? "Replay forecast" : "Play forecast"}
        className="w-9 h-9 rounded-full bg-[#C6FF00] text-[#101010] flex items-center justify-center shrink-0 hover:brightness-95 transition cursor-pointer"
      >
        {isPlaying ? (
          <Pause className="w-4 h-4 fill-[#101010]" />
        ) : atEnd ? (
          <RotateCcw className="w-4 h-4 stroke-[2.5]" />
        ) : (
          <Play className="w-4 h-4 fill-[#101010] ml-0.5" />
        )}
      </button>

      <div className="shrink-0">
        <div className="text-xs font-semibold text-white whitespace-nowrap">
          {LAYER_LABELS[weatherLayer]}
        </div>
        {formattedTime && (
          <div className="text-[10px] text-white/65 whitespace-nowrap">
            {formattedTime}
          </div>
        )}
      </div>

      <div className="flex-1 flex flex-col gap-1">
        <input
          type="range"
          min={0}
          max={48}
          step={1}
          value={hourOffset}
          onChange={(e) => onChangeHour(Number(e.target.value))}
          aria-label="Forecast hour offset"
          className="w-full h-1 bg-white/25 rounded-lg appearance-none cursor-pointer accent-[#C6FF00]"
        />
        <div className="flex justify-between text-[11px] text-white/75 font-medium px-0.5">
          {TICKS.map((tick) => (
            <button
              key={tick.hour}
              type="button"
              onClick={() => onChangeHour(tick.hour)}
              className={`cursor-pointer transition-colors ${
                hourOffset === tick.hour
                  ? "text-[#C6FF00] font-semibold"
                  : "hover:text-white"
              }`}
            >
              {tick.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
