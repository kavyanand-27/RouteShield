export type UnitSystem = "imperial" | "metric";

export const MI_TO_KM = 1.609344;
export const MPH_TO_KMH = 1.609344;
export const IN_TO_MM = 25.4;

export function formatDistance(miles: number, unitSystem: UnitSystem, decimals = 0): string {
  if (unitSystem === "metric") {
    const km = miles * MI_TO_KM;
    return `${km.toFixed(decimals)} km`;
  }
  return `${miles.toFixed(decimals)} mi`;
}

export function formatWind(mph: number, unitSystem: UnitSystem): string {
  if (unitSystem === "metric") {
    return `${(mph * MPH_TO_KMH).toFixed(1)} km/h`;
  }
  return `${mph.toFixed(1)} mph`;
}

export function formatPrecip(inHr: number, unitSystem: UnitSystem): string {
  if (unitSystem === "metric") {
    return `${(inHr * IN_TO_MM).toFixed(1)} mm/hr`;
  }
  return `${inHr.toFixed(2)} in/hr`;
}
