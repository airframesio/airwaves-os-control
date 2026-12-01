// Fixes and navaids for the map: what to ask for at each zoom, the request,
// and chart-style symbols. The points come from public-domain sources (FAA
// NASR and OurAirports) through a public read-only API; nothing is sent but
// the map area. Off by default, and only fetched while the overlay is on.

/** Public points API (free, no sign-in). Only the visible area is sent. */
export const NAV_POINTS_API = "https://api.airframes.io";

export const NAV_POINTS_CREDIT = "Fixes and navaids: FAA NASR, OurAirports. Not for navigation";

/** Navaids show from this zoom, waypoints and other fixes from FIX_MIN_ZOOM. */
export const NAVAID_MIN_ZOOM = 6;
export const FIX_MIN_ZOOM = 8;
/** Idents next to the symbols from this zoom. */
export const NAV_LABEL_MIN_ZOOM = 9;
const LIMIT = 1500;

export type NavKind = "fix" | "navaid" | "ils";

export interface NavPoint {
  key: string;
  ident: string;
  kind: NavKind;
  type: string;
  name?: string | null;
  lat: number;
  lon: number;
  country?: string | null;
  region?: string | null;
  state?: string | null;
  sources?: string[];
  freq_mhz?: number | null;
  freq_khz?: number | null;
  channel?: string | null;
  mag_var?: number | null;
  elevation_ft?: number | null;
  status?: string | null;
  city?: string | null;
  charts?: string[] | null;
  usage?: string | null;
  airport?: string | null;
  runway?: string | null;
  seen_count?: number | null;
  last_seen_at?: string | null;
}

export interface NavPointsResponse {
  points: NavPoint[];
  truncated: boolean;
  count: number;
}

/** Types hidden even with the overlay on: test VORs, marker beacons, localizers. */
const HIDDEN_TYPES = new Set(["vot", "marker", "localizer"]);

/**
 * What a map view asks for: one request, or two when the view crosses the
 * antimeridian. Empty when it is zoomed out too far for anything. Leaflet's
 * bounds are not wrapped after panning around the world, so they are brought
 * back into -180..180 first.
 */
export function navPointsQueries(bounds: { west: number; south: number; east: number; north: number }, zoom: number): string[] {
  if (zoom < NAVAID_MIN_ZOOM) return [];
  // Pad the view and snap it to a grid, so small pans reuse the last answer.
  const step = zoom >= 10 ? 0.25 : zoom >= FIX_MIN_ZOOM ? 0.5 : 2;
  const padX = (bounds.east - bounds.west) * 0.15;
  const padY = (bounds.north - bounds.south) * 0.15;
  const snapDown = (v: number) => Math.floor(v / step) * step;
  const snapUp = (v: number) => Math.ceil(v / step) * step;
  const shift = 360 * Math.round((bounds.west + bounds.east) / 2 / 360);
  let west = snapDown(bounds.west - shift - padX);
  let east = snapUp(bounds.east - shift + padX);
  if (east - west >= 360) {
    west = -180;
    east = 180;
  }
  const south = Math.max(-90, snapDown(bounds.south - padY));
  const north = Math.min(90, snapUp(bounds.north + padY));
  const ranges: [number, number][] =
    west < -180 ? [[west + 360, 180], [-180, east]] : east > 180 ? [[west, 180], [-180, east - 360]] : [[west, east]];
  return ranges.map(([w, e]) => {
    const params = new URLSearchParams({
      bbox: [w, south, e, north].map((v) => +v.toFixed(2)).join(","),
      kind: zoom >= FIX_MIN_ZOOM ? "fix,navaid" : "navaid",
      limit: String(LIMIT),
    });
    if (zoom >= FIX_MIN_ZOOM) {
      params.set("learned", "true");
      params.set("min_seen", "2");
    }
    return `${NAV_POINTS_API}/fixes?${params}`;
  });
}

/** The longitude of the world copy nearest the map's center, so points draw where the user is looking. */
export const nearestLon = (lon: number, centerLon: number) => lon + 360 * Math.round((centerLon - lon) / 360);

