// Station location for the setup wizard and Settings: browser location when
// the page may use it, the device's internet address, an address search and
// a map to click on.
//
// Browsers share location only with secure pages (HTTPS or localhost). The
// control app is usually opened over plain HTTP at the device's LAN address
// (http://192.168.x.x), where navigator.geolocation fails at once, so this
// says why and offers the search and the map instead.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { MapContainer, Marker, useMap, useMapEvents } from "react-leaflet";
import { divIcon, type LeafletMouseEvent } from "leaflet";
import "leaflet/dist/leaflet.css";
import { useTheme } from "next-themes";
import { AlertTriangle, Globe2, Loader2, LocateFixed, MapPin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BASEMAPS, STATION_ICON_SVG } from "@/lib/mapLayers";
import BasemapLayer from "@/components/BasemapLayer";
import type { DetectedLocation, LocationSource } from "@/lib/api";
import { accuracyLabel } from "@/lib/location";

/** How a position was picked, for the device's records. */
export interface PickMeta {
  source: LocationSource;
  accuracy_m: number | null;
}

export interface StationLocationPickerProps {
  latitude: string;
  longitude: string;
  onChange: (latitude: string, longitude: string, meta: PickMeta) => void;
  /** Rough position from the device's internet address (manager /location/detect). */
  detectFromInternet?: () => Promise<DetectedLocation>;
  /** Map height class (default h-56). */
  mapClassName?: string;
  /** Extra layers drawn on the map (e.g. what is shared). */
  children?: ReactNode;
}

interface SearchResult {
  name: string;
  lat: number;
  lon: number;
}

type Notice = { tone: "info" | "warn"; text: string } | null;

const NOMINATIM = "https://nominatim.openstreetmap.org/search";

const stationIcon = divIcon({
  html: STATION_ICON_SVG.replace('width="32" height="32"', 'width="30" height="30"'),
  className: "airwaves-map-icon",
  iconSize: [30, 30],
  iconAnchor: [15, 26],
});

/** True when this page may ask the browser for its location. */
export function browserLocationAllowed(): boolean {
  return typeof window !== "undefined" && window.isSecureContext && "geolocation" in navigator;
}

/** Why the browser cannot share its location here, for the person. */
export function insecureLocationMessage(origin: string): string {
  return (
    `Browsers only share your location with secure (HTTPS) pages, and this device is open at ${origin}. ` +
    "Search for your address or click the map below instead."
  );
}

/** Message for a failed getCurrentPosition call. */
export function geolocationErrorMessage(code: number): string {
  switch (code) {
    case 1: // PERMISSION_DENIED (also what Chrome reports on insecure pages)
      return "Location access was blocked. Allow it in your browser's site settings, or search for your address or click the map below.";
    case 2: // POSITION_UNAVAILABLE
      return "Your browser could not work out where you are. Search for your address or click the map below.";
    case 3: // TIMEOUT
      return "Your browser took too long to find your location. Try again, or search for your address or click the map below.";
    default:
      return "Your browser could not share your location. Search for your address or click the map below.";
  }
}

