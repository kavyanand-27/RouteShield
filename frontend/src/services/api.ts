import axios from "axios";
import type {
  GeocodeResult,
  HeatmapResponse,
  RoutesRequest,
  RoutesResponse,
} from "../types/api";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000/api";

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 75000,
});

export async function geocodeLocation(query: string, signal?: AbortSignal): Promise<GeocodeResult[]> {
  const { data } = await apiClient.get<{ results: GeocodeResult[] }>(
    "/geocode/",
    { params: { q: query }, signal }
  );
  return data.results;
}

export async function fetchRoutes(
  payload: RoutesRequest,
  signal?: AbortSignal
): Promise<RoutesResponse> {
  const { data } = await apiClient.post<RoutesResponse>("/routes/", payload, {
    signal,
  });
  return data;
}

export async function fetchWeatherHeatmap(
  coordinates: [number, number][],
  gridSize = 5,
  signal?: AbortSignal
): Promise<HeatmapResponse> {
  const { data } = await apiClient.post<HeatmapResponse>(
    "/weather/heatmap/",
    {
      coordinates,
      grid_size: gridSize,
    },
    { signal }
  );
  return data;
}
