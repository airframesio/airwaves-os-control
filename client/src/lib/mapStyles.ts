// MapLibre styles for the Map page's basemaps, built the same way as the
// other Airframes maps (Desktop and the web app) so they look alike.
//
// Every source allows use without a key:
// - OpenFreeMap (vector tiles and styles, OpenMapTiles schema, (c) OpenStreetMap
//   contributors): free with no limits, commercial use allowed.
// - EOX Sentinel-2 cloudless 2016 (raster): CC BY 4.0. The later years are
//   CC BY-NC-SA, so only the 2016 layer is used.
// - Terrain Tiles on AWS Open Data (Mapzen terrarium elevation): free, with
//   attribution.
//
// Leaflet draws the map, so every style stays in Web Mercator.
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import type { BasemapId } from "@/lib/mapLayers";

export type ResolvedBasemap = Exclude<BasemapId, "auto">;

const OFM = "https://tiles.openfreemap.org/styles";
const STYLE_URLS: Record<"light" | "streets" | "dark", string> = {
  light: `${OFM}/positron`,
  streets: `${OFM}/liberty`,
  dark: `${OFM}/dark`,
};

const EOX_CREDIT =
  '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless 2016</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016, CC BY 4.0)';
const TERRAIN_CREDIT = '<a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain Tiles</a> (Mapzen, USGS and others)';


const styleCache = new Map<string, Promise<StyleSpecification>>();

function fetchStyle(url: string): Promise<StyleSpecification> {
  let p = styleCache.get(url);
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`map style: HTTP ${r.status}`);
      return r.json() as Promise<StyleSpecification>;
    });
    p.catch(() => styleCache.delete(url));
    styleCache.set(url, p);
  }
  return p;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const sourceLayer = (l: LayerSpecification) => ("source-layer" in l ? l["source-layer"] : undefined);

/** Airports by code from zoom 6 (the base styles show them late or not at all), names from zoom 10. */
function airportLayers(p: { dark: boolean }, font: string[]): LayerSpecification[] {
  return [
    {
      id: "af-airports",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "aerodrome_label",
      minzoom: 6,
      filter: ["any", ["has", "iata"], ["has", "icao"]],
      layout: {
        "text-field": [
          "step",
          ["zoom"],
          ["coalesce", ["get", "iata"], ["get", "icao"]],
          10,
          ["format", ["coalesce", ["get", "iata"], ["get", "icao"]], {}, "\n", {}, ["coalesce", ["get", "name:en"], ["get", "name"]], { "font-scale": 0.82 }],
        ],
        "text-font": font,
        "text-size": 10.5,
        "text-letter-spacing": 0.06,
        "text-padding": 4,
        "text-optional": true,
        "symbol-sort-key": ["case", ["has", "iata"], 0, 1],
      },
      paint: {
        "text-color": p.dark ? "#c7cde0" : "#4a5578",
        "text-halo-color": p.dark ? "rgba(10,15,30,0.85)" : "rgba(255,255,255,0.9)",
        "text-halo-width": 1.2,
      },
    },
  ];
}

/** Stronger runways, so airports read as airports when zoomed in. */
function runwayLayers(p: { dark: boolean }): LayerSpecification[] {
  return [
    {
      id: "af-runways",
      type: "line",
      source: "openmaptiles",
      "source-layer": "aeroway",
      minzoom: 9,
      filter: ["all", ["==", ["geometry-type"], "LineString"], ["==", ["get", "class"], "runway"]],
      paint: {
        "line-color": p.dark ? "#3a4462" : "#c4cad8",
        "line-width": ["interpolate", ["exponential", 2], ["zoom"], 9, 1.5, 12, 8, 16, 60],
      },
    },
  ];
}

/** Uses the base style's own label font, which its glyph server is sure to have. */
function labelFont(s: StyleSpecification): string[] {
  // Place labels use the plain upright font; water labels are often italic.
  const ordered = [...s.layers.filter((l) => sourceLayer(l) === "place"), ...s.layers];
  for (const l of ordered) {
    const f = l.type === "symbol" ? (l.layout?.["text-font"] as unknown) : undefined;
    if (Array.isArray(f) && f.every((x) => typeof x === "string")) return f as string[];
  }
  return ["Noto Sans Regular"];
}

