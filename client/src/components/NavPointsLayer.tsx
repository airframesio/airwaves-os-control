import { useEffect, useMemo, useState } from "react";
import { Marker, Popup, useMap, useMapEvents } from "react-leaflet";
import { divIcon, type DivIcon } from "leaflet";
import { keepPreviousData, useQueries } from "@tanstack/react-query";
import {
  NAV_LABEL_MIN_ZOOM,
  NAV_POINTS_CREDIT,
  fetchNavPoints,
  formatLatLon,
  navFrequency,
  FIX_MIN_ZOOM,
  navPointsQueries,
  nearestLon,
  navSourcesLabel,
  navSymbolOf,
  navSymbolSvg,
  navTypeLabel,
  type NavPoint,
  type NavSymbol,
} from "@/lib/navPoints";

export interface NavPointsStatus {
  /** "zoom" when zoomed out too far, "fixes" when only navaids are shown so far. */
  hint: "zoom" | "fixes" | null;
  loading: boolean;
  error: boolean;
  truncated: boolean;
  count: number;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const iconCache = new Map<string, DivIcon>();
function navIcon(symbol: NavSymbol, dark: boolean, label: string | null): DivIcon {
  const key = `${symbol}|${dark}|${label ?? ""}`;
  let icon = iconCache.get(key);
  if (!icon) {
    const text = label
      ? `<span style="position:absolute;left:17px;top:3px;font:600 9.5px/1 var(--font-mono, ui-monospace, monospace);letter-spacing:.02em;color:${dark ? "#cbd5e1" : "#334155"};text-shadow:0 0 3px ${dark ? "#0f172a" : "#fff"},0 0 3px ${dark ? "#0f172a" : "#fff"};white-space:nowrap;pointer-events:none">${escapeHtml(label)}</span>`
      : "";
    icon = divIcon({
      html: `<div style="position:relative;width:20px;height:20px">${navSymbolSvg(symbol, dark)}${text}</div>`,
      className: "airwaves-nav-icon",
      iconSize: [20, 20],
      iconAnchor: [10, 10],
    });
    if (iconCache.size > 6000) iconCache.clear();
    iconCache.set(key, icon);
  }
  return icon;
}

function viewOf(map: ReturnType<typeof useMap>) {
  const b = map.getBounds();
  return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(), zoom: map.getZoom() };
}

/** "OPERATIONAL IFR" -> "Operational IFR". */
const statusText = (s: string) => {
  const t = s.toLowerCase().replace(/\b(ifr|vfr|dme|vor|tacan|ndb)\b/g, (m) => m.toUpperCase());
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function Row({ label, value }: { label: string; value: string | number | null | undefined }) {
  if (value == null || value === "") return null;
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-mono text-foreground">{value}</span>
    </div>
  );
}

function NavPointPopup({ p }: { p: NavPoint }) {
  const place = [p.city, p.state, p.country].filter(Boolean).join(", ");
  return (
    <div className="w-56 space-y-2 text-[11px]">
      <div>
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-sm font-semibold text-foreground">{p.ident}</span>
          <span className="text-muted-foreground">{navTypeLabel(p)}</span>
        </div>
        {p.name && <div className="text-foreground">{p.name}</div>}
      </div>
      <div className="space-y-0.5 border-t border-border/50 pt-1.5">
        <Row label="Frequency" value={navFrequency(p)} />
        <Row label="Channel" value={p.channel} />
        <Row label="Position" value={formatLatLon(p.lat, p.lon)} />
        <Row label="Elevation" value={p.elevation_ft != null ? `${p.elevation_ft} ft` : null} />
        <Row label="Variation" value={p.mag_var != null ? `${Math.abs(p.mag_var)}° ${p.mag_var >= 0 ? "E" : "W"}` : null} />
        <Row label="Place" value={place} />
        <Row label="Status" value={p.status ? statusText(p.status) : null} />
        <Row label="Seen in" value={p.type === "learned" && p.seen_count ? `${p.seen_count} flight plans` : null} />
      </div>
      <div className="border-t border-border/50 pt-1.5 text-[10px] text-muted-foreground">
        Source: {navSourcesLabel(p.sources) || "unknown"}. Not for navigation.
      </div>
    </div>
  );
}

/**
 * Fixes and navaids in the visible area. Mounted only while the overlay is
 * on, so nothing is fetched otherwise. Reports what it shows through onStatus.
 */
export default function NavPointsLayer({ dark, onStatus }: { dark: boolean; onStatus: (s: NavPointsStatus) => void }) {
  const map = useMap();
  const [view, setView] = useState(() => viewOf(map));
  useMapEvents({ moveend: () => setView(viewOf(map)) });

  // Credit the sources in the map's attribution while the overlay is on.
  useEffect(() => {
    const control = map.attributionControl;
    control?.addAttribution(NAV_POINTS_CREDIT);
    return () => {
      control?.removeAttribution(NAV_POINTS_CREDIT);
    };
  }, [map]);

  const urls = navPointsQueries(view, view.zoom);
  const queries = useQueries({
    queries: urls.map((url) => ({
      queryKey: ["nav-points", url],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchNavPoints(url, signal),
      staleTime: 60 * 60_000,
      gcTime: 30 * 60_000,
      retry: 1,
      placeholderData: keepPreviousData,
    })),
  });

  const fixesShown = view.zoom >= FIX_MIN_ZOOM;
  const centerLon = (view.west + view.east) / 2;
  // While a new area loads, the last answer stands in: drop its fixes when
  // zoomed out past where fixes show, so the map matches the panel.
  const points = useMemo(() => {
    const seen = new Set<string>();
    const out: NavPoint[] = [];
    for (const q of queries) {
      for (const p of q.data?.points ?? []) {
        if ((!fixesShown && p.kind !== "navaid") || seen.has(p.key)) continue;
        seen.add(p.key);
        out.push({ ...p, lon: nearestLon(p.lon, centerLon) });
      }
    }
    return out;
  }, [queries.map((q) => q.dataUpdatedAt).join(","), urls.join(" "), fixesShown, Math.round(centerLon / 360)]);
  const showLabels = view.zoom >= NAV_LABEL_MIN_ZOOM;
  const fetching = queries.some((q) => q.isFetching);
  const error = queries.some((q) => q.isError);
  const truncated = queries.some((q) => q.data?.truncated);

  useEffect(() => {
    onStatus({
      hint: urls.length === 0 ? "zoom" : !fixesShown ? "fixes" : null,
      loading: fetching,
      error,
      truncated: urls.length > 0 && truncated,
      count: points.length,
    });
  }, [urls.length, fixesShown, fetching, error, truncated, points.length, onStatus]);

  // Navaids above fixes, so a VOR on top of a fix stays clickable.
  const ordered = useMemo(() => [...points].sort((a, b) => (a.kind === "navaid" ? 1 : 0) - (b.kind === "navaid" ? 1 : 0)), [points]);

  return (
    <>
      {ordered.map((p) => (
        <Marker
          key={p.key}
          position={[p.lat, p.lon]}
          icon={navIcon(navSymbolOf(p), dark, showLabels ? p.ident : null)}
          zIndexOffset={-2000 + (p.kind === "navaid" ? 100 : 0)}
          title={`${p.ident} ${navTypeLabel(p)}${p.name ? `, ${p.name}` : ""}`}
        >
          <Popup closeButton={false} offset={[0, -6]} className="airwaves-nav-popup">
            <NavPointPopup p={p} />
          </Popup>
        </Marker>
      ))}
    </>
  );
}
