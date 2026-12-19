import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import L from "leaflet";
import type {
  Checkpoint,
  HeatmapResponse,
  RouteOption,
  WeatherLayer,
} from "../types/api";
import {
  renderHeatmapDataUrl,
  sampleHeatmapAtPoint,
} from "../utils/heatmapCanvas";

export interface FallbackMapHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  worldView: () => void;
}

interface LeafletFallbackMapProps {
  routes: RouteOption[];
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
  weatherLayer: WeatherLayer;
  heatmapData: HeatmapResponse | null;
  hourOffset: number;
  originTzIana: string;
  plannerOpen: boolean;
}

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
    return new Date(etaUtc).toLocaleTimeString("en-US", {
      timeZone: ianaTz,
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    });
  } catch {
    return etaUtc;
  }
}

export const LeafletFallbackMap = forwardRef<
  FallbackMapHandle,
  LeafletFallbackMapProps
>(function LeafletFallbackMap(
  {
    routes,
    selectedRouteId,
    onSelectRoute,
    weatherLayer,
    heatmapData,
    hourOffset,
    originTzIana,
    plannerOpen,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const heatmapOverlayRef = useRef<L.ImageOverlay | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useImperativeHandle(ref, () => ({
    zoomIn: () => mapRef.current?.zoomIn(),
    zoomOut: () => mapRef.current?.zoomOut(),
    worldView: () => mapRef.current?.setView([20, 10], 2),
  }));

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [20, 10],
      zoom: 2,
      minZoom: 2,
      zoomControl: false,
      attributionControl: true,
    });

    const osmTiles = L.tileLayer(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
        noWrap: true,
      }
    );

    osmTiles.addTo(map);
    routeLayerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      routeLayerGroupRef.current = null;
      heatmapOverlayRef.current = null;
    };
  }, []);

  // Render routes and checkpoints
  useEffect(() => {
    const map = mapRef.current;
    const group = routeLayerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (!routes.length) return;

    const activeId = selectedRouteId ?? routes[0].id;
    const ordered = [
      ...routes.filter((r) => r.id !== activeId),
      ...routes.filter((r) => r.id === activeId),
    ];

    const bounds = L.latLngBounds([]);

    ordered.forEach((route) => {
      const isSelected = route.id === activeId;
      const latLngs: L.LatLngExpression[] = route.geometry.coordinates.map(
        ([lon, lat]) => {
          bounds.extend([lat, lon]);
          return [lat, lon];
        }
      );

      const line = L.polyline(latLngs, {
        color: isSelected ? "#C6FF00" : "#9CA3AF",
        weight: isSelected ? 5 : 3,
        opacity: isSelected ? 0.95 : 0.75,
      });

      line.on("click", () => onSelectRoute(route.id));
      line.addTo(group);
    });

    const activeRoute = routes.find((r) => r.id === activeId) ?? routes[0];
    activeRoute.checkpoints.forEach((cp: Checkpoint) => {
      const marker = L.circleMarker([cp.lat, cp.lon], {
        radius: cp.is_origin || cp.is_destination ? 7 : 5,
        color: cp.is_origin || cp.is_destination ? "#FFFFFF" : "#101010",
        weight: cp.is_origin || cp.is_destination ? 3 : 2,
        fillColor: cp.is_origin || cp.is_destination ? "#171A1F" : "#FFFFFF",
        fillOpacity: 1,
      });

      const dotColor = RISK_DOT_COLOR[cp.risk.level] || "#6B7280";
      const windText =
        cp.weather.available && cp.weather.wind_mph !== null
          ? `${cp.weather.wind_mph} mph wind`
          : "Wind N/A";
      const rainText =
        cp.weather.available && cp.weather.rain_in_hr !== null
          ? `${cp.weather.rain_in_hr} in/hr rain`
          : "Rain N/A";
      const snowText =
        cp.weather.available && cp.weather.snow_in_hr !== null
          ? `${cp.weather.snow_in_hr} in/hr snow`
          : "Snow N/A";
      const title = cp.is_origin
        ? "Origin"
        : cp.is_destination
          ? "Destination"
          : `Mile ${cp.mile_marker.toFixed(0)}`;
      const reason = cp.risk.reasons[0] || "";

      marker.bindPopup(
        `<div style="min-width:190px;max-width:240px;font-family:Inter,sans-serif;color:#101010;">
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
          <div style="font-size:11px;color:#4B5563;margin-bottom:4px;">${rainText} · ${snowText}</div>
          ${reason ? `<div style="font-size:11px;color:#6B7280;line-height:1.3;">${reason}</div>` : ""}
        </div>`
      );
      marker.addTo(group);
    });

    const isDesktop = window.innerWidth >= 1024;
    if (bounds.isValid()) {
      map.fitBounds(bounds, {
        paddingTopLeft: [60, 60],
        paddingBottomRight: [
          isDesktop && plannerOpen ? Math.round(window.innerWidth * 0.36) : 50,
          110,
        ],
      });
    }
  }, [routes, selectedRouteId, onSelectRoute, originTzIana, plannerOpen]);

  // Render weather heatmap overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!heatmapData || !heatmapData.frames.length || weatherLayer === "none") {
      if (heatmapOverlayRef.current) {
        heatmapOverlayRef.current.remove();
        heatmapOverlayRef.current = null;
      }
      return;
    }

    const frame =
      heatmapData.frames[Math.min(hourOffset, heatmapData.frames.length - 1)] ??
      heatmapData.frames[0];

    if (!canvasRef.current) {
      canvasRef.current = document.createElement("canvas");
    }

    const dataUrl = renderHeatmapDataUrl(
      frame,
      heatmapData.bounds,
      weatherLayer,
      canvasRef.current
    );

    const { min_lat, max_lat, min_lon, max_lon } = heatmapData.bounds;
    const overlayBounds = L.latLngBounds(
      [min_lat, min_lon],
      [max_lat, max_lon]
    );

    if (heatmapOverlayRef.current) {
      heatmapOverlayRef.current.setUrl(dataUrl);
      heatmapOverlayRef.current.setBounds(overlayBounds);
    } else {
      heatmapOverlayRef.current = L.imageOverlay(dataUrl, overlayBounds, {
        opacity: 0.85,
        interactive: false,
      }).addTo(map);
    }
  }, [heatmapData, hourOffset, weatherLayer]);

  // Map click to sample corridor weather
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const onClick = (e: L.LeafletMouseEvent) => {
      if (!heatmapData || !heatmapData.frames.length || weatherLayer === "none")
        return;
      const frame =
        heatmapData.frames[Math.min(hourOffset, heatmapData.frames.length - 1)] ??
        heatmapData.frames[0];
      const sampled = sampleHeatmapAtPoint(
        frame,
        heatmapData.bounds,
        e.latlng.lat,
        e.latlng.lng
      );
      if (!sampled) return;

      L.popup()
        .setLatLng(e.latlng)
        .setContent(
          `<div style="min-width:165px;font-size:12px;font-family:Inter,sans-serif;color:#101010;">
            <div style="font-weight:600;margin-bottom:3px;">Corridor Weather (+${hourOffset}h)</div>
            <div>Wind: <strong>${sampled.wind_mph == null ? "Unavailable" : sampled.wind_mph + " mph"}</strong></div>
            <div>Rain: <strong>${sampled.rain_in_hr == null ? "Unavailable" : sampled.rain_in_hr + " in/hr"}</strong></div>
            <div>Snow: <strong>${sampled.snow_in_hr == null ? "Unavailable" : sampled.snow_in_hr + " in/hr"}</strong></div>
          </div>`
        )
        .openOn(map);
    };

    map.on("click", onClick);
    return () => {
      map.off("click", onClick);
    };
  }, [heatmapData, hourOffset, weatherLayer]);

  return (
    <div
      ref={containerRef}
      className="w-full h-full bg-[#1D2127] brightness-[1.12] contrast-[0.95]"
    />
  );
});