export async function fetchNavPoints(url: string, signal?: AbortSignal): Promise<NavPointsResponse> {
  const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as Partial<NavPointsResponse>;
  const points = (Array.isArray(body.points) ? body.points : []).filter(
    (p) => p && typeof p.lat === "number" && typeof p.lon === "number" && !HIDDEN_TYPES.has(p.type) && p.kind !== "ils",
  );
  return { points, truncated: !!body.truncated, count: body.count ?? points.length };
}

// ── Labels ───────────────────────────────────────────────────────────────────

const TYPE_LABELS: Record<string, string> = {
  vor: "VOR",
  vordme: "VOR-DME",
  vortac: "VORTAC",
  tacan: "TACAN",
  dme: "DME",
  ndb: "NDB",
  ndbdme: "NDB-DME",
  waypoint: "Waypoint",
  reporting_point: "Reporting point",
  computer_fix: "Computer navigation fix",
  military_reporting_point: "Military reporting point",
  military_waypoint: "Military waypoint",
  nrs_waypoint: "Navigation reference system waypoint",
  vfr_waypoint: "VFR waypoint",
  radar_fix: "Radar fix",
  learned: "Waypoint from flight plans",
};

export const navTypeLabel = (p: Pick<NavPoint, "type" | "kind">) =>
  TYPE_LABELS[p.type] ?? (p.kind === "navaid" ? "Navaid" : "Fix");

const SOURCE_LABELS: Record<string, string> = {
  "faa-nasr": "FAA NASR",
  ourairports: "OurAirports",
  airframes: "Aircraft flight plans",
};

export const navSourcesLabel = (sources: string[] | undefined) =>
  (sources ?? []).map((s) => SOURCE_LABELS[s] ?? s).join(", ");

/** The frequency as it is printed on charts: MHz for VORs, kHz for NDBs. */
export function navFrequency(p: NavPoint): string | null {
  if (p.type === "ndb" || p.type === "ndbdme") {
    const khz = p.freq_khz ?? (p.freq_mhz != null ? p.freq_mhz * 1000 : null);
    return khz != null ? `${+khz.toFixed(1)} kHz` : null;
  }
  if (p.freq_mhz != null) return `${p.freq_mhz.toFixed(2)} MHz`;
  return null;
}

export function formatLatLon(lat: number, lon: number): string {
  const part = (v: number, pos: string, neg: string) => {
    // Round the total minutes first, so 37.999999 reads 38°00.00′, not 37°60.00′.
    const total = Math.round(Math.abs(v) * 6000);
    const d = Math.floor(total / 6000);
    const m = (total % 6000) / 100;
    return `${d}°${m.toFixed(2).padStart(5, "0")}′${v >= 0 ? pos : neg}`;
  };
  return `${part(lat, "N", "S")} ${part(lon, "E", "W")}`;
}

// ── Symbols ──────────────────────────────────────────────────────────────────
// Drawn like the symbols on aeronautical charts: a hexagon for a VOR (in a
// box with DME, with tabs for a VORTAC or TACAN), a box for a DME, a dotted
// circle for an NDB, a triangle for a fix (filled when it is a reporting
// point). 20 x 20, centered on the point.

export const NAVAID_COLOR = { light: "#1d4ed8", dark: "#7dd3fc" };
export const NDB_COLOR = { light: "#a21caf", dark: "#f0abfc" };
export const FIX_COLOR = { light: "#0f766e", dark: "#5eead4" };
export const LEARNED_COLOR = { light: "#64748b", dark: "#cbd5e1" };

export type NavSymbol = "vor" | "vordme" | "vortac" | "dme" | "ndb" | "ndbdme" | "reporting" | "fix" | "learned";

export function navSymbolOf(p: Pick<NavPoint, "type" | "kind">): NavSymbol {
  switch (p.type) {
    case "vor":
    case "vordme":
    case "vortac":
    case "dme":
    case "ndb":
    case "ndbdme":
      return p.type;
    case "tacan":
      return "vortac";
    case "reporting_point":
    case "military_reporting_point":
      return "reporting";
    case "learned":
      return "learned";
    default:
      return p.kind === "navaid" ? "vor" : "fix";
  }
}

