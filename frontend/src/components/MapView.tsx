import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { Globe, Layers, Maximize, Minimize, Minus, Plus } from "lucide-react";
import type {
  Checkpoint,
  HeatmapResponse,
  RouteOption,
  WeatherLayer,
} from "../types/api";
import {
  layerSummary,
  renderHeatmapDataUrl,
  sampleHeatmapAtPoint,
} from "../utils/heatmapCanvas";
import {
  LeafletFallbackMap,
  type FallbackMapHandle,
} from "./LeafletFallbackMap";
import {
  formatDistance,
  formatPrecip,
  formatWind,
  type UnitSystem,
} from "../utils/units";

function isWebGLSupported(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGL2RenderingContext && canvas.getContext("webgl2")
    );
  } catch {
    return false;
  }
}

interface MapViewProps {
  routes: RouteOption[];
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
  weatherLayer: WeatherLayer;
  onChangeWeatherLayer: (layer: WeatherLayer) => void;
  heatmapData: HeatmapResponse | null;
  hourOffset: number;
  originTzIana: string;
  unitSystem: UnitSystem;
  plannerOpen: boolean;
  onToggleFullMap: () => void;
}

const DARK_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
const WORLD_BOUNDS: [[number, number], [number, number]] = [
  [-165, -55],
  [175, 72],
];

const RISK_DOT_COLOR: Record<string, string> = {
  Low: "#10B981",
  Moderate: "#F59E0B",
  High: "#F97316",
  Severe: "#EF4444",
  "No Travel": "#991B1B",
  Unknown: "#6B7280",
};

function formatEta(etaUtc: string, ianaTz: string): string {
  try {
    const d = new Date(etaUtc);
    return d.toLocaleTimeString("en-US", {
      timeZone: ianaTz,
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    });
  } catch {
    return etaUtc;
  }
}

