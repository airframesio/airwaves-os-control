// Map layers for the Map page: basemaps, overlays, the icons for data types
// the shared aircraft and marine sets don't cover, and the geometry the
// overlays need (range rings, the range outline, day and night).

// ── Basemaps ─────────────────────────────────────────────────────────────────

export type BasemapId = "auto" | "dark" | "light" | "streets" | "satellite" | "terrain" | "radar";

/** Raster tiles drawn instead of the vector style when MapLibre can't run or the style fails. */
export interface RasterTiles {
  url: string;
  attribution: string;
  subdomains?: string;
  maxNativeZoom?: number;
  /** CSS filter on the tiles, so the fallback keeps the basemap's look. */
  filter?: string;
}

export interface Basemap {
  id: Exclude<BasemapId, "auto">;
  label: string;
  hint: string;
  /** Map background behind the tiles while they load (any CSS background). */
  background: string;
  /** True when the tiles are dark, so labels and rings use light colors. */
  dark: boolean;
  /** Used when the vector basemap can't be drawn on this browser. */
  fallback: RasterTiles;
}

const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const OSM_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const EOX_CREDIT =
  '<a href="https://s2maps.eu">Sentinel-2 cloudless 2016</a> by <a href="https://eox.at">EOX IT Services GmbH</a> (contains modified Copernicus Sentinel data 2016, CC BY 4.0)';

/** The dot-matrix board under the Radar basemap (drawn in CSS, the style has no background). */
const RADAR_BOARD = "radial-gradient(circle, rgba(88,248,96,0.16) 1px, transparent 1.4px) 0 0 / 14px 14px, #010703";

// All keyless. The vector styles (mapStyles.ts) are the same ones the other
// Airframes maps use: OpenFreeMap, EOX Sentinel-2 cloudless 2016 and AWS
// Terrain Tiles. (CARTO's basemaps showed "API key required" tiles on
// devices, so they are not used.)
export const BASEMAPS: Basemap[] = [
  {
    id: "light",
    label: "Light",
    hint: "Quiet, so traffic stands out",
    background: "#f2f3f0",
    dark: false,
    fallback: { url: OSM_TILES, attribution: OSM, maxNativeZoom: 19, filter: "grayscale(1) brightness(1.06) contrast(0.88)" },
  },
  {
    id: "dark",
    label: "Dark",
    hint: "For night use",
    background: "#0f172a",
    dark: true,
    fallback: {
      url: OSM_TILES,
      attribution: OSM,
      maxNativeZoom: 19,
      filter: "invert(1) hue-rotate(180deg) grayscale(0.7) brightness(0.82) contrast(0.9)",
    },
  },
  {
    id: "streets",
    label: "Streets",
    hint: "Roads, parks and buildings",
    background: "#f2efe9",
    dark: false,
    fallback: { url: OSM_TILES, attribution: OSM, maxNativeZoom: 19 },
  },
  {
    // EOX Sentinel-2 cloudless 2016 is CC BY 4.0; later years are
    // non-commercial only, so stay on 2016.
    id: "satellite",
    label: "Satellite",
    hint: "Sentinel-2 imagery with place names",
    background: "#0b1a2a",
    dark: true,
    fallback: {
      url: "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg",
      attribution: EOX_CREDIT,
      maxNativeZoom: 14,
    },
  },
  {
    id: "terrain",
    label: "Terrain",
    hint: "Streets with shaded relief",
    background: "#f2efe9",
    dark: false,
    fallback: {
      url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
      attribution: `${OSM}, SRTM | style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`,
      subdomains: "abc",
      maxNativeZoom: 17,
    },
  },
  {
    id: "radar",
    label: "Radar",
    hint: "Green outlines on black, like a plotting scope",
    background: RADAR_BOARD,
    dark: true,
    fallback: {
      url: OSM_TILES,
      attribution: OSM,
      maxNativeZoom: 19,
      filter: "invert(1) grayscale(1) sepia(1) hue-rotate(70deg) saturate(3.5) brightness(0.55) contrast(1.3)",
    },
  },
];

export const SEAMARKS = {
  url: "https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png",
  attribution: 'Sea marks &copy; <a href="https://www.openseamap.org">OpenSeaMap</a> contributors',
};

export function basemapFor(id: BasemapId, darkTheme: boolean): Basemap {
  const resolved = id === "auto" ? (darkTheme ? "dark" : "light") : id;
  return BASEMAPS.find((b) => b.id === resolved) ?? BASEMAPS[0];
}

// ── What the map shows ───────────────────────────────────────────────────────

/** A kind of thing on the map, with its own row in the layers panel. */
export type DataLayer = "aircraft" | "vessels" | "aids" | "sondes" | "beacons" | "mesh" | "iridium" | "external";

export type Overlay = "trails" | "labels" | "station" | "rings" | "outline" | "daynight" | "seamarks" | "navpoints";

