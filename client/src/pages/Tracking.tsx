import { MapContainer, TileLayer, Marker, Tooltip, useMapEvents, Polyline, Polygon, ZoomControl } from "react-leaflet";
import { nodeInSentence } from "@/lib/formatters";
import { divIcon, type DivIcon } from "leaflet";
import {
  MARINE_ICONS,
  marineIconKey,
  marineIconRotates,
  marineIconScale,
  marineSizeMeters,
  type MarineIconKey,
} from "@/lib/marineIcons";
import {
  AIRCRAFT_ICONS,
  aircraftIconKey,
  aircraftIconScale,
  aircraftIconSvg,
  aircraftSizeMeters,
  balloonIconKey,
  iconZoomFactor,
  mercatorMeters,
  trueIconSize,
  type AircraftIconKey,
} from "@/lib/aircraftIcons";
import {
  BASEMAPS,
  IRIDIUM_ICON_SVG,
  IRIDIUM_SAT_ICON_SVG,
  IRIDIUM_BEAM_ICON_SVG,
  MESH_ICON_SVG,
  METERS_PER_NM,
  SEAMARKS,
  STATION_COLOR,
  STATION_ICON_SVG,
  basemapFor,
  bearingDegrees,
  circle,
  destination,
  distanceMeters,
  emptyOutline,
  extendOutline,
  loadLayerSettings,
  nightPolygon,
  outlinePolygon,
  ringRadiiNm,
  saveLayerSettings,
  type BasemapId,
  type DataLayer,
  type MapLayerSettings,
  type Overlay,
  type RangeOutline,
} from "@/lib/mapLayers";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Navigation, X, MapPin, Radio, Activity, ArrowUpRight, Crosshair, Layers, Info, RotateCcw } from "lucide-react";
import "leaflet/dist/leaflet.css";
import { useTheme } from "next-themes";
import { Fragment, useEffect, useState, useRef, useMemo, useCallback } from "react";
import SondeDetails from "@/components/autorx/SondeDetails";
import { AUTORX_ID, DECODER_NAMES, SONDE_DETAIL_KEYS, predictionOf, timeOf } from "@/components/autorx/autoRxModel";
import { cn } from "@/lib/utils";
import { useNodeStore } from "@/lib/nodeStore";
import { useContainers, useTracking } from "@/hooks/useAirwavesApi";
import { useApiStatus } from "@/hooks/useApiStatus";
import DemoBadge from "@/components/DemoBadge";
import BasemapLayer from "@/components/BasemapLayer";
import NavPointsLayer, { type NavPointsStatus } from "@/components/NavPointsLayer";
import { FIX_MIN_ZOOM, NAV_LEGEND, NAVAID_MIN_ZOOM, navSymbolSvg } from "@/lib/navPoints";
import { demoModeEnabled } from "@/lib/demoMode";
import { demoExtraVehicles } from "@/lib/demoTracking";
import { loadExternalFeeds, parseAircraftJson } from "@/lib/externalFeeds";
import { formatAltitude, useAltitudeUnit } from "@/lib/altitude";

/* eslint-disable @typescript-eslint/no-explicit-any */

const FEED_TIMEOUT_MS = 5_000;

/** Icon size in CSS pixels for a narrow-body airliner at MapLibre zoom 8. */
const BASE_ICON_PX = 26;
/** The largest an icon gets when drawn at its real size up close. */
const MAX_ICON_PX = 640;
/** Fill for the selected aircraft: the app's violet. */
const SELECTED_FILL = "#c95cf5";
/** Sondes not heard for this long have probably landed. */
const LANDED_AFTER_S = 900;
const WEB_MERCATOR_CIRCUMFERENCE = 40075016.686;

const AIDS: MarineIconKey[] = ["aton", "aton-fixed", "aton-virtual", "base-station"];
const DISTRESS: MarineIconKey[] = ["sart", "mob", "epirb"];

// ── What a vehicle is and how it is drawn ────────────────────────────────────

interface IconSpec {
  /** Cache key for the drawn icon. */
  id: string;
  svg: string;
  rotate: boolean;
  /** Relative size (1 = a narrow-body airliner). */
  scale: number;
  /** Real size for true-size drawing up close, in meters (null when unknown). */
  meters: number | null;
  /** The icon keeps its own colors, so the selection is shown with a ring. */
  ringWhenSelected: boolean;
}

const marineKeyOf = (v: any): MarineIconKey => marineIconKey({ mmsi: v.mmsi ?? v.id, type: v.shipType });

/** The layers-panel row a vehicle belongs to. */
function layerOf(v: any): DataLayer {
  if (v.external) return "external";
  switch (v.type) {
    case "aircraft":
      return "aircraft";
    case "ship": {
      const key = marineKeyOf(v);
      if (AIDS.includes(key)) return "aids";
      if (DISTRESS.includes(key)) return "beacons";
      return "vessels";
    }
    case "sonde":
      return "sondes";
    case "beacon":
      return "beacons";
    case "mesh":
      return "mesh";
    case "iridium":
      return "iridium";
    default:
      return "aircraft";
  }
}

function aircraftKeyOf(v: any): AircraftIconKey {
  const key = aircraftIconKey({ type: v.aircraftType, category: v.category, hex: v.icao });
  // ADS-L is flown by light aircraft, gliders and paragliders.
  return key === "unknown" && v.subtype === "ads-l" ? "light" : key;
}

function sondeKeyOf(v: any): AircraftIconKey {
  return balloonIconKey({ verticalRate: v.vrate, landed: (v.seen ?? 0) > LANDED_AFTER_S });
}

function iconSpecOf(v: any, selected: boolean): IconSpec {
  if (v.type === "ship" || v.type === "beacon") {
    const key: MarineIconKey = v.type === "beacon" ? "epirb" : marineKeyOf(v);
    return {
      id: `m:${key}`,
      svg: MARINE_ICONS[key].svg,
      rotate: marineIconRotates(key),
      scale: marineIconScale(key, v.length),
      meters: marineSizeMeters(key, v.length),
      ringWhenSelected: true,
    };
  }
  if (v.type === "sonde") {
    const key = sondeKeyOf(v);
    return { id: `b:${key}`, svg: AIRCRAFT_ICONS[key].svg, rotate: false, scale: AIRCRAFT_ICONS[key].scale, meters: null, ringWhenSelected: true };
  }
  if (v.type === "mesh") {
    return { id: "mesh", svg: MESH_ICON_SVG, rotate: false, scale: 0.8, meters: null, ringWhenSelected: true };
  }
  if (v.type === "iridium") {
    if (v.subtype === "satellite") {
      return { id: "iridium-sat", svg: IRIDIUM_SAT_ICON_SVG, rotate: false, scale: 0.9, meters: null, ringWhenSelected: true };
    }
    if (v.subtype === "beam") {
      return { id: "iridium-beam", svg: IRIDIUM_BEAM_ICON_SVG, rotate: false, scale: 0.6, meters: null, ringWhenSelected: true };
    }
    return { id: "iridium", svg: IRIDIUM_ICON_SVG, rotate: false, scale: 0.75, meters: null, ringWhenSelected: true };
  }
  const key = aircraftKeyOf(v);
  const icon = AIRCRAFT_ICONS[key];
  // Balloons and other fixed-color icons can't be recolored, so they get a ring instead.
  const recolors = !icon.balloon && icon.template.includes("{{fill}}");
  return {
    id: `a:${key}:${selected ? "sel" : ""}`,
    svg: selected && recolors ? aircraftIconSvg(key, SELECTED_FILL) : icon.svg,
    rotate: icon.rotate,
    scale: aircraftIconScale(key, v.aircraftType),
    meters: aircraftSizeMeters(key, v.aircraftType),
    ringWhenSelected: !recolors,
  };
}