/** Parse a coordinate typed into the form; null when empty or out of range. */
export function parseCoordinate(value: string, limit: number): number | null {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

function MapClick({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e: LeafletMouseEvent) {
      onPick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

/** Moves the map to a position set from outside it (search, browser, typing). */
function FollowPosition({ position, zoom }: { position: [number, number] | null; zoom: number }) {
  const map = useMap();
  useEffect(() => {
    if (position && !map.getBounds().pad(-0.2).contains(position)) {
      map.setView(position, Math.max(map.getZoom(), zoom));
    }
  }, [map, position, zoom]);
  return null;
}

export default function StationLocationPicker({
  latitude,
  longitude,
  onChange,
  detectFromInternet,
  mapClassName = "h-56",
  children,
}: StationLocationPickerProps) {
  const { theme, systemTheme } = useTheme();
  const dark = (theme === "system" ? systemTheme : theme) !== "light";
  const basemap = BASEMAPS.find(b => b.id === (dark ? "dark" : "streets"))!;

  const [locating, setLocating] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchResult[] | null>(null);

  const lat = parseCoordinate(latitude, 90);
  const lng = parseCoordinate(longitude, 180);
  const position = useMemo<[number, number] | null>(
    () => (lat !== null && lng !== null && !(lat === 0 && lng === 0) ? [lat, lng] : null),
    [lat, lng],
  );

  const setPosition = (la: number, lo: number, meta: PickMeta = { source: "map", accuracy_m: null }) =>
    onChange(la.toFixed(6), lo.toFixed(6), meta);

  const useInternetLocation = async () => {
    if (!detectFromInternet) return;
    setDetecting(true);
    setNotice(null);
    try {
      const d = await detectFromInternet();
      setPosition(d.latitude, d.longitude, { source: "ip", accuracy_m: d.accuracy_m });
      const place = [d.city, d.region, d.country].filter(Boolean).join(", ");
      setNotice({
        tone: "info",
        text:
          `Near ${place || "here"}, ${accuracyLabel(d.accuracy_m) ?? "roughly"} from the device's internet address. ` +
          "Drag the marker onto your antenna or click the map to make it exact.",
      });
    } catch (err) {
      setNotice({ tone: "warn", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setDetecting(false);
    }
  };

  const useBrowserLocation = () => {
    if (!browserLocationAllowed()) {
      setNotice({
        tone: "warn",
        text: detectFromInternet
          ? `Browsers only share your location with secure (HTTPS) pages, and this device is open at ${window.location.origin}. ` +
            "Detect it from the internet address, search for your address or click the map instead."
          : insecureLocationMessage(window.location.origin),
      });
      return;
    }
    setLocating(true);
    setNotice(null);
    navigator.geolocation.getCurrentPosition(
      pos => {
        setLocating(false);
        setPosition(pos.coords.latitude, pos.coords.longitude, {
          source: "browser",
          accuracy_m: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
        });
        setNotice({ tone: "info", text: "Location set from your browser. Drag the marker or click the map to adjust it." });
      },
      err => {
        setLocating(false);
        setNotice({ tone: "warn", text: geolocationErrorMessage(err.code) });
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 300000 },
    );
  };

  const search = async () => {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setResults(null);
    try {
      const url = `${NOMINATIM}?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(String(res.status));
      const rows = (await res.json()) as { display_name: string; lat: string; lon: string }[];
      const found = rows.map(r => ({ name: r.display_name, lat: Number(r.lat), lon: Number(r.lon) }));
      setResults(found);
      if (found.length === 1) pick(found[0]);
    } catch {
      setResults([]);
      setNotice({
        tone: "warn",
        text: "Address search needs an internet connection. Click the map or type the coordinates instead.",
      });
    } finally {
      setSearching(false);
    }
  };

  const pick = (r: SearchResult) => {
    setPosition(r.lat, r.lon, { source: "search", accuracy_m: null });
    setResults(null);
    setNotice({ tone: "info", text: "Location set. Drag the marker or click the map to fine-tune it." });
  };

  return (
    <div className="space-y-3">
      <div className={detectFromInternet ? "grid gap-2 sm:grid-cols-2" : undefined}>
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={useBrowserLocation}
          disabled={locating}
          data-testid="use-browser-location"
        >
          {locating ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <LocateFixed className="w-4 h-4 mr-2" />}
          {locating ? "Finding your location…" : "Use browser location"}
        </Button>
        {detectFromInternet && (
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => void useInternetLocation()}
            disabled={detecting}
            data-testid="detect-internet-location"
          >
            {detecting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Globe2 className="w-4 h-4 mr-2" />}
            {detecting ? "Looking it up…" : "Detect from internet address"}
          </Button>
        )}
      </div>

      {notice && (
        <div
          role="status"
          data-testid="location-notice"
          className={
            notice.tone === "warn"
              ? "flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300"
              : "flex gap-2 rounded-lg border border-primary/30 bg-primary/10 p-3 text-sm"
          }
        >
          {notice.tone === "warn" ? <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> : <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-primary" />}
          <span>{notice.text}</span>
        </div>
      )}

      <div className="space-y-1">
        <Label htmlFor="location-search">Find an address or place</Label>
        <form
          className="flex gap-2"
          onSubmit={e => {
            e.preventDefault();
            void search();
          }}
        >
          <Input
            id="location-search"
            placeholder="Street, town or airport"
            value={query}
            onChange={e => setQuery(e.target.value)}
            data-testid="location-search"
          />
          <Button type="submit" variant="secondary" disabled={searching || !query.trim()} aria-label="Search">
            {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          </Button>
        </form>
        {results && results.length > 1 && (
          <ul className="rounded-lg border border-border/50 divide-y divide-border/50 overflow-hidden" data-testid="location-results">
            {results.map(r => (
              <li key={`${r.lat},${r.lon}`}>
                <button
                  type="button"
                  className="w-full text-left px-3 py-2 text-sm hover:bg-muted/60 focus:bg-muted/60 focus:outline-none"
                  onClick={() => pick(r)}
                >
                  {r.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        {results && results.length === 0 && !notice && (
          <p className="text-xs text-muted-foreground">No places found. Try a nearby town, or click the map.</p>
        )}
      </div>

      <div className="space-y-1">
        <div className={`${mapClassName} rounded-lg overflow-hidden border border-border/50`} data-testid="location-map">
          <MapContainer
            center={position ?? [20, 0]}
            zoom={position ? 11 : 2}
            minZoom={2}
            worldCopyJump
            style={{ height: "100%", width: "100%", background: basemap.background, cursor: "crosshair" }}
          >
            <style>{`.airwaves-map-icon { background: transparent; border: none; }`}</style>
            <BasemapLayer basemap={basemap} />
            <MapClick onPick={setPosition} />
            <FollowPosition position={position} zoom={11} />
            {children}
            {position && (
              <Marker
                position={position}
                icon={stationIcon}
                draggable
                eventHandlers={{
                  dragend: e => {
                    const p = e.target.getLatLng();
                    setPosition(p.lat, p.lng);
                  },
                }}
              />
            )}
          </MapContainer>
        </div>
        <p className="text-xs text-muted-foreground">
          Click the map to place your antenna, then drag the marker to adjust. Search by OpenStreetMap Nominatim.
        </p>
      </div>
    </div>
  );
}