export interface MapLayerSettings {
  basemap: BasemapId;
  data: Record<DataLayer, boolean>;
  overlays: Record<Overlay, boolean>;
}

export const DEFAULT_LAYERS: MapLayerSettings = {
  basemap: "auto",
  data: { aircraft: true, vessels: true, aids: true, sondes: true, beacons: true, mesh: true, iridium: true, external: true },
  overlays: { trails: false, labels: false, station: true, rings: true, outline: false, daynight: false, seamarks: false, navpoints: false },
};

const LAYERS_KEY = "airwaves.map.layers";

export function loadLayerSettings(): MapLayerSettings {
  try {
    const raw = localStorage.getItem(LAYERS_KEY);
    if (!raw) return DEFAULT_LAYERS;
    const saved = JSON.parse(raw) as Partial<MapLayerSettings>;
    return {
      basemap: BASEMAPS.some((b) => b.id === saved.basemap) || saved.basemap === "auto" ? saved.basemap! : "auto",
      data: { ...DEFAULT_LAYERS.data, ...(saved.data ?? {}) },
      overlays: { ...DEFAULT_LAYERS.overlays, ...(saved.overlays ?? {}) },
    };
  } catch {
    return DEFAULT_LAYERS;
  }
}

export function saveLayerSettings(settings: MapLayerSettings) {
  try {
    localStorage.setItem(LAYERS_KEY, JSON.stringify(settings));
  } catch {
    // Private windows and full storage: the choice lasts for this visit.
  }
}

// ── Icons the shared sets don't have ─────────────────────────────────────────
// Drawn on the same 32 x 32 grid and in the same style as the aircraft and
// marine sets: a light halo, a filled shape with a darker outline.

const halo = (d: string) =>
  `<g fill="#fff" stroke="#fff" stroke-linejoin="round" stroke-linecap="round" opacity="0.92"><path d="${d}" stroke-width="2.5"/></g>`;
const body = (d: string, fill: string, stroke: string) =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="1.1" stroke-linejoin="round"/>`;
const svg = (inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">${inner}</svg>`;

// A mesh radio: a round node with two arcs either side.
const MESH_NODE = "M16 11.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Z";
const MESH_ARCS =
  "M9.3 9.6a9.2 9.2 0 0 0 0 12.8l1.6-1.5a7 7 0 0 1 0-9.8ZM22.7 9.6l-1.6 1.5a7 7 0 0 1 0 9.8l1.6 1.5a9.2 9.2 0 0 0 0-12.8ZM5.7 6.2a14 14 0 0 0 0 19.6l1.6-1.5a11.8 11.8 0 0 1 0-16.6ZM26.3 6.2l-1.6 1.5a11.8 11.8 0 0 1 0 16.6l1.6 1.5a14 14 0 0 0 0-19.6Z";

// An Iridium terminal fix: a diamond with a short antenna.
const IRIDIUM =
  "M16 7.5L24.5 16L16 24.5L7.5 16Z M15 2.5h2v5.2h-2Z";

// An Iridium satellite: a body with two solar panels and a dish.
const IRIDIUM_SAT_BODY = "M13 12.5h6v7h-6Z M15.2 19.5h1.6v3.2a2.6 2.6 0 0 1 2.4 1.8h-6.4a2.6 2.6 0 0 1 2.4-1.8Z";
const IRIDIUM_SAT_PANELS = "M3 13h8.5v6H3Z M20.5 13H29v6h-8.5Z M11.5 15.3H13v1.4h-1.5Z M19 15.3h1.5v1.4H19Z";
// A ring-alert beam footprint: a ring with a dot, where a beam points.
const IRIDIUM_BEAM =
  "M16 6.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 0 1 0-19Zm0 2.6a6.9 6.9 0 1 0 0 13.8 6.9 6.9 0 0 0 0-13.8Z M16 13.6a2.4 2.4 0 1 1 0 4.8 2.4 2.4 0 0 1 0-4.8Z";

// A receiving station: a mast with radio waves either side.
const STATION_MAST = "M16 9.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6Zm-1.4 7h2.8l3.6 13h-2.9L16 23.6l-2.1 5.9H11Z";
const STATION_WAVES =
  "M9.6 6.6a8.6 8.6 0 0 0 0 12.2l1.5-1.4a6.6 6.6 0 0 1 0-9.4ZM22.4 6.6l-1.5 1.4a6.6 6.6 0 0 1 0 9.4l1.5 1.4a8.6 8.6 0 0 0 0-12.2Z";

export const MESH_COLOR = "#12b886";
export const IRIDIUM_COLOR = "#f59f00";
export const STATION_COLOR = "#c95cf5";