function addAviationDetail(s: StyleSpecification, p: { dark: boolean }): StyleSpecification {
  if (!s.sources.openmaptiles) return s;
  const font = labelFont(s);
  // Drop the base airport labels and runway lines: ours replace them.
  const layers = s.layers.filter((l) => !(sourceLayer(l) === "aerodrome_label") && !(sourceLayer(l) === "aeroway" && l.type === "line"));
  const sym = layers.findIndex((l) => l.type === "symbol");
  const at = sym < 0 ? layers.length : sym;
  return { ...s, layers: [...layers.slice(0, at), ...runwayLayers(p), ...layers.slice(at), ...airportLayers(p, font)] };
}

/** Shaded relief under the labels of a vector style. */
function withHillshade(s: StyleSpecification): StyleSpecification {
  const out = clone(s);
  out.sources["af-dem"] = {
    type: "raster-dem",
    tiles: ["https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png"],
    encoding: "terrarium",
    tileSize: 256,
    maxzoom: 13,
    attribution: TERRAIN_CREDIT,
  };
  const before = out.layers.findIndex((l) => l.type === "line" || l.type === "symbol");
  const hill: LayerSpecification = {
    id: "af-hillshade",
    type: "hillshade",
    source: "af-dem",
    paint: {
      "hillshade-exaggeration": 0.55,
      "hillshade-shadow-color": "#3d4a3a",
      "hillshade-highlight-color": "#ffffff",
      "hillshade-accent-color": "#5a6b52",
    },
  };
  out.layers.splice(before < 0 ? out.layers.length : before, 0, hill);
  return out;
}

/** Sentinel-2 imagery with boundaries and place labels from the Streets style. */
function satellite(streets: StyleSpecification): StyleSpecification {
  const keep = new Set(["place", "boundary", "water_name"]);
  const labels = streets.layers
    .filter((l) => keep.has(sourceLayer(l) ?? "") && (l.type === "symbol" || l.type === "line"))
    .map((l) => {
      const c = clone(l) as LayerSpecification & { paint?: Record<string, unknown> };
      if (c.type === "symbol") c.paint = { ...c.paint, "text-color": "#f4f6ff", "text-halo-color": "rgba(0,0,0,0.75)", "text-halo-width": 1.3 };
      if (c.type === "line") c.paint = { ...c.paint, "line-color": "rgba(255,255,255,0.55)" };
      return c;
    });
  return {
    version: 8,
    name: "Satellite",
    glyphs: streets.glyphs,
    ...(streets["font-faces"] ? { "font-faces": streets["font-faces"] } : {}),
    sprite: streets.sprite,
    sources: {
      openmaptiles: streets.sources.openmaptiles,
      "af-imagery": {
        type: "raster",
        tiles: ["https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg"],
        tileSize: 256,
        maxzoom: 14,
        attribution: EOX_CREDIT,
      },
    },
    layers: [
      { id: "af-background", type: "background", paint: { "background-color": "#0b1a2a" } },
      { id: "af-imagery", type: "raster", source: "af-imagery", paint: { "raster-saturation": -0.15, "raster-contrast": 0.05 } },
      ...labels,
    ],
  };
}

// ── Radar ───────────────────────────────────────────────────────────────────
// A plotting-scope look: black land and sea on a dot-matrix board,
// coastlines, borders and a graticule drawn as glowing green lines, and
// stencil mono labels. The station's range rings are the map's own overlay.

export const SCOPE = {
  bg: "#010703",
  // Phosphor green, as on the plotting-scope reference.
  line: "#58f860",
  dim: "#1f9c43",
  faint: "#0f5a26",
  text: "#6dfa74",
  glow: "rgba(61,255,110,0.28)",
};

/** Share Tech Mono (SIL OFL 1.1, public/fonts), drawn by MapLibre from the font file. */
export const SCOPE_FONT = ["Share Tech Mono"];
const SCOPE_FONT_FILE = "/fonts/share-tech-mono-latin-400.woff2";
const R = SCOPE;