/** What the vehicle is, in words, for the details panel and tooltips. */
function kindLabel(v: any): string {
  switch (v.type) {
    case "ship":
      return MARINE_ICONS[marineKeyOf(v)].label;
    case "sonde":
      // auto_rx sends the sonde model (RS41-SGP, M20, ...) as the subtype.
      if (v.source === AUTORX_ID) return v.subtype ? `Radiosonde · ${v.subtype}` : "Radiosonde";
      return v.subtype && v.subtype !== "sonde" ? "Balloon" : "Radiosonde";
    case "beacon":
      return v.subtype === "dsc" ? "DSC distress position" : "COSPAS-SARSAT beacon";
    case "mesh":
      return v.subtype === "meshcore" ? "MeshCore node" : "Meshtastic node";
    case "iridium":
      if (v.subtype === "satellite") return "Iridium satellite";
      if (v.subtype === "beam") return "Iridium ring alert beam";
      return "Iridium terminal fix";
    default:
      return v.subtype === "ads-l" ? "ADS-L aircraft" : AIRCRAFT_ICONS[aircraftKeyOf(v)].label;
  }
}

const HALO_GROUP = /<g fill="#fff" stroke="#fff"[^>]*>.*?<\/g>/g;

// Drawn icons, reused across renders so Leaflet only swaps an icon when its
// look actually changes.
const iconCache = new Map<string, DivIcon>();

/**
 * Leaflet zoom is one more than MapLibre's for the same scale. Icons follow
 * the shared zoom curve (iconZoomFactor) and, from MapLibre zoom 12, never
 * draw smaller than the craft's real size.
 */
function iconPx(spec: IconSpec, zoom: number, lat: number): number {
  let px = BASE_ICON_PX * iconZoomFactor(zoom - 1) * spec.scale;
  if (zoom - 1 >= 12 && spec.meters) {
    const metersPerPixel = WEB_MERCATOR_CIRCUMFERENCE / (256 * 2 ** zoom);
    px = Math.max(px, trueIconSize(mercatorMeters(spec.meters, lat), metersPerPixel, 1));
  }
  return Math.round(Math.min(MAX_ICON_PX, Math.max(8, px)));
}

function vehicleIcon(v: any, zoom: number, selected: boolean): DivIcon {
  const spec = iconSpecOf(v, selected);
  const size = iconPx(spec, zoom, v.lat);
  const heading = spec.rotate ? Math.round((v.heading ?? 0) / 2) * 2 : 0;
  // Zoomed far out, many icons overlap and their halos merge into blobs:
  // draw them without one there, like the other maps.
  const lean = zoom < 6;
  const key = `${spec.id}|${size}|${heading}|${selected ? 1 : 0}|${lean ? 1 : 0}`;
  let icon = iconCache.get(key);
  if (!icon) {
    if (iconCache.size > 4000) iconCache.clear();
    const svg = (lean ? spec.svg.replace(HALO_GROUP, "") : spec.svg).replace('width="32" height="32"', `width="${size}" height="${size}"`);
    const ring =
      selected && spec.ringWhenSelected
        ? `<div style="position:absolute;inset:-6px;border:2px solid ${SELECTED_FILL};border-radius:9999px;box-shadow:0 0 0 1px #fff"></div>`
        : "";
    icon = divIcon({
      html: `<div style="position:relative;width:${size}px;height:${size}px">${ring}<div style="width:${size}px;height:${size}px;transform:rotate(${heading}deg)">${svg}</div></div>`,
      className: "airwaves-map-icon",
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    });
    iconCache.set(key, icon);
  }
  return icon;
}

/** An icon as a small image, for the layers panel and the details header. */
function iconImg(svg: string, px: number) {
  return (
    <span
      aria-hidden
      className="inline-block shrink-0"
      style={{ width: px, height: px }}
      dangerouslySetInnerHTML={{ __html: svg.replace('width="32" height="32"', `width="${px}" height="${px}"`) }}
    />
  );
}

const TRAIL_COLORS: Record<DataLayer, string> = {
  aircraft: "#4c8dff",
  external: "#f59f00",
  vessels: "#12b886",
  aids: "#3b5bdb",
  beacons: "#f03e3e",
  sondes: "#f76707",
  mesh: "#12b886",
  iridium: "#f59f00",
};

const DATA_ROWS: { layer: DataLayer; label: string; svg: string }[] = [
  { layer: "aircraft", label: "Aircraft", svg: AIRCRAFT_ICONS.airliner.svg },
  { layer: "vessels", label: "Vessels", svg: MARINE_ICONS.cargo.svg },
  { layer: "aids", label: "Aids to navigation", svg: MARINE_ICONS.aton.svg },
  { layer: "sondes", label: "Radiosondes", svg: AIRCRAFT_ICONS.balloon.svg },
  { layer: "beacons", label: "Distress beacons", svg: MARINE_ICONS.epirb.svg },
  { layer: "mesh", label: "Mesh nodes", svg: MESH_ICON_SVG },
  { layer: "iridium", label: "Iridium", svg: IRIDIUM_SAT_ICON_SVG },
  { layer: "external", label: "External feeds", svg: aircraftIconSvg("airliner", "#f59f00") },
];

const OVERLAY_ROWS: { overlay: Overlay; label: string; hint: string }[] = [
  { overlay: "trails", label: "Trails", hint: "Recent track of everything on the map" },
  { overlay: "labels", label: "Labels", hint: "Callsign or name beside each icon" },
  { overlay: "station", label: "Station", hint: "Where this receiver is" },
  { overlay: "rings", label: "Range rings", hint: "Distance from the station, in nautical miles" },
  { overlay: "outline", label: "Range outline", hint: "The farthest position heard in each direction" },
  { overlay: "daynight", label: "Day and night", hint: "Shades the side of the earth in darkness" },
  { overlay: "seamarks", label: "Sea marks", hint: "Buoys, lights and harbors from OpenSeaMap" },
  { overlay: "navpoints", label: "Fixes and navaids", hint: "VORs, NDBs and waypoints from FAA NASR and OurAirports. Not for navigation" },
];

// ── Map helpers ──────────────────────────────────────────────────────────────