export const MESH_ICON_SVG = svg(
  halo(MESH_NODE) + halo(MESH_ARCS) + body(MESH_ARCS, MESH_COLOR, "#087f5b") + body(MESH_NODE, MESH_COLOR, "#087f5b"),
);
export const IRIDIUM_ICON_SVG = svg(halo(IRIDIUM) + body(IRIDIUM, IRIDIUM_COLOR, "#a35f00"));
export const IRIDIUM_SAT_ICON_SVG = svg(
  halo(IRIDIUM_SAT_PANELS) +
    halo(IRIDIUM_SAT_BODY) +
    body(IRIDIUM_SAT_PANELS, "#4c6ef5", "#1c3a9e") +
    body(IRIDIUM_SAT_BODY, IRIDIUM_COLOR, "#a35f00"),
);
export const IRIDIUM_BEAM_ICON_SVG = svg(
  `<g opacity="0.85">${halo(IRIDIUM_BEAM)}${body(IRIDIUM_BEAM, IRIDIUM_COLOR, "#a35f00")}</g>`,
);
export const STATION_ICON_SVG = svg(
  halo(STATION_WAVES) + halo(STATION_MAST) + body(STATION_WAVES, STATION_COLOR, "#6b1f8a") + body(STATION_MAST, STATION_COLOR, "#6b1f8a"),
);

// ── Geometry ─────────────────────────────────────────────────────────────────

const R_EARTH_M = 6371008.8;
export const METERS_PER_NM = 1852;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Great-circle distance in meters. */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b, 0 to 360 degrees. */
export function bearingDegrees(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** The point `meters` from `from` along `bearing`, as [lat, lng]. */
export function destination(from: { lat: number; lng: number }, bearing: number, meters: number): [number, number] {
  const d = meters / R_EARTH_M;
  const b = rad(bearing);
  const lat1 = rad(from.lat);
  const lng1 = rad(from.lng);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lng2 = lng1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [deg(lat2), ((deg(lng2) + 540) % 360) - 180];
}

/** A circle of `meters` around `center`, as a closed [lat, lng] ring. */
export function circle(center: { lat: number; lng: number }, meters: number, steps = 96): [number, number][] {
  return Array.from({ length: steps + 1 }, (_, i) => destination(center, (i * 360) / steps, meters));
}

/** Range rings in nautical miles that suit the farthest thing heard. */
export function ringRadiiNm(maxMeters: number): number[] {
  const maxNm = maxMeters / METERS_PER_NM;
  if (maxNm > 260) return [100, 200, 300];
  if (maxNm > 130) return [50, 100, 150, 200];
  if (maxNm > 40) return [25, 50, 75, 100];
  return [10, 20, 30, 40];
}

/** Bearing sectors of the range outline. */
export const OUTLINE_SECTORS = 36;

/** Farthest distance heard (meters) in each 10-degree sector around the station. */
export type RangeOutline = number[];

export function emptyOutline(): RangeOutline {
  return new Array(OUTLINE_SECTORS).fill(0);
}

/** Widens the outline with positions heard; returns the same array when nothing changed. */
export function extendOutline(
  outline: RangeOutline,
  station: { lat: number; lng: number },
  points: { lat: number; lng: number }[],
): RangeOutline {
  let next: RangeOutline | null = null;
  for (const p of points) {
    const d = distanceMeters(station, p);
    // Further than this is a bad position, not reception.
    if (!(d > 0 && d < 750_000)) continue;
    const s = Math.floor(bearingDegrees(station, p) / (360 / OUTLINE_SECTORS)) % OUTLINE_SECTORS;
    if (d > (next ?? outline)[s]) {
      next ??= [...outline];
      next[s] = d;
    }
  }
  return next ?? outline;
}

/**
 * The outline as a closed [lat, lng] ring through the sectors where
 * something was heard (empty sectors are skipped, not drawn back to the
 * station). Null until three sectors have something.
 */
export function outlinePolygon(outline: RangeOutline, station: { lat: number; lng: number }): [number, number][] | null {
  const step = 360 / OUTLINE_SECTORS;
  const ring = outline.flatMap((d, i) => (d > 0 ? [destination(station, i * step + step / 2, d)] : []));
  return ring.length >= 3 ? [...ring, ring[0]] : null;
}

/**
 * The night side of the earth at `date`, as a [lat, lng] polygon for a
 * Leaflet map (longitudes from -180 to 180).
 */
export function nightPolygon(date = new Date()): [number, number][] {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = rad((357.528 + 0.9856003 * n) % 360);
  const lambda = rad(L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
  const epsilon = rad(23.439 - 0.0000004 * n);
  const decl = Math.asin(Math.sin(epsilon) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(epsilon) * Math.sin(lambda), Math.cos(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  // Longitude where the sun is overhead.
  const sunLng = deg(ra) - gmst * 15;
  const points: [number, number][] = [];
  for (let lng = -180; lng <= 180; lng += 2) {
    const ha = rad(lng - sunLng);
    const lat = deg(Math.atan(-Math.cos(ha) / Math.tan(decl)));
    points.push([lat, lng]);
  }
  // Close over the pole that is in darkness.
  const darkPole = decl > 0 ? -90 : 90;
  return [[darkPole, -180], ...points, [darkPole, 180]];
}
