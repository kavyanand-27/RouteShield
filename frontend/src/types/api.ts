export type RiskLevel =
  | "Low"
  | "Moderate"
  | "High"
  | "Severe"
  | "No Travel"
  | "Unknown";

export type WeatherLayer = "wind" | "rain" | "snow" | "none";

export interface GeocodeResult {
  label: string;
  lat: number;
  lon: number;
  country?: string;
  state?: string;
  municipality?: string;
}

export interface CheckpointWeather {
  available: boolean;
  wind_mph: number | null;
  rain_in_hr: number | null;
  snow_in_hr: number | null;
  forecast_time_utc: string | null;
}

export interface CheckpointRisk {
  level: RiskLevel;
  score: number | null;
  reasons: string[];
}

export interface Checkpoint {
  index: number;
  lat: number;
  lon: number;
  mile_marker: number;
  segment_miles: number;
  eta_utc: string;
  is_origin: boolean;
  is_destination: boolean;
  weather: CheckpointWeather;
  risk: CheckpointRisk;
}

export interface RiskSummary {
  has_no_travel: boolean;
  insufficient_forecast_coverage: boolean;
  highest_risk: RiskLevel;
  severe_miles: number;
  high_miles: number;
  moderate_miles: number;
  low_miles: number;
  unknown_miles: number;
  average_risk_score: number | null;
}

export interface RouteOption {
  id: string;
  name: string;
  distance_miles: number;
  duration_seconds: number;
  duration_minutes: number;
  recommended: boolean;
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
  risk_summary: RiskSummary;
  checkpoints: Checkpoint[];
}

export interface RouteRecommendation {
  recommended_route_id: string | null;
  no_travel_advised: boolean;
  insufficient_forecast_coverage: boolean;
  reason: string;
}

export interface RoutesResponse {
  origin: GeocodeResult;
  destination: GeocodeResult;
  departure_time_utc: string;
  load_weight_lb: number;
  interval_miles: number;
  recommendation: RouteRecommendation;
  routes: RouteOption[];
}

export interface RoutesRequest {
  origin: string | { lat: number; lon: number; label?: string };
  destination: string | { lat: number; lon: number; label?: string };
  departure_time: string;
  load_weight_lb: number;
  load_unit?: "lb" | "kg";
  interval_miles: 10 | 25 | 50;
}

export interface HeatmapPoint {
  lat: number;
  lon: number;
  wind_mph: number | null;
  rain_in_hr: number | null;
  snow_in_hr: number | null;
}

export interface HeatmapFrame {
  hour_offset: number;
  time_utc: string;
  points: HeatmapPoint[];
}

export interface HeatmapResponse {
  bounds: {
    min_lat: number;
    max_lat: number;
    min_lon: number;
    max_lon: number;
  };
  forecast_hours: number;
  frames: HeatmapFrame[];
}