// Selecting a vehicle centers it once; Track keeps it centered as it moves
// (only the center changes, so the zoom stays), and panning the map stops
// tracking.
function MapUpdater({
  selectedVehicle,
  activeNodeLocation,
  tracking,
  onStopTracking,
}: {
  selectedVehicle: { id: string; lat: number; lng: number } | null;
  activeNodeLocation: { lat: number; lng: number };
  tracking: boolean;
  onStopTracking: () => void;
}) {
  const trackingRef = useRef(tracking);
  trackingRef.current = tracking;
  const stop = useRef(onStopTracking);
  stop.current = onStopTracking;
  const map = useMapEvents({
    // A drag pans; pinch zoom doesn't start one.
    dragstart: () => {
      if (trackingRef.current) stop.current();
    },
    // The arrow keys pan too.
    keydown: (e) => {
      if (trackingRef.current && e.originalEvent.key.startsWith("Arrow")) stop.current();
    },
    // A zoom around the middle keeps the map's center, not the vehicle's
    // offset beside the details panel: put the vehicle back where it was.
    zoomend: () => {
      if (trackingRef.current && vehicleRef.current) centerOn(vehicleRef.current, false);
    },
  });
  const vehicleRef = useRef(selectedVehicle);
  vehicleRef.current = selectedVehicle;
  // Centers the vehicle in the part of the map left of the details panel.
  const centerOn = (v: { lat: number; lng: number }, animate: boolean, duration = 0.25) => {
    // Half the details panel (320px + padding), on screens wide enough for it.
    const sidebarOffset = map.getSize().x >= 640 ? 168 : 0;
    const targetPoint = map.project([v.lat, v.lng], map.getZoom());
    const newCenter = map.unproject(targetPoint.add([sidebarOffset, 0]), map.getZoom());
    map.panTo(newCenter, { animate, duration });
  };
  const prevNodeLoc = useRef(activeNodeLocation);

  // Move to the station when it changes.
  useEffect(() => {
    if (prevNodeLoc.current.lat !== activeNodeLocation.lat || prevNodeLoc.current.lng !== activeNodeLocation.lng) {
      map.setView([activeNodeLocation.lat, activeNodeLocation.lng], 9, {
        animate: true,
        duration: 1.5,
      });
      prevNodeLoc.current = activeNodeLocation;
    }
  }, [activeNodeLocation, map]);

  // While tracking, scroll and pinch zoom around the middle, so the vehicle stays put.
  useEffect(() => {
    map.options.scrollWheelZoom = tracking ? "center" : true;
    map.options.touchZoom = tracking ? "center" : true;
  }, [tracking, map]);

  const centeredId = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedVehicle) {
      centeredId.current = null;
      return;
    }
    const isNew = centeredId.current !== selectedVehicle.id;
    if (!isNew && !tracking) return;
    centeredId.current = selectedVehicle.id;
    centerOn(selectedVehicle, true, isNew ? 0.5 : 0.25);
  }, [selectedVehicle, tracking, map]);

  return null;
}