const HEX = "M6.5 4.3h7L17 10l-3.5 5.7h-7L3 10Z";
const DOT = (c: string) => `<circle cx="10" cy="10" r="1.4" fill="${c}"/>`;
const HALO = (dark: boolean) => (dark ? "#0f172a" : "#ffffff");

export function navSymbolSvg(symbol: NavSymbol, dark: boolean): string {
  const mode = dark ? "dark" : "light";
  const halo = HALO(dark);
  const wrap = (inner: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20">${inner}</svg>`;
  const both = (shape: (stroke: string, width: number) => string, color: string) => shape(halo, 3.2) + shape(color, 1.4);
  const nav = NAVAID_COLOR[mode];
  const ndb = NDB_COLOR[mode];
  const fix = FIX_COLOR[mode];
  switch (symbol) {
    case "vor":
      return wrap(both((s, w) => `<path d="${HEX}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linejoin="round"/>`, nav) + DOT(nav));
    case "vordme":
      return wrap(
        both((s, w) => `<rect x="2.5" y="3.5" width="15" height="13" fill="none" stroke="${s}" stroke-width="${w}"/>`, nav) +
          both((s, w) => `<path d="${HEX}" fill="none" stroke="${s}" stroke-width="${w * 0.8}" stroke-linejoin="round"/>`, nav) +
          DOT(nav),
      );
    case "vortac": {
      // A hexagon with three filled tabs on alternate sides.
      const tabs = "M6.5 4.3h7l-.9-2.8h-5.2ZM17 10l-3.5 5.7 2.6 1.4 3.4-5.6ZM3 10l3.5 5.7-2.6 1.4L.5 11.5Z";
      return wrap(
        `<path d="${tabs}" fill="${nav}" stroke="${halo}" stroke-width="1.2" stroke-linejoin="round"/>` +
          both((s, w) => `<path d="${HEX}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linejoin="round"/>`, nav) +
          DOT(nav),
      );
    }
    case "dme":
      return wrap(both((s, w) => `<rect x="4" y="4" width="12" height="12" fill="none" stroke="${s}" stroke-width="${w}"/>`, nav) + DOT(nav));
    case "ndb":
    case "ndbdme": {
      const ring = (r: number, n: number) =>
        Array.from({ length: n }, (_, i) => {
          const a = (i / n) * Math.PI * 2;
          return `<circle cx="${(10 + r * Math.cos(a)).toFixed(2)}" cy="${(10 + r * Math.sin(a)).toFixed(2)}" r="0.9" fill="${ndb}"/>`;
        }).join("");
      const box =
        symbol === "ndbdme"
          ? both((s, w) => `<rect x="1.5" y="1.5" width="17" height="17" fill="none" stroke="${s}" stroke-width="${w * 0.8}"/>`, ndb)
          : "";
      return wrap(`<circle cx="10" cy="10" r="7.6" fill="${halo}" opacity="0.55"/>` + box + ring(6.6, 14) + ring(4, 9) + `<circle cx="10" cy="10" r="2" fill="${ndb}"/>`);
    }
    case "reporting":
      return wrap(`<path d="M10 3.5 16.5 15h-13Z" fill="${fix}" stroke="${halo}" stroke-width="1.6" stroke-linejoin="round"/>`);
    case "learned":
      return wrap(
        both((s, w) => `<path d="M10 5 15 14H5Z" fill="none" stroke="${s}" stroke-width="${w}" stroke-linejoin="round" stroke-dasharray="${s === halo ? "none" : "2 1.4"}"/>`, LEARNED_COLOR[mode]),
      );
    case "fix":
    default:
      return wrap(both((s, w) => `<path d="M10 4.5 15.5 14h-11Z" fill="none" stroke="${s}" stroke-width="${w}" stroke-linejoin="round"/>`, fix));
  }
}

export const NAV_LEGEND: { symbol: NavSymbol; label: string }[] = [
  { symbol: "vor", label: "VOR" },
  { symbol: "vordme", label: "VOR-DME" },
  { symbol: "vortac", label: "VORTAC" },
  { symbol: "ndb", label: "NDB" },
  { symbol: "reporting", label: "Reporting point" },
  { symbol: "fix", label: "Waypoint" },
  { symbol: "learned", label: "Learned" },
];