/** Meridians and parallels every `step` degrees, as plain GeoJSON (no network needed). */
export function graticule(step: number): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  const line = (coords: [number, number][], major: boolean, label: string): GeoJSON.Feature => ({
    type: "Feature",
    properties: { major, label },
    geometry: { type: "LineString", coordinates: coords },
  });
  // Points every 2 degrees so the lines bend with the globe.
  const span = (from: number, to: number) => Array.from({ length: Math.round((to - from) / 2) + 1 }, (_, i) => from + i * 2);
  const deg = (v: number, pos: string, neg: string) => (v === 0 ? "0°" : `${Math.abs(v)}°${v > 0 ? pos : neg}`);
  for (let lon = -180; lon < 180; lon += step) features.push(line(span(-84, 84).map((lat) => [lon, lat]), lon % 10 === 0, deg(lon, "E", "W")));
  for (let lat = -80; lat <= 80; lat += step) features.push(line(span(-180, 180).map((lon) => [lon, lat]), lat % 10 === 0, deg(lat, "N", "S")));
  return { type: "FeatureCollection", features };
}

/** A glowing line: a wide blurred copy under a thin sharp one. */
function glowLine(id: string, base: Record<string, unknown>, color: string, width: number, glow = true): Record<string, unknown>[] {
  const sharp = { ...base, id, type: "line", paint: { "line-color": color, "line-width": width, ...(base.paint as object) } };
  if (!glow) return [sharp];
  const soft = { ...base, id: `${id}-glow`, type: "line", paint: { "line-color": color, "line-width": width * 4, "line-blur": width * 3, "line-opacity": 0.35 } };
  return [soft, sharp];
}