export function MapView({
  routes,
  selectedRouteId,
  onSelectRoute,
  weatherLayer,
  onChangeWeatherLayer,
  heatmapData,
  hourOffset,
  originTzIana,
  unitSystem,
  plannerOpen,
  onToggleFullMap,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const fallbackRef = useRef<FallbackMapHandle | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const heatmapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);
  const [useFallback, setUseFallback] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("map") === "fallback") return true;
    }
    return !isWebGLSupported();
  });

  // Initialize MapLibre instance with safe fallback on WebGL/style failure
  useEffect(() => {
    if (useFallback || !containerRef.current || mapRef.current) return;

    let map: maplibregl.Map;
    let isLoaded = false;
    try {
      maplibregl.setWorkerUrl(maplibreWorkerUrl);
      map = new maplibregl.Map({
        container: containerRef.current,
        style: DARK_STYLE_URL,
        center: [10, 20],
        zoom: 1.5,
        renderWorldCopies: false,
        attributionControl: false,
      });
    } catch {
      Promise.resolve().then(() => setUseFallback(true));
      return;
    }

    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      "bottom-left"
    );

    map.on("load", () => {
      isLoaded = true;
      setMapReady(true);
      const isDesktop = window.innerWidth >= 1024;
      map.fitBounds(WORLD_BOUNDS, {
        padding: {
          top: 40,
          bottom: 90,
          left: 40,
          right: isDesktop ? Math.round(window.innerWidth * 0.35) : 40,
        },
        duration: 0,
      });
    });

    map.on("error", (ev) => {
      const msg = String(ev?.error?.message || "");
      if (
        msg.toLowerCase().includes("webgl") ||
        msg.toLowerCase().includes("gpu") ||
        msg.toLowerCase().includes("style") ||
        !isLoaded
      ) {
        setUseFallback(true);
      }
    });

    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, [useFallback]);

  // Render routes & checkpoints whenever routes or selectedRouteId changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    // Remove existing route layers/sources
    const style = map.getStyle();
    if (style?.layers) {
      style.layers.forEach((layer: { id: string }) => {
        if (layer.id.startsWith("routeshield-route-")) {
          map.removeLayer(layer.id);
        }
      });
    }
    if (style?.sources) {
      Object.keys(style.sources).forEach((srcId) => {
        if (srcId.startsWith("routeshield-route-")) {
          map.removeSource(srcId);
        }
      });
    }

    // Clear old markers & popups
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    popupRef.current?.remove();

    if (!routes.length) {
      const isDesktop = window.innerWidth >= 1024;
      map.fitBounds(WORLD_BOUNDS, {
        padding: {
          top: 40,
          bottom: 90,
          left: 40,
          right: isDesktop && plannerOpen ? Math.round(window.innerWidth * 0.35) : 40,
        },
        duration: 600,
      });
      return;
    }

    const activeId = selectedRouteId ?? routes[0].id;
    // Draw alternatives first, then active route on top
    const ordered = [
      ...routes.filter((r) => r.id !== activeId),
      ...routes.filter((r) => r.id === activeId),
    ];

    const bounds = new maplibregl.LngLatBounds();

    ordered.forEach((route) => {
      const isSelected = route.id === activeId;
      const sourceId = `routeshield-route-${route.id}`;
      const layerId = `routeshield-route-line-${route.id}`;

      route.geometry.coordinates.forEach(([lon, lat]) => {
        bounds.extend([lon, lat]);
      });

      map.addSource(sourceId, {
        type: "geojson",
        data: {
          type: "Feature",
          properties: { id: route.id },
          geometry: route.geometry,
        },
      });

      map.addLayer({
        id: layerId,
        type: "line",
        source: sourceId,
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": isSelected ? "#C6FF00" : "#9CA3AF",
          "line-width": isSelected ? 5 : 3,
          "line-opacity": isSelected ? 0.95 : 0.75,
        },
      });

      map.on("click", layerId, () => {
        onSelectRoute(route.id);
      });
      map.on("mouseenter", layerId, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", layerId, () => {
        map.getCanvas().style.cursor = "";
      });
    });

    // Add checkpoint markers for the selected route
    const activeRoute = routes.find((r) => r.id === activeId) ?? routes[0];
    activeRoute.checkpoints.forEach((cp: Checkpoint) => {
      const el = document.createElement("button");
      el.type = "button";
      el.setAttribute(
        "aria-label",
        `Checkpoint at ${cp.mile_marker} miles (${cp.risk.level})`
      );

      if (cp.is_origin || cp.is_destination) {
        el.className =
          "w-4 h-4 rounded-full bg-[#171A1F] border-[3px] border-white shadow-lg cursor-pointer transition-transform hover:scale-125";
      } else {
        el.className =
          "w-3.5 h-3.5 rounded-full bg-white border-2 border-[#101010] shadow-md cursor-pointer transition-transform hover:scale-125";
      }

      el.addEventListener("click", (e) => {
        e.stopPropagation();
        popupRef.current?.remove();

        const dotColor = RISK_DOT_COLOR[cp.risk.level] || "#6B7280";
        const windText =
          cp.weather.available && cp.weather.wind_mph !== null
            ? `${formatWind(cp.weather.wind_mph, unitSystem)} wind`
            : "Wind N/A";
        const rainText =
          cp.weather.available && cp.weather.rain_in_hr !== null
            ? `${formatPrecip(cp.weather.rain_in_hr, unitSystem)} rain`
            : "Rain N/A";
        const snowText =
          cp.weather.available && cp.weather.snow_in_hr !== null
            ? `${formatPrecip(cp.weather.snow_in_hr, unitSystem)} snow`
            : "Snow N/A";

        const title = cp.is_origin
          ? "Origin"
          : cp.is_destination
            ? "Destination"
            : formatDistance(cp.mile_marker, unitSystem, 0);

        const reason = cp.risk.reasons[0] || "";

        const html = `
          <div style="min-width:190px;max-width:240px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
              <strong style="font-size:13px;font-weight:600;">${title}</strong>
              <span style="font-size:12px;color:#6B7280;">${formatEta(cp.eta_utc, originTzIana)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:500;margin-bottom:4px;">
              <span style="width:8px;height:8px;border-radius:9999px;background:${dotColor};display:inline-block;"></span>
              <span>${cp.risk.level}</span>
              <span style="color:#6B7280;">·</span>
              <span>${windText}</span>
            </div>
            <div style="font-size:11px;color:#4B5563;margin-bottom:4px;">
              ${rainText} · ${snowText}
            </div>
            ${reason ? `<div style="font-size:11px;color:#6B7280;line-height:1.3;">${reason}</div>` : ""}
          </div>
        `;

        popupRef.current = new maplibregl.Popup({
          closeButton: true,
          closeOnClick: true,
          className: "routeshield-popup",
          offset: 10,
        })
          .setLngLat([cp.lon, cp.lat])
          .setHTML(html)
          .addTo(map);
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([cp.lon, cp.lat])
        .addTo(map);
      markersRef.current.push(marker);
    });

    // Fit bounds with right-side padding for floating planner when open
    const isDesktop = window.innerWidth >= 1024;
    map.fitBounds(bounds, {
      padding: {
        top: 70,
        bottom: 120,
        left: 70,
        right: isDesktop && plannerOpen ? Math.round(window.innerWidth * 0.36) : 50,
      },
      duration: 600,
    });
  }, [routes, selectedRouteId, mapReady, onSelectRoute, originTzIana, unitSystem, plannerOpen]);

  // Render or update continuous weather heatmap layer below routes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const srcId = "routeshield-heatmap-src";
    const layerId = "routeshield-heatmap-layer";

    if (!heatmapData || !heatmapData.frames.length || weatherLayer === "none") {
      if (map.getLayer(layerId)) map.setLayoutProperty(layerId, "visibility", "none");
      return;
    }

    const frame =
      heatmapData.frames[Math.min(hourOffset, heatmapData.frames.length - 1)] ??
      heatmapData.frames[0];

    if (!heatmapCanvasRef.current) {
      heatmapCanvasRef.current = document.createElement("canvas");
    }

    const dataUrl = renderHeatmapDataUrl(
      frame,
      heatmapData.bounds,
      weatherLayer,
      heatmapCanvasRef.current
    );

    const { min_lon, max_lon, min_lat, max_lat } = heatmapData.bounds;
    const coords: [[number, number], [number, number], [number, number], [number, number]] = [
      [min_lon, max_lat],
      [max_lon, max_lat],
      [max_lon, min_lat],
      [min_lon, min_lat],
    ];

    const existingSrc = map.getSource(srcId) as maplibregl.ImageSource | undefined;
    if (existingSrc) {
      existingSrc.updateImage({ url: dataUrl, coordinates: coords });
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, "visibility", "visible");
      }
    } else {
      map.addSource(srcId, {
        type: "image",
        url: dataUrl,
        coordinates: coords,
      });

      const firstRouteLayer = map
        .getStyle()
        ?.layers?.find((l: { id: string }) => l.id.startsWith("routeshield-route-"))?.id;

      map.addLayer(
        {
          id: layerId,
          type: "raster",
          source: srcId,
          paint: {
            "raster-opacity": 0.85,
            "raster-fade-duration": 0,
          },
        },
        firstRouteLayer
      );
    }
  }, [heatmapData, hourOffset, weatherLayer, mapReady]);

  // Click on map to inspect interpolated weather at location
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const handleMapClick = (e: maplibregl.MapMouseEvent) => {
      if (!heatmapData || !heatmapData.frames.length || weatherLayer === "none") return;
      const frame =
        heatmapData.frames[Math.min(hourOffset, heatmapData.frames.length - 1)] ??
        heatmapData.frames[0];
      const sampled = sampleHeatmapAtPoint(
        frame,
        heatmapData.bounds,
        e.lngLat.lat,
        e.lngLat.lng
      );
      if (!sampled) return;

      popupRef.current?.remove();
      popupRef.current = new maplibregl.Popup({
        closeButton: true,
        closeOnClick: true,
        className: "routeshield-popup",
        offset: 8,
      })
        .setLngLat([e.lngLat.lng, e.lngLat.lat])
        .setHTML(
          `<div style="min-width:165px;font-size:12px;">
            <div style="font-weight:600;margin-bottom:3px;">Corridor Weather (+${hourOffset}h)</div>
            <div>Wind: <strong>${sampled.wind_mph == null ? "Unavailable" : sampled.wind_mph + " mph"}</strong></div>
            <div>Rain: <strong>${sampled.rain_in_hr == null ? "Unavailable" : sampled.rain_in_hr + " in/hr"}</strong></div>
            <div>Snow: <strong>${sampled.snow_in_hr == null ? "Unavailable" : sampled.snow_in_hr + " in/hr"}</strong></div>
          </div>`
        )
        .addTo(map);
    };

    map.on("click", handleMapClick);
    return () => {
      map.off("click", handleMapClick);
    };
  }, [heatmapData, hourOffset, weatherLayer, mapReady]);

  const handleZoomIn = () => {
    if (useFallback) fallbackRef.current?.zoomIn();
    else mapRef.current?.zoomIn({ duration: 250 });
  };
  const handleZoomOut = () => {
    if (useFallback) fallbackRef.current?.zoomOut();
    else mapRef.current?.zoomOut({ duration: 250 });
  };
  const handleWorldView = () => {
    if (useFallback) {
      fallbackRef.current?.worldView();
      return;
    }
    const isDesktop = window.innerWidth >= 1024;
    mapRef.current?.fitBounds(WORLD_BOUNDS, {
      padding: {
        top: 40,
        bottom: 90,
        left: 40,
        right: isDesktop ? Math.round(window.innerWidth * 0.35) : 40,
      },
      duration: 600,
    });
  };

  return (
    <div className="relative w-full h-full bg-[#1D2127]">
      {useFallback ? (
        <LeafletFallbackMap
          ref={fallbackRef}
          routes={routes}
          selectedRouteId={selectedRouteId}
          onSelectRoute={onSelectRoute}
          weatherLayer={weatherLayer}
          heatmapData={heatmapData}
          hourOffset={hourOffset}
          originTzIana={originTzIana}
          plannerOpen={plannerOpen}
        />
      ) : (
        <div
          ref={containerRef}
          className="w-full h-full brightness-[1.18] contrast-[0.95]"
        />
      )}

      {/* Top-left RouteShield Logo */}
      <div className="absolute top-5 left-5 z-10 flex items-center gap-2.5 select-none pointer-events-none">
        <div className="flex items-center gap-1">
          <span className="inline-block w-3.5 h-5 bg-[#C6FF00] -skew-x-12 rounded-[2px]" />
          <span className="inline-block w-3.5 h-5 bg-[#C6FF00] -skew-x-12 rounded-[2px]" />
        </div>
        <span className="text-white text-xl font-bold tracking-tight">
          RouteShield
        </span>
      </div>

      {/* Left-side Zoom & Layer Controls */}
      <div className="absolute top-20 left-5 z-10 flex flex-col items-start gap-2">
        <div className="w-fit self-start flex flex-col bg-[#1F242B]/95 border border-white/10 rounded-lg overflow-hidden shadow-lg">
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Zoom in"
            className="w-9 h-9 flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition-colors border-b border-white/10"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Zoom out"
            className="w-9 h-9 flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition-colors border-b border-white/10"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleWorldView}
            aria-label="World view"
            title="World view"
            className="w-9 h-9 flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition-colors border-b border-white/10"
          >
            <Globe className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToggleFullMap}
            aria-label={plannerOpen ? "View full map" : "Exit full map"}
            title={plannerOpen ? "View full map" : "Exit full map"}
            className={`w-9 h-9 flex items-center justify-center hover:bg-white/10 transition-colors ${
              !plannerOpen ? "text-[#C6FF00]" : "text-white/85 hover:text-white"
            }`}
          >
            {plannerOpen ? (
              <Maximize className="w-4 h-4" />
            ) : (
              <Minimize className="w-4 h-4" />
            )}
          </button>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setLayerMenuOpen((prev) => !prev)}
            aria-label="Weather layer"
            className="w-9 h-9 flex items-center justify-center bg-[#1F242B]/95 border border-white/10 rounded-lg text-white/85 hover:text-white hover:bg-white/10 transition-colors shadow-lg"
          >
            <Layers className="w-4 h-4" />
          </button>

          {layerMenuOpen && (
            <div className="absolute left-11 top-0 bg-[#1F242B] border border-white/15 rounded-lg p-1.5 shadow-xl min-w-[155px]">
              {(
                [
                  { id: "wind", label: "Wind speed (mph)" },
                  { id: "rain", label: "Rain (in/hr)" },
                  { id: "snow", label: "Snow (in/hr)" },
                  { id: "none", label: "Hide weather" },
                ] as { id: WeatherLayer; label: string }[]
              ).map((layer) => (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => {
                    onChangeWeatherLayer(layer.id);
                    setLayerMenuOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
                    weatherLayer === layer.id
                      ? "bg-[#C6FF00] text-[#101010]"
                      : "text-white/80 hover:bg-white/10"
                  }`}
                >
                  {layer.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Compact dynamic intensity legend */}
        {weatherLayer !== "none" && heatmapData && (
          <div className="bg-[#1F242B]/90 border border-white/10 rounded-lg px-2.5 py-2 shadow-lg text-[10px] text-white/85 w-[138px]">
            <div className="mb-1 tabular-nums text-white">
              {layerSummary(heatmapData.frames[hourOffset], weatherLayer)}
            </div>
            <div className="font-semibold mb-1 capitalize">
              {weatherLayer === "wind"
                ? `Wind (${unitSystem === "metric" ? "km/h" : "mph"})`
                : weatherLayer === "rain"
                  ? `Rain (${unitSystem === "metric" ? "mm/hr" : "in/hr"})`
                  : `Snow (${unitSystem === "metric" ? "mm/hr" : "in/hr"})`}
            </div>
            <div
              className="h-2 w-full rounded-full"
              style={{
                background:
                  weatherLayer === "wind"
                    ? "linear-gradient(90deg, rgba(59,130,246,0.15) 0%, #3B82F6 35%, #8B5CF6 70%, #A855F7 100%)"
                    : weatherLayer === "rain"
                      ? "linear-gradient(90deg, rgba(6,182,212,0.15) 0%, #06B6D4 25%, #2563EB 65%, #F97316 100%)"
                      : "linear-gradient(90deg, rgba(147,197,253,0.15) 0%, #93C5FD 50%, #F0F9FF 100%)",
              }}
            />
            <div className="flex justify-between text-[9px] text-white/65 mt-1">
              <span>0</span>
              <span>
                {weatherLayer === "wind"
                  ? unitSystem === "metric"
                    ? "56"
                    : "35"
                  : weatherLayer === "rain"
                    ? unitSystem === "metric"
                      ? "12.7"
                      : "0.5"
                    : unitSystem === "metric"
                      ? "25.4"
                      : "1.0"}
              </span>
              <span>
                {weatherLayer === "wind"
                  ? unitSystem === "metric"
                    ? "89+"
                    : "55+"
                  : weatherLayer === "rain"
                    ? unitSystem === "metric"
                      ? "25.4+"
                      : "1.0+"
                    : unitSystem === "metric"
                      ? "50.8+"
                      : "2.0+"}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