function MapEvents({ setZoom }: { setZoom: (z: number) => void }) {
  const map = useMapEvents({
    zoomend: () => {
      setZoom(map.getZoom());
    },
  });
  return null;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A text label starting `gap` pixels right of its point (beside an icon of twice that width). */
const labelIcon = (text: string, dark: boolean, gap = 4) =>
  divIcon({
    html: `<span style="font:600 10px/1 var(--font-mono, ui-monospace, monospace);color:${dark ? "#e2e8f0" : "#334155"};text-shadow:0 0 3px ${dark ? "#0f172a" : "#fff"},0 0 3px ${dark ? "#0f172a" : "#fff"};white-space:nowrap">${escapeHtml(text)}</span>`,
    className: "airwaves-map-label",
    iconSize: [60, 12],
    iconAnchor: [-gap, 6],
  });

const PREDICTION_COLOR = "#f76707";
/** Predicted landing spot of a sonde: an orange cross in a ring. */
const landingIcon = divIcon({
  className: "",
  html: `<svg width="22" height="22" viewBox="0 0 22 22"><circle cx="11" cy="11" r="8.5" fill="rgba(247,103,7,0.18)" stroke="${PREDICTION_COLOR}" stroke-width="2"/><path d="M7 7l8 8M15 7l-8 8" stroke="${PREDICTION_COLOR}" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});
/** Predicted burst point on the selected sonde's path. */
const burstIcon = divIcon({
  className: "",
  html: `<svg width="16" height="16" viewBox="0 0 16 16"><path d="M8 1l1.8 4.2L14 5l-3 3.2L12.5 13 8 10.6 3.5 13 5 8.2 2 5l4.2.2z" fill="${PREDICTION_COLOR}" stroke="white" stroke-width="1"/></svg>`,
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

const stationIcon = divIcon({
  html: STATION_ICON_SVG.replace('width="32" height="32"', 'width="30" height="30"'),
  className: "airwaves-map-icon",
  iconSize: [30, 30],
  iconAnchor: [15, 26],
});

const OUTLINE_KEY = "airwaves.map.outline.";

function loadOutline(nodeId: string): RangeOutline {
  try {
    const saved = JSON.parse(localStorage.getItem(OUTLINE_KEY + nodeId) ?? "null");
    const fresh = emptyOutline();
    if (Array.isArray(saved) && saved.length === fresh.length && saved.every((d) => typeof d === "number")) return saved;
    return fresh;
  } catch {
    return emptyOutline();
  }
}

function formatDistance(meters: number): string {
  const nm = meters / METERS_PER_NM;
  return nm < 10 ? `${nm.toFixed(1)} NM` : `${Math.round(nm)} NM`;
}

function formatAge(seconds: number | undefined): string {
  if (seconds == null || seconds < 5) return "Just now";
  if (seconds < 90) return `${Math.round(seconds)} s ago`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min ago`;
  return `${Math.round(seconds / 3600)} h ago`;
}

const DETAIL_LABELS: Record<string, string> = {
  sat: "Satellite",
  beam: "Beam",
  msg_type: "Message type",
  short: "Short name",
  hw: "Hardware",
  hops: "Hops away",
  channel: "Channel",
  msgs: "Messages",
  model: "Model",
  frequency: "Frequency",
  protocol: "Protocol",
};

/** Satellites orbit hundreds of km up: kilometers read better than feet. */
function altitudeText(v: any, unit: ReturnType<typeof useAltitudeUnit>): string {
  if (v.type === "iridium" && v.subtype === "satellite") return `${Math.round((v.alt ?? 0) * 0.0003048).toLocaleString("en-US")} km`;
  return formatAltitude(v.alt ?? 0, unit);
}

/** True for things that don't move, which have no speed or heading worth showing. */
const isStatic = (v: any) => ["mesh", "iridium", "beacon"].includes(v.type) || AIDS.includes(v.type === "ship" ? marineKeyOf(v) : "unknown");

/** Under the Fixes and navaids switch: what is shown at this zoom, and a legend. */
function NavPointsNote({ status, dark }: { status: NavPointsStatus | null; dark: boolean }) {
  const messages: string[] = [];
  if (status?.error) messages.push("Couldn't load fixes and navaids. Check the device's internet connection.");
  else if (status?.hint === "zoom") messages.push(`Zoom in to see navaids (zoom ${NAVAID_MIN_ZOOM} and closer).`);
  else {
    if (status?.truncated) messages.push("Showing the most important points here. Zoom in for all of them.");
    if (status?.hint === "fixes") messages.push(`Showing navaids. Zoom in for waypoints (zoom ${FIX_MIN_ZOOM} and closer).`);
  }
  return (
    <div className="mx-1.5 mt-1 space-y-1.5 rounded-lg bg-muted/40 px-2 py-1.5 text-[11px] text-muted-foreground">
      {messages.map((m) => (
        <p key={m} className="flex gap-1.5">
          <Info className="mt-px h-3 w-3 shrink-0" /> {m}
        </p>
      ))}
      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
        {NAV_LEGEND.map((l) => (
          <span key={l.symbol} className="flex items-center gap-1">
            <img src={`data:image/svg+xml;utf8,${encodeURIComponent(navSymbolSvg(l.symbol, dark))}`} width={14} height={14} alt="" />
            <span className="truncate">{l.label}</span>
          </span>
        ))}
      </div>
      <p className="text-[10px]">FAA NASR and OurAirports. Not for navigation.</p>
    </div>
  );
}

// ── The page ─────────────────────────────────────────────────────────────────

function aisStatus(status: string | undefined, failed: boolean) {
  if (failed) return "Status unavailable";
  if (!status) return null;
  if (status.startsWith("http_")) return `HTTP ${status.slice(5)} from vessel list`;
  switch (status) {
    case "empty": return "No recent reports";
    case "no_position": return "Reports without positions";
    case "stale": return "Reports older than 10 minutes";
    case "invalid_json":
    case "invalid_schema": return "Unexpected vessel data format";
    case "decoder_error": return "Decoder reported an error";
    case "unreachable": return "Cannot reach the decoder";
    case "positions": return "Vessel positions available";
    default: return "Status unavailable";
  }
}

export default function Tracking() {
  const { theme, systemTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  const { activeNode, data } = useNodeStore();
  const apiAvailable = useApiStatus();
  const { data: trackingData, isError: trackingError, isPaused: trackingPaused } = useTracking();
  const containers = useContainers();
  const ais = trackingData?.sources?.find((s) => s.name === "ais-catcher");
  const hasAis = containers.data?.some((c) => c.name.replace(/^\/?airwaves-/, "") === "ais-catcher");
  const aisLabel = aisStatus(ais?.status, trackingError || trackingPaused);

  const [vehicles, setVehicles] = useState<any[]>([]);
  const [externalVehicles, setExternalVehicles] = useState<any[]>([]);
  const [zoom, setZoom] = useState(9);
  // Selection is stored by id and the vehicle is looked up on each render, so
  // position updates never need to call a setter from inside another updater.
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  // Track: keep the selected vehicle centered as it moves; a pan, another selection or closing it stops it.
  const [tracking, setTracking] = useState(false);
  useEffect(() => setTracking(false), [selectedVehicleId]);
  const altitudeUnit = useAltitudeUnit();
  const [hoveredVehicleId, setHoveredVehicleId] = useState<string | null>(null);
  const [showFlightPath, setShowFlightPath] = useState(false);
  const [vehicleHistory, setVehicleHistory] = useState<Record<string, [number, number][]>>({});
  const [layers, setLayers] = useState<MapLayerSettings>(loadLayerSettings);
  const [panelOpen, setPanelOpen] = useState(() => typeof window === "undefined" || window.innerWidth >= 768);
  const [outline, setOutline] = useState<RangeOutline>(() => loadOutline(activeNode.id));
  const [now, setNow] = useState(() => new Date());

  useEffect(() => saveLayerSettings(layers), [layers]);
  const setData = (layer: DataLayer, on: boolean) => setLayers((l) => ({ ...l, data: { ...l.data, [layer]: on } }));
  const setOverlay = (overlay: Overlay, on: boolean) => setLayers((l) => ({ ...l, overlays: { ...l.overlays, [overlay]: on } }));
  const setBasemap = (basemap: BasemapId) => setLayers((l) => ({ ...l, basemap }));
  const [navStatus, setNavStatus] = useState<NavPointsStatus | null>(null);

  // The day and night shading moves slowly: once a minute is plenty.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  // Demo vehicles are seeded once per node, so the client simulation can move
  // them without snapping back.
  const mockSeededRef = useRef(false);

  useEffect(() => {
    setSelectedVehicleId(null);
    setExternalVehicles([]);
    setVehicleHistory({});
    setOutline(loadOutline(activeNode.id));
    mockSeededRef.current = false;
  }, [activeNode.id]);

  // Sondes: the vertical rate from the altitude change between updates, so
  // the icon shows a rising balloon or a falling parachute.
  const climbRef = useRef(new Map<string, { alt: number; t: number; vrate?: number }>());

  // With the manager reachable, its tracking data is authoritative, even when
  // it is empty (a quiet sky must not turn into the demo fleet). Demo
  // vehicles are only used in demo mode without a manager.
  const isLive = apiAvailable;
  const showingDemo = demoModeEnabled && !isLive;
  useEffect(() => {
    if (isLive) {
      mockSeededRef.current = false;
      if (!trackingData) return;
      const t = Date.now();
      const climbs = climbRef.current;
      setVehicles(
        (trackingData.vehicles ?? []).map((v) => {
          let vrate: number | undefined;
          if (v.vehicle_type === "sonde") {
            const prev = climbs.get(v.id);
            vrate = prev?.vrate;
            if (prev && t - prev.t > 2000 && prev.alt !== v.altitude) {
              vrate = ((v.altitude - prev.alt) * 0.3048) / ((t - prev.t) / 1000);
            }
            if (!prev || prev.alt !== v.altitude) climbs.set(v.id, { alt: v.altitude, t, vrate });
            // Decoders that send the sonde's own climb rate (auto_rx) win.
            const sent = v.details?.vel_v;
            if (typeof sent === "number" && Number.isFinite(sent)) vrate = sent;
          }
          return {
            id: v.id,
            callsign: v.callsign,
            icao: v.vehicle_type === "aircraft" ? v.id.toUpperCase() : undefined,
            type: v.vehicle_type,
            lat: v.lat,
            lng: v.lng,
            alt: v.altitude,
            speed: v.speed,
            heading: v.heading,
            source: v.source,
            mmsi: v.mmsi,
            shipType: v.ship_type,
            length: v.length,
            category: v.category,
            aircraftType: v.aircraft_type,
            subtype: v.subtype,
            registration: v.registration,
            squawk: v.squawk,
            rssi: v.rssi,
            seen: v.seen,
            trail: v.trail,
            details: v.details,
            vrate,
          };
        }),
      );
    } else if (!mockSeededRef.current) {
      setVehicles(showingDemo ? [...(data.vehicles || []), ...demoExtraVehicles(activeNode.location)] : []);
      mockSeededRef.current = true;
    }
  }, [isLive, showingDemo, trackingData, data.vehicles, activeNode.location]);

  const allVehicles = useMemo(() => [...vehicles, ...externalVehicles], [vehicles, externalVehicles]);
  const visibleVehicles = useMemo(() => allVehicles.filter((v) => layers.data[layerOf(v)]), [allVehicles, layers.data]);
  const counts = useMemo(() => {
    const c = Object.fromEntries(DATA_ROWS.map((r) => [r.layer, 0])) as Record<DataLayer, number>;
    for (const v of allVehicles) c[layerOf(v)]++;
    return c;
  }, [allVehicles]);

  const selectedVehicle = useMemo(
    () => (selectedVehicleId ? allVehicles.find((v) => v.id === selectedVehicleId) ?? null : null),
    [selectedVehicleId, allVehicles],
  );

  // Drop the selection when the vehicle disappears, or its layer is turned off.
  useEffect(() => {
    if (selectedVehicleId && (!selectedVehicle || !layers.data[layerOf(selectedVehicle)])) setSelectedVehicleId(null);
  }, [selectedVehicleId, selectedVehicle, layers.data]);

  useEffect(() => {
    if (!selectedVehicle) setShowFlightPath(false);
  }, [selectedVehicle]);

  useEffect(() => {
    setMounted(true);
  }, []);

  // The station: the manager's configured location, else the node's.
  const station = useMemo(() => {
    const s = isLive ? trackingData?.station : undefined;
    if (s && (s.lat !== 0 || s.lng !== 0)) return s;
    const n = activeNode.location;
    return n && (n.lat !== 0 || n.lng !== 0) ? { lat: n.lat, lng: n.lng } : null;
  }, [isLive, trackingData?.station, activeNode.location]);

  // The range outline grows from what this browser has seen and is kept per
  // node, so it fills in over days. Aircraft and sondes only: vessels and
  // mesh nodes are near the ground and say little about range.
  const outlineRef = useRef(outline);
  outlineRef.current = outline;
  useEffect(() => {
    if (!station) return;
    const points = allVehicles.filter((v) => v.type === "aircraft" || v.type === "sonde");
    setOutline((o) => extendOutline(o, station, points));
  }, [allVehicles, station]);
  useEffect(() => {
    const id = activeNode.id;
    const save = () => {
      try {
        localStorage.setItem(OUTLINE_KEY + id, JSON.stringify(outlineRef.current.map((d) => Math.round(d))));
      } catch {
        // Not saved: the outline starts again next visit.
      }
    };
    const t = setInterval(save, 15_000);
    return () => {
      clearInterval(t);
      save();
    };
  }, [activeNode.id]);
  const resetOutline = () => {
    setOutline(emptyOutline());
    try {
      localStorage.removeItem(OUTLINE_KEY + activeNode.id);
    } catch {
      // ignore
    }
  };

  const vehiclesRef = useRef<any[]>(allVehicles);
  useEffect(() => {
    vehiclesRef.current = allVehicles;
  }, [allVehicles]);

  // External aircraft.json feeds configured under My Apps. Each feed is
  // fetched directly by the browser on its own interval, with a timeout; a
  // feed that is still loading is not requested again, and everything in
  // flight is aborted when the page unmounts.
  useEffect(() => {
    const feeds = loadExternalFeeds().filter((f) => f.enabled);
    if (feeds.length === 0) return;

    let alive = true;
    const byFeed = new Map<string, any[]>();
    const controllers = new Map<string, AbortController>();
    const timers: ReturnType<typeof setInterval>[] = [];

    const publish = () => {
      if (alive) setExternalVehicles(Array.from(byFeed.values()).flat().map((v) => ({ ...v, external: true })));
    };

    const poll = async (feed: (typeof feeds)[number]) => {
      if (controllers.has(feed.id)) return;
      const controller = new AbortController();
      controllers.set(feed.id, controller);
      const timeout = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
      try {
        const response = await fetch(feed.url, { signal: controller.signal });
        if (!response.ok) throw new Error(response.statusText);
        byFeed.set(feed.id, parseAircraftJson(feed.id, await response.json()));
      } catch (e) {
        if (!alive) return;
        console.warn(`External feed ${feed.url} failed`, e);
        byFeed.delete(feed.id);
      } finally {
        clearTimeout(timeout);
        controllers.delete(feed.id);
      }
      publish();
    };

    for (const feed of feeds) {
      poll(feed);
      timers.push(setInterval(() => poll(feed), feed.interval * 1000));
    }

    return () => {
      alive = false;
      timers.forEach(clearInterval);
      controllers.forEach((c) => c.abort());
    };
  }, [activeNode.id]);

  // Demo only: move demo vehicles between frames. Real positions come from
  // the manager and are never moved by the client.
  useEffect(() => {
    if (!showingDemo) return;
    const interval = setInterval(() => {
      setVehicles((prev) => {
        if (prev.length === 0) return prev;
        return prev.map((v) => {
          if (!v.speed) return v;
          const moveDist = v.speed * 0.000003;
          const r = (90 - v.heading) * (Math.PI / 180);
          let heading = v.heading + (Math.random() * 2 - 1);
          if (heading < 0) heading += 360;
          if (heading >= 360) heading -= 360;
          return {
            ...v,
            lat: v.lat + Math.sin(r) * moveDist,
            lng: v.lng + Math.cos(r) * moveDist,
            heading,
            ...(v.type === "sonde" && v.vrate ? { alt: Math.max(0, v.alt + v.vrate * 3.28084 * 0.1) } : {}),
          };
        });
      });
    }, 100);
    return () => clearInterval(interval);
  }, [showingDemo]);

  useEffect(() => {
    // Trail recorder: samples every vehicle's position into in-browser
    // history, so trails are there as soon as they're turned on. Decoders
    // that keep their own trails (xng) send them too; the longer one is drawn.
    const MAX_TRAIL_POINTS = 200;
    const MIN_MOVE = 0.0001; // ~10 m; ignore jitter
    const recordInterval = setInterval(() => {
      const current = vehiclesRef.current;
      setVehicleHistory((prev) => {
        const next = { ...prev };
        const currentIds = new Set<string>();
        let changed = false;
        for (const v of current) {
          if (typeof v?.lat !== "number" || typeof v?.lng !== "number" || isStatic(v)) continue;
          currentIds.add(v.id);
          const existing = next[v.id] || [];
          const last = existing[existing.length - 1];
          if (!last || Math.abs(last[0] - v.lat) > MIN_MOVE || Math.abs(last[1] - v.lng) > MIN_MOVE) {
            next[v.id] = [...existing, [v.lat, v.lng] as [number, number]].slice(-MAX_TRAIL_POINTS);
            changed = true;
          }
        }
        for (const id of Object.keys(next)) {
          if (!currentIds.has(id)) {
            delete next[id];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(recordInterval);
  }, []);

  const trailOf = useCallback(
    (v: any): [number, number][] => {
      const history = vehicleHistory[v.id] || [];
      const own: [number, number][] = Array.isArray(v.trail) ? v.trail : [];
      const base = own.length > history.length ? own : history;
      return typeof v.lat === "number" && typeof v.lng === "number" ? [...base, [v.lat, v.lng]] : base;
    },
    [vehicleHistory],
  );

  const currentTheme = theme === "system" ? systemTheme : theme;
  const isDark = currentTheme === "dark";
  const basemap = basemapFor(layers.basemap, isDark);

  const rings = useMemo(() => {
    if (!station) return [];
    const farthest = Math.max(...outline, 0) || 100 * METERS_PER_NM;
    return ringRadiiNm(farthest).map((nm) => ({ nm, path: circle(station, nm * METERS_PER_NM), label: destination(station, 0, nm * METERS_PER_NM) }));
  }, [station, outline]);
  const outlinePath = useMemo(() => (station ? outlinePolygon(outline, station) : null), [station, outline]);
  const night = useMemo(() => nightPolygon(now), [now]);

  if (!mounted) return null;

  const overlayStroke = basemap.dark ? "#e2e8f0" : "#475569";
  const selectedLayer = selectedVehicle ? layerOf(selectedVehicle) : null;
  const selectedDistance = selectedVehicle && station ? distanceMeters(station, selectedVehicle) : null;

  return (
    <div className="h-full flex flex-col relative">
      <style>{`
        .leaflet-tooltip {
          background: transparent !important;
          border: none !important;
          box-shadow: none !important;
          padding: 0 !important;
        }
        .leaflet-tooltip-top:before,
        .leaflet-tooltip-bottom:before,
        .leaflet-tooltip-left:before,
        .leaflet-tooltip-right:before {
          display: none !important;
        }
        .airwaves-map-icon, .airwaves-map-label { background: transparent; border: none; }
        .airwaves-map-label { pointer-events: none; }
        .airwaves-nav-icon { background: transparent; border: none; }
        .airwaves-nav-popup .leaflet-popup-content-wrapper {
          background: hsl(var(--popover));
          color: hsl(var(--popover-foreground));
          border: 1px solid hsl(var(--border) / 0.6);
          border-radius: 0.6rem;
          box-shadow: 0 10px 30px rgb(0 0 0 / 0.25);
        }
        .airwaves-nav-popup .leaflet-popup-content { margin: 10px 12px; }
        .airwaves-nav-popup .leaflet-popup-tip { background: hsl(var(--popover)); }
      `}</style>

      {/* Layers panel */}
      <div className="absolute top-4 left-4 z-10 flex max-h-[calc(100%-2rem)] w-[17rem] max-w-[calc(100%-2rem)] flex-col">
        <div className="bg-card/90 backdrop-blur border border-border/50 rounded-xl shadow-lg flex min-h-0 flex-col">
          <button
            type="button"
            className="flex items-center gap-2 px-4 py-3 text-left"
            aria-expanded={panelOpen}
            onClick={() => setPanelOpen((o) => !o)}
          >
            <div className="min-w-0 flex-1">
              <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
                Map
                <DemoBadge show={showingDemo} />
              </h1>
              <p className="truncate text-xs text-muted-foreground">
                {visibleVehicles.length} on the map · {nodeInSentence(activeNode.name)}
              </p>
            </div>
            <Layers className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-colors", panelOpen && "text-primary")} />
          </button>

          {panelOpen && (
            <div className="min-h-0 overflow-y-auto border-t border-border/50 px-3 pb-3">
              {isLive && hasAis && aisLabel && (
                <p className="px-1 pt-3 text-xs text-muted-foreground">AIS-catcher · {aisLabel}</p>
              )}
              <h2 className="px-1 pb-1 pt-3 text-[11px] font-medium text-muted-foreground">Showing</h2>
              <div className="space-y-0.5">
                {DATA_ROWS.filter((r) => r.layer !== "external" || counts.external > 0).map((r) => (
                  <label
                    key={r.layer}
                    className={cn(
                      "flex cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1 text-xs hover:bg-muted/50",
                      counts[r.layer] === 0 && "text-muted-foreground",
                    )}
                  >
                    {iconImg(r.svg, 18)}
                    <span className="flex-1">{r.label}</span>
                    <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{counts[r.layer]}</span>
                    <Switch
                      checked={layers.data[r.layer]}
                      onCheckedChange={(on) => setData(r.layer, on)}
                      className="scale-75 origin-right"
                      aria-label={`Show ${r.label.toLowerCase()}`}
                    />
                  </label>
                ))}
              </div>

              <h2 className="px-1 pb-1 pt-3 text-[11px] font-medium text-muted-foreground">Overlays</h2>
              <div className="space-y-0.5">
                {OVERLAY_ROWS.map((r) => (
                  <label
                    key={r.overlay}
                    title={r.hint}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1 text-xs hover:bg-muted/50"
                  >
                    <span className="flex-1">{r.label}</span>
                    {r.overlay === "outline" && layers.overlays.outline && outlinePath && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-5 w-5 text-muted-foreground"
                        title="Start the range outline again"
                        onClick={(e) => {
                          e.preventDefault();
                          resetOutline();
                        }}
                      >
                        <RotateCcw className="h-3 w-3" />
                      </Button>
                    )}
                    <Switch
                      checked={layers.overlays[r.overlay]}
                      onCheckedChange={(on) => setOverlay(r.overlay, on)}
                      disabled={(r.overlay === "rings" || r.overlay === "outline" || r.overlay === "station") && !station}
                      className="scale-75 origin-right"
                      aria-label={r.label}
                    />
                  </label>
                ))}
              </div>
              {layers.overlays.navpoints && <NavPointsNote status={navStatus} dark={isDark} />}
              {!station && (
                <p className="mt-1 flex gap-1.5 px-1.5 text-[11px] text-muted-foreground">
                  <Info className="mt-px h-3 w-3 shrink-0" /> Set the station location in Settings for the station, range rings and range outline.
                </p>
              )}

              <h2 className="px-1 pb-1.5 pt-3 text-[11px] font-medium text-muted-foreground">Basemap</h2>
              <div className="grid grid-cols-4 gap-1">
                {([{ id: "auto", label: "Auto", hint: "Dark or light, following the theme" }, ...BASEMAPS] as { id: BasemapId; label: string; hint: string }[]).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBasemap(b.id)}
                    aria-pressed={layers.basemap === b.id}
                    title={b.hint}
                    className={cn(
                      "rounded-md border px-1.5 py-1 text-[11px] transition-colors",
                      layers.basemap === b.id
                        ? "border-primary/60 bg-primary/15 text-foreground"
                        : "border-border/60 text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-hidden relative z-0">
        <MapContainer
          center={station ? [station.lat, station.lng] : [activeNode.location.lat, activeNode.location.lng]}
          zoom={9}
          minZoom={3}
          zoomControl={false}
          style={{ height: "100%", width: "100%", background: basemap.background }}
        >
          <MapEvents setZoom={setZoom} />
          <MapUpdater
            selectedVehicle={selectedVehicle}
            activeNodeLocation={station ?? activeNode.location}
            tracking={tracking}
            onStopTracking={() => setTracking(false)}
          />
          <BasemapLayer basemap={basemap} />
          {layers.overlays.seamarks && <TileLayer url={SEAMARKS.url} attribution={SEAMARKS.attribution} maxZoom={20} maxNativeZoom={18} />}

          {layers.overlays.navpoints && <NavPointsLayer dark={basemap.dark} onStatus={setNavStatus} />}

          {layers.overlays.daynight && (
            <Polygon positions={night} interactive={false} pathOptions={{ stroke: false, fillColor: "#020617", fillOpacity: basemap.dark ? 0.35 : 0.18 }} />
          )}

          {station && layers.overlays.outline && outlinePath && (
            <Polygon
              positions={outlinePath}
              interactive={false}
              pathOptions={{ color: STATION_COLOR, weight: 1.5, opacity: 0.8, fillColor: STATION_COLOR, fillOpacity: 0.08 }}
            />
          )}

          {station && layers.overlays.rings &&
            rings.map((r) => (
              <Polyline key={`ring-${r.nm}`} positions={r.path} interactive={false} pathOptions={{ color: overlayStroke, weight: 1, opacity: 0.45, dashArray: "2 6" }} />
            ))}
          {station && layers.overlays.rings &&
            zoom >= 6 &&
            rings.map((r) => <Marker key={`ring-label-${r.nm}`} position={r.label} icon={labelIcon(`${r.nm} NM`, basemap.dark)} interactive={false} />)}

          {/* Trails: every one with Trails on, else the selected one when its path is shown. */}
          {visibleVehicles.map((v) => {
            const isSelected = selectedVehicle?.id === v.id;
            if (!layers.overlays.trails && (!isSelected || !showFlightPath)) return null;
            const path = trailOf(v);
            if (path.length < 2) return null;
            return (
              <Polyline
                key={`trail-${v.id}`}
                positions={path}
                interactive={false}
                pathOptions={{
                  color: isSelected ? SELECTED_FILL : TRAIL_COLORS[layerOf(v)],
                  weight: isSelected ? 3 : 2,
                  opacity: isSelected ? 0.9 : 0.6,
                  dashArray: isSelected ? undefined : "4 8",
                }}
              />
            );
          })}

          {/* Sonde predictions: landing spots for every sonde, the predicted
              path for the selected one (all of them with Trails on). */}
          {layers.data.sondes &&
            visibleVehicles.map((v) => {
              if (v.type !== "sonde") return null;
              const pred = predictionOf(v.details);
              if (!pred) return null;
              const isSelected = selectedVehicle?.id === v.id;
              const showPath = layers.overlays.trails || (isSelected && showFlightPath);
              const path: [number, number][] = [[v.lat, v.lng], ...pred.path.map((p) => [p[0], p[1]] as [number, number])];
              const burst = pred.burst_lat != null && pred.burst_lon != null ? ([pred.burst_lat, pred.burst_lon] as [number, number]) : null;
              return (
                <Fragment key={`pred-${v.id}`}>
                  {showPath && path.length > 1 && (
                    <Polyline
                      positions={path}
                      interactive={false}
                      pathOptions={{ color: PREDICTION_COLOR, weight: isSelected ? 2.5 : 1.5, opacity: isSelected ? 0.95 : 0.6, dashArray: "6 6" }}
                    />
                  )}
                  {showPath && burst && (
                    <Marker position={burst} icon={burstIcon} interactive={false} />
                  )}
                  <Marker
                    position={[pred.landing_lat, pred.landing_lon]}
                    icon={landingIcon}
                    zIndexOffset={-500}
                    eventHandlers={{ click: () => setSelectedVehicleId(v.id) }}
                  >
                    <Tooltip direction="top" offset={[0, -10]} opacity={1}>
                      <div className="rounded-md border border-border/50 bg-popover/90 px-2 py-1 text-[11px] text-popover-foreground shadow-lg">
                        {String(v.callsign ?? v.id).trim()} lands here{pred.landing_time ? ` ${timeOf(pred.landing_time)}` : ""}
                      </div>
                    </Tooltip>
                  </Marker>
                </Fragment>
              );
            })}

          {station && layers.overlays.station && (
            <Marker position={[station.lat, station.lng]} icon={stationIcon} zIndexOffset={-1000}>
              <Tooltip direction="top" offset={[0, -24]} opacity={1}>
                <div className="rounded-md border border-border/50 bg-popover/90 px-2 py-1 text-[11px] text-popover-foreground shadow-lg">
                  {activeNode.name === "This device" ? "This station" : activeNode.name}
                </div>
              </Tooltip>
            </Marker>
          )}

          {layers.overlays.labels &&
            zoom >= 7 &&
            visibleVehicles.map((v) => (
              <Marker key={`label-${v.id}`} position={[v.lat, v.lng]} icon={labelIcon(String(v.callsign ?? v.id).trim(), basemap.dark, Math.round(iconPx(iconSpecOf(v, false), zoom, v.lat) / 2) + 2)} interactive={false} />
            ))}

          {visibleVehicles.map((v) => {
            const isSelected = selectedVehicle?.id === v.id;
            const showTooltip = isSelected || hoveredVehicleId === v.id;
            const layer = layerOf(v);
            return (
              <Marker
                key={v.id}
                position={[v.lat, v.lng]}
                icon={vehicleIcon(v, zoom, isSelected)}
                zIndexOffset={isSelected ? 1000 : 0}
                eventHandlers={{
                  click: () => setSelectedVehicleId(v.id),
                  mouseover: () => setHoveredVehicleId(v.id),
                  mouseout: () => setHoveredVehicleId(null),
                }}
              >
                {showTooltip && (
                  <Tooltip permanent direction="top" offset={[0, -10]} className="bg-transparent border-none shadow-none p-0" opacity={1} interactive={false}>
                    <div className="bg-popover/90 backdrop-blur-md text-popover-foreground border border-border/50 shadow-xl rounded-lg overflow-hidden min-w-[160px] flex flex-col gap-0.5 p-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-xs px-1.5 py-0.5 rounded text-white shadow-sm" style={{ background: TRAIL_COLORS[layer] }}>
                          {v.callsign}
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground ml-auto">{v.icao ?? v.mmsi ?? ""}</span>
                      </div>
                      <div className="text-[10px] text-muted-foreground">{kindLabel(v)}</div>
                      {(!isStatic(v) || v.alt > 0) && (
                        <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground border-t border-border/40 pt-1 mt-0.5">
                          {!isStatic(v) && (
                            <span className="flex items-center gap-0.5">
                              <ArrowUpRight className="w-3 h-3" />
                              <span className="text-foreground font-medium">{Math.round(v.speed ?? 0)}</span>
                              kn
                            </span>
                          )}
                          {v.alt > 0 && (
                            <span className="flex items-center gap-0.5 ml-2">
                              <Activity className="w-3 h-3" />
                              <span className="text-foreground font-medium">{altitudeText(v, altitudeUnit)}</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </Tooltip>
                )}
              </Marker>
            );
          })}
          <ZoomControl position="bottomleft" />
        </MapContainer>
      </div>

      {/* Details panel */}
      <div
        className={cn(
          "absolute top-4 bottom-4 right-4 w-80 max-w-[calc(100%-2rem)] bg-card/95 backdrop-blur-md border border-border/50 rounded-xl shadow-2xl z-20 transition-transform duration-300 ease-in-out flex flex-col",
          selectedVehicle ? "translate-x-0" : "translate-x-[120%]",
        )}
      >
        {selectedVehicle && (
          <>
            <div className="p-4 border-b border-border/50 flex items-start justify-between bg-muted/20">
              <div className="flex min-w-0 items-center gap-3">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-sm border border-border/50 bg-background/60">
                  {iconImg(iconSpecOf(selectedVehicle, false).svg, 30)}
                </div>
                <div className="min-w-0">
                  <h2 className="truncate font-bold text-lg leading-tight">{selectedVehicle.callsign}</h2>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                    <Badge variant="outline" className="text-[10px] py-0 h-5 px-1.5 bg-background/50">
                      {kindLabel(selectedVehicle)}
                    </Badge>
                    {selectedVehicle.icao && <span className="text-xs text-muted-foreground font-mono">{selectedVehicle.icao}</span>}
                    {selectedVehicle.mmsi && <span className="text-xs text-muted-foreground font-mono">MMSI {selectedVehicle.mmsi}</span>}
                  </div>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 -mr-2 -mt-2 text-muted-foreground hover:text-foreground"
                onClick={() => setSelectedVehicleId(null)}
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            <ScrollArea className="flex-1">
              <div className="p-4 space-y-6">
                <div className="grid grid-cols-2 gap-3">
                  {!isStatic(selectedVehicle) && (
                    <>
                      <Card className="bg-background/50 border-border/50 shadow-sm">
                        <CardContent className="p-3 text-center">
                          <div className="text-xs text-muted-foreground mb-1">Speed</div>
                          <div className="text-xl font-bold font-mono">
                            {Math.round(selectedVehicle.speed ?? 0)}
                            <span className="text-xs text-muted-foreground ml-1 font-sans font-normal">kn</span>
                          </div>
                        </CardContent>
                      </Card>
                      <Card className="bg-background/50 border-border/50 shadow-sm">
                        <CardContent className="p-3 text-center">
                          <div className="text-xs text-muted-foreground mb-1">{selectedVehicle.type === "ship" ? "Course" : "Track"}</div>
                          <div className="text-xl font-bold font-mono">
                            {Math.round(selectedVehicle.heading ?? 0)}°
                            <Navigation
                              className="w-3 h-3 inline-block ml-1 text-muted-foreground"
                              style={{ transform: `rotate(${(selectedVehicle.heading ?? 0) - 45}deg)` }}
                            />
                          </div>
                        </CardContent>
                      </Card>
                    </>
                  )}
                  {(selectedVehicle.alt > 0 || selectedVehicle.type === "sonde") && (
                    <Card className="bg-background/50 border-border/50 shadow-sm col-span-2">
                      <CardContent className="p-3 flex items-center justify-between">
                        <div className="text-xs text-muted-foreground">Altitude</div>
                        <div className="text-right">
                          <div className="text-xl font-bold font-mono">
                            {(() => {
                              // "36,000 ft" shows its unit small, like the other cards; "FL360" has none.
                              const [value, unit] = altitudeText(selectedVehicle, altitudeUnit).split(" ");
                              return (
                                <>
                                  {value}
                                  {unit && <span className="text-xs text-muted-foreground ml-1 font-sans font-normal">{unit}</span>}
                                </>
                              );
                            })()}
                          </div>
                          {selectedVehicle.type === "sonde" && selectedVehicle.vrate != null && (
                            <div className="text-[11px] font-mono text-muted-foreground">
                              {selectedVehicle.vrate > 0.5 ? "Rising" : selectedVehicle.vrate < -0.5 ? "Falling" : "Level"} {Math.abs(selectedVehicle.vrate).toFixed(1)} m/s
                            </div>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  )}
                </div>

                {(() => {
                  const v = selectedVehicle;
                  const rows: [string, string][] = [];
                  if (v.type === "aircraft") {
                    if (v.aircraftType) rows.push(["Type", v.aircraftType]);
                    if (v.registration) rows.push(["Registration", v.registration]);
                    if (v.squawk) rows.push(["Squawk", v.squawk]);
                    if (v.category) rows.push(["Emitter category", v.category]);
                  }
                  if (v.type === "ship") {
                    if (v.length) rows.push(["Length", `${Math.round(v.length)} m`]);
                    if (v.shipType) rows.push(["AIS ship type", String(v.shipType)]);
                  }
                  if (v.type === "mesh" && v.subtype) rows.push(["Protocol", v.subtype === "meshcore" ? "MeshCore" : "Meshtastic"]);
                  const autoRxSonde = v.type === "sonde" && v.source === AUTORX_ID;
                  for (const [k, val] of Object.entries(v.details ?? {})) {
                    if (autoRxSonde && SONDE_DETAIL_KEYS.has(k)) continue;
                    if (val != null && val !== "" && typeof val !== "object") rows.push([DETAIL_LABELS[k] ?? k, String(val)]);
                  }
                  if (autoRxSonde) {
                    return (
                      <SondeDetails details={v.details ?? {}} station={station} />
                    );
                  }
                  if (rows.length === 0) return null;
                  return (
                    <div className="space-y-3">
                      <h3 className="text-sm font-semibold flex items-center gap-2">
                        <Info className="w-4 h-4 text-primary" /> Details
                      </h3>
                      <div className="bg-muted/30 rounded-lg p-3 space-y-2 border border-border/50">
                        {rows.map(([k, val]) => (
                          <div key={k} className="flex justify-between gap-3 text-sm">
                            <span className="text-muted-foreground">{k}</span>
                            <span className="truncate font-mono">{val}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-3">
                  <h3 className="text-sm font-semibold flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-primary" /> Location
                  </h3>
                  <div className="bg-muted/30 rounded-lg p-3 space-y-2 border border-border/50">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Latitude</span>
                      <span className="font-mono">{selectedVehicle.lat.toFixed(5)}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Longitude</span>
                      <span className="font-mono">{selectedVehicle.lng.toFixed(5)}</span>
                    </div>
                    {selectedDistance != null && station && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">From the station</span>
                        <span className="font-mono">
                          {formatDistance(selectedDistance)} · {Math.round(bearingDegrees(station, selectedVehicle))}°
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-semibold flex items-center gap-2">
                    <Radio className="w-4 h-4 text-primary" /> Signal
                  </h3>
                  <div className="bg-muted/30 rounded-lg p-3 space-y-2 border border-border/50">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Source</span>
                      <span className="font-medium">{DECODER_NAMES[selectedVehicle.source] ?? (selectedVehicle.source || "Unknown")}</span>
                    </div>
                    {selectedVehicle.rssi != null && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Signal strength</span>
                        <span
                          className={cn(
                            "font-medium font-mono",
                            selectedVehicle.rssi > -10 ? "text-emerald-500" : selectedVehicle.rssi > -20 ? "text-yellow-500" : "text-red-500",
                          )}
                        >
                          {Math.round(selectedVehicle.rssi * 10) / 10} dBFS
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Last heard</span>
                      <span className="font-mono text-xs">{formatAge(selectedVehicle.seen)}</span>
                    </div>
                  </div>
                </div>

                <div className="pt-2 space-y-2">
                  <Button
                    variant={tracking ? "default" : "outline"}
                    className="w-full gap-2 text-xs h-9"
                    aria-pressed={tracking}
                    title={tracking ? "Stop tracking" : "Keep it centered as it moves (panning the map stops it)"}
                    onClick={() => setTracking(!tracking)}
                  >
                    <Crosshair className="w-3 h-3" /> {tracking ? "Tracking" : "Track"}
                  </Button>
                  {!isStatic(selectedVehicle) && (
                    <Button variant={showFlightPath ? "secondary" : "outline"} className="w-full gap-2 text-xs h-9" onClick={() => setShowFlightPath(!showFlightPath)}>
                      <Activity className="w-3 h-3" />
                      {showFlightPath ? "Hide path" : selectedLayer === "vessels" ? "View track" : "View flight path"}
                    </Button>
                  )}
                </div>
              </div>
            </ScrollArea>
          </>
        )}
      </div>
    </div>
  );
}