function radar(dark: StyleSpecification): StyleSpecification {
  const omt = { source: "openmaptiles" };
  const name = ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name"]];
  const label = (size: unknown, spacing: number) => ({
    "text-field": ["upcase", name],
    "text-font": SCOPE_FONT,
    "text-size": size,
    "text-letter-spacing": spacing,
    "text-max-width": 12,
  });
  const textPaint = (color: string) => ({ "text-color": color, "text-halo-color": R.glow, "text-halo-width": 1.6, "text-halo-blur": 1.4 });
  const layers = [
    // No background: the board and its dots are CSS under the map (mapLayers.ts).
    { id: "af-radar-grid-fine", type: "line", source: "af-graticule-fine", minzoom: 3, paint: { "line-color": R.faint, "line-width": 0.6, "line-dasharray": [1, 4] } },
    { id: "af-radar-grid", type: "line", source: "af-graticule", paint: { "line-color": R.faint, "line-width": 1 } },
    // Land use and buildings as faint outlines once zoomed in, for detail without fills.
    { ...omt, id: "af-radar-urban", type: "line", "source-layer": "landuse", minzoom: 9, filter: ["in", ["get", "class"], ["literal", ["residential", "industrial", "commercial"]]], paint: { "line-color": R.faint, "line-width": 0.6 } },
    { ...omt, id: "af-radar-buildings", type: "line", "source-layer": "building", minzoom: 14, paint: { "line-color": R.faint, "line-width": 0.6 } },
    { ...omt, id: "af-radar-rivers", type: "line", "source-layer": "waterway", minzoom: 6, filter: ["in", ["get", "class"], ["literal", ["river", "canal"]]], paint: { "line-color": R.faint, "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.5, 12, 1.4] } },
    { ...omt, id: "af-radar-roads-minor", type: "line", "source-layer": "transportation", minzoom: 11, filter: ["in", ["get", "class"], ["literal", ["primary", "secondary", "tertiary", "minor"]]], paint: { "line-color": R.faint, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.5, 16, 2] } },
    { ...omt, id: "af-radar-roads", type: "line", "source-layer": "transportation", minzoom: 6, filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk"]]], paint: { "line-color": R.faint, "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.6, 14, 2.4] } },
    ...glowLine("af-radar-coast", { ...omt, "source-layer": "water", filter: ["!=", ["get", "class"], "swimming_pool"] }, R.line, 1.1),
    ...glowLine("af-radar-states", { ...omt, "source-layer": "boundary", minzoom: 3, filter: ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]], paint: { "line-dasharray": [2, 3] } }, R.faint, 0.7, false),
    ...glowLine("af-radar-borders", { ...omt, "source-layer": "boundary", filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1], ["!=", ["get", "disputed"], 1]], paint: { "line-dasharray": [4, 2] } }, R.dim, 0.9, false),
    // Degree labels along the 10° grid, like the edge ticks on a plotting chart.
    {
      id: "af-radar-grid-label",
      type: "symbol",
      source: "af-graticule",
      layout: { "symbol-placement": "line", "symbol-spacing": 520, "text-field": ["get", "label"], "text-font": SCOPE_FONT, "text-size": 10, "text-letter-spacing": 0.1, "text-keep-upright": true, "text-padding": 40 },
      paint: { "text-color": R.dim, "text-opacity": 0.8 },
    },
    {
      ...omt,
      id: "af-radar-seas",
      type: "symbol",
      "source-layer": "water_name",
      filter: ["==", ["geometry-type"], "Point"],
      layout: label(["interpolate", ["linear"], ["zoom"], 1, 11, 6, 15], 0.4),
      paint: textPaint(R.dim),
    },
    {
      ...omt,
      id: "af-radar-cities",
      type: "symbol",
      "source-layer": "place",
      minzoom: 4,
      filter: ["in", ["get", "class"], ["literal", ["city", "town"]]],
      layout: { ...label(["interpolate", ["linear"], ["zoom"], 4, 10, 10, 14], 0.1), "symbol-sort-key": ["get", "rank"] },
      paint: textPaint(R.dim),
    },
    {
      ...omt,
      id: "af-radar-states-label",
      type: "symbol",
      "source-layer": "place",
      minzoom: 4,
      maxzoom: 8,
      filter: ["==", ["get", "class"], "state"],
      layout: label(11, 0.3),
      paint: textPaint(R.faint),
    },
    {
      ...omt,
      id: "af-radar-countries",
      type: "symbol",
      "source-layer": "place",
      maxzoom: 9,
      filter: ["==", ["get", "class"], "country"],
      layout: label(["interpolate", ["linear"], ["zoom"], 1, 12, 5, 17], 0.35),
      paint: textPaint(R.text),
    },
  ] as unknown as LayerSpecification[];
  const fontUrl = typeof location === "undefined" ? SCOPE_FONT_FILE : new URL(SCOPE_FONT_FILE, location.href).href;
  return {
    version: 8,
    name: "Radar",
    glyphs: dark.glyphs,
    // No unicode-range: the file then covers every character, so MapLibre never asks
    // OpenFreeMap for a "Share Tech Mono" glyph range it doesn't have (404), and
    // characters the font lacks (accents beyond Latin-1) fall back to a system font.
    "font-faces": { ...(dark["font-faces"] as object | undefined), [SCOPE_FONT[0]]: fontUrl },
    sources: {
      openmaptiles: dark.sources.openmaptiles,
      "af-graticule": { type: "geojson", data: graticule(10) },
      "af-graticule-fine": { type: "geojson", data: graticule(2) },
    },
    layers,
  } as StyleSpecification;
}

/** Radar runways and airport codes in the scope's greens. */
function radarAviation(s: StyleSpecification): StyleSpecification {
  for (const l of s.layers) {
    if (l.id === "af-runways" && l.type === "line") l.paint = { ...l.paint, "line-color": R.dim };
    if (l.id === "af-airports" && l.type === "symbol") {
      l.paint = { ...l.paint, "text-color": R.text, "text-halo-color": R.glow, "text-halo-width": 1.4, "text-halo-blur": 1.2 };
      l.layout = { ...l.layout, "text-font": SCOPE_FONT };
    }
  }
  return s;
}

/** The style for a basemap, with airports and runways added. Throws when offline. */
export async function loadBasemapStyle(b: ResolvedBasemap): Promise<StyleSpecification> {
  const p = { dark: b === "dark" || b === "satellite" || b === "radar" };
  switch (b) {
    case "light":
    case "streets":
    case "dark":
      return addAviationDetail(await fetchStyle(STYLE_URLS[b]), p);
    case "terrain":
      return addAviationDetail(withHillshade(await fetchStyle(STYLE_URLS.streets)), p);
    case "satellite":
      return addAviationDetail(satellite(await fetchStyle(STYLE_URLS.streets)), p);
    case "radar":
      return radarAviation(addAviationDetail(radar(await fetchStyle(STYLE_URLS.dark)), p));
  }
}

