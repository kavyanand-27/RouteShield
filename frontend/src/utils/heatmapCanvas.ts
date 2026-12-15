import type { HeatmapFrame, WeatherLayer } from "../types/api";

type Rgba = [number, number, number, number];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(c1: Rgba, c2: Rgba, t: number): Rgba {
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t)),
    Math.round(lerp(c1[3], c2[3], t)),
  ];
}

function colorForValue(value: number, layer: WeatherLayer): Rgba {
  if (layer === "none" || value <= 0) return [0, 0, 0, 0];

  if (layer === "wind") {
    // 0 -> transparent, 15 -> blue, 35 -> violet, 55+ -> purple
    if (value < 5) return [0, 0, 0, 0];
    if (value < 15) {
      return lerpColor([59, 130, 246, 0], [59, 130, 246, 95], (value - 5) / 10);
    }
    if (value < 35) {
      return lerpColor([59, 130, 246, 95], [139, 92, 246, 145], (value - 15) / 20);
    }
    const t = Math.min(1, (value - 35) / 20);
    return lerpColor([139, 92, 246, 145], [168, 85, 247, 185], t);
  }

  if (layer === "rain") {
    // 0 -> transparent, 0.10 -> cyan, 0.50 -> blue, 1.0+ -> orange
    if (value < 0.1) {
      return lerpColor([6, 182, 212, 0], [6, 182, 212, 110], value / 0.1);
    }
    if (value < 0.5) {
      return lerpColor([6, 182, 212, 110], [37, 99, 235, 155], (value - 0.1) / 0.4);
    }
    const t = Math.min(1, (value - 0.5) / 0.5);
    return lerpColor([37, 99, 235, 155], [249, 115, 22, 190], t);
  }

  // Snow: 0 -> transparent, 0.5 -> light blue, 2.0+ -> icy white
  if (value < 0.5) {
    return lerpColor([147, 197, 253, 0], [147, 197, 253, 120], value / 0.5);
  }
  const t = Math.min(1, (value - 0.5) / 1.5);
  return lerpColor([147, 197, 253, 120], [240, 249, 255, 190], t);
}

/**
 * Bilinearly interpolate a 5x5 (or NxN) grid onto an offscreen canvas
 * and return a data URL for MapLibre's image source.
 */
export function renderHeatmapDataUrl(
  frame: HeatmapFrame,
  bounds: { min_lat: number; max_lat: number; min_lon: number; max_lon: number },
  layer: WeatherLayer,
  canvas: HTMLCanvasElement,
  size = 128
): string {
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx || layer === "none" || !frame.points.length) {
    ctx?.clearRect(0, 0, size, size);
    return canvas.toDataURL();
  }

  const gridN = Math.round(Math.sqrt(frame.points.length));
  if (gridN < 2 || gridN * gridN !== frame.points.length) {
    ctx.clearRect(0, 0, size, size);
    return canvas.toDataURL();
  }

  // Points are ordered lat outer (min->max), lon inner (min->max)
  const getVal = (iLat: number, iLon: number): number => {
    const pt = frame.points[iLat * gridN + iLon];
    if (!pt) return 0;
    if (layer === "wind") return pt.wind_mph;
    if (layer === "rain") return pt.rain_in_hr;
    return pt.snow_in_hr;
  };

  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let py = 0; py < size; py++) {
    // Canvas y=0 is top (max_lat), y=size-1 is bottom (min_lat)
    const vNorm = 1 - py / (size - 1);
    const fLat = vNorm * (gridN - 1);
    const i0 = Math.min(gridN - 2, Math.floor(fLat));
    const ty = fLat - i0;

    for (let px = 0; px < size; px++) {
      const uNorm = px / (size - 1);
      const fLon = uNorm * (gridN - 1);
      const j0 = Math.min(gridN - 2, Math.floor(fLon));
      const tx = fLon - j0;

      const v00 = getVal(i0, j0);
      const v10 = getVal(i0, j0 + 1);
      const v01 = getVal(i0 + 1, j0);
      const v11 = getVal(i0 + 1, j0 + 1);

      const val = lerp(lerp(v00, v10, tx), lerp(v01, v11, tx), ty);
      const [r, g, b, a] = colorForValue(val, layer);

      const idx = (py * size + px) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }

  ctx.putImageData(img, 0, 0);
  void bounds;
  return canvas.toDataURL();
}

export function sampleHeatmapAtPoint(
  frame: HeatmapFrame,
  bounds: { min_lat: number; max_lat: number; min_lon: number; max_lon: number },
  lat: number,
  lon: number
): { wind_mph: number; rain_in_hr: number; snow_in_hr: number } | null {
  if (
    lat < bounds.min_lat ||
    lat > bounds.max_lat ||
    lon < bounds.min_lon ||
    lon > bounds.max_lon
  ) {
    return null;
  }
  const gridN = Math.round(Math.sqrt(frame.points.length));
  if (gridN < 2 || gridN * gridN !== frame.points.length) return null;

  const vNorm = (lat - bounds.min_lat) / (bounds.max_lat - bounds.min_lat);
  const uNorm = (lon - bounds.min_lon) / (bounds.max_lon - bounds.min_lon);
  const fLat = Math.max(0, Math.min(gridN - 1, vNorm * (gridN - 1)));
  const fLon = Math.max(0, Math.min(gridN - 1, uNorm * (gridN - 1)));

  const i0 = Math.min(gridN - 2, Math.floor(fLat));
  const j0 = Math.min(gridN - 2, Math.floor(fLon));
  const ty = fLat - i0;
  const tx = fLon - j0;

  const interp = (field: "wind_mph" | "rain_in_hr" | "snow_in_hr") => {
    const v00 = frame.points[i0 * gridN + j0][field];
    const v10 = frame.points[i0 * gridN + j0 + 1][field];
    const v01 = frame.points[(i0 + 1) * gridN + j0][field];
    const v11 = frame.points[(i0 + 1) * gridN + j0 + 1][field];
    return lerp(lerp(v00, v10, tx), lerp(v01, v11, tx), ty);
  };

  return {
    wind_mph: Number(interp("wind_mph").toFixed(1)),
    rain_in_hr: Number(interp("rain_in_hr").toFixed(2)),
    snow_in_hr: Number(interp("snow_in_hr").toFixed(2)),
  };
}
