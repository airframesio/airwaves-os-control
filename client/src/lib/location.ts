// Station location helpers shared by Settings and the setup wizard.
//
// The manager (airwaves-manager src/location.rs) is the authority on what
// is shared; `approximatePosition` mirrors its grid so the page can preview
// an unsaved choice.

import type { LocationSource, ShareLevel } from "@/lib/api";

/** Grid sizes offered for approximate positions, km. */
export const APPROX_KM_CHOICES = [1, 2, 5, 10, 25] as const;

/** Positions worse than this are not precise enough for MLAT (manager MLAT_MAX_ACCURACY_M). */
export const MLAT_MAX_ACCURACY_M = 100;

/** The middle of the grid cell `km` wide that holds the point (as the manager computes it). */
export function approximatePosition(lat: number, lon: number, km: number): [number, number] {
  const k = Math.min(50, Math.max(1, km));
  const stepLat = k / 111.32;
  let cellLat = (Math.floor((lat + 90) / stepLat) + 0.5) * stepLat - 90;
  cellLat = Math.min(89.9, Math.max(-89.9, cellLat));
  const stepLon = k / (111.32 * Math.max(0.01, Math.cos((cellLat * Math.PI) / 180)));
  let cellLon = (Math.floor((lon + 180) / stepLon) + 0.5) * stepLon - 180;
  if (cellLon > 180) cellLon -= 360;
  const round = (v: number) => Math.round(v * 1e5) / 1e5;
  return [round(cellLat), round(cellLon)];
}

/** What a destination with `level` would get. */
export function sharedPreview(
  lat: number,
  lon: number,
  level: ShareLevel,
  km: number,
): [number, number] | null {
  if (level === "hidden") return null;
  return level === "approximate" ? approximatePosition(lat, lon, km) : [lat, lon];
}

/** "about 25 km", "±12 m". */
export function accuracyLabel(meters: number | null | undefined): string | null {
  if (meters == null || !Number.isFinite(meters) || meters <= 0) return null;
  if (meters >= 2000) return `about ${Math.round(meters / 1000)} km`;
  if (meters >= 100) return `about ${Math.round(meters / 10) * 10} m`;
  return `±${Math.max(1, Math.round(meters))} m`;
}

export function sourceLabel(source: LocationSource | "" | undefined): string {
  switch (source) {
    case "browser":
      return "From your browser";
    case "ip":
      return "From your internet address";
    case "search":
      return "From an address search";
    case "map":
      return "Placed on the map";
    case "manual":
      return "Typed in";
    case "netinstall":
      return "From the network install";
    default:
      return "Set earlier";
  }
}

/** Whether a position from `source` with `accuracy` is exact enough for MLAT. */
export function preciseEnoughForMlat(source: LocationSource | "" | undefined, accuracy: number | null | undefined): boolean {
  if (source === "ip") return false;
  return accuracy == null || accuracy <= MLAT_MAX_ACCURACY_M;
}

export function formatCoord(v: number, digits = 5): string {
  return v.toFixed(digits);
}

const ELEVATION = "https://api.open-meteo.com/v1/elevation";

/** Ground elevation in metres at a point (Copernicus DEM via Open-Meteo), or null. */
export async function groundElevation(lat: number, lon: number): Promise<number | null> {
  try {
    const res = await fetch(`${ELEVATION}?latitude=${lat.toFixed(5)}&longitude=${lon.toFixed(5)}`);
    if (!res.ok) return null;
    const body = (await res.json()) as { elevation?: number[] };
    const e = body.elevation?.[0];
    return typeof e === "number" && Number.isFinite(e) ? e : null;
  } catch {
    return null;
  }
}
