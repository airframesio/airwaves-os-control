import { useEffect, useMemo, useState } from "react";
import type React from "react";
import { MapContainer, Marker, Polyline, Tooltip as MapTooltip, ZoomControl, useMap } from "react-leaflet";
import { divIcon, latLngBounds, type DivIcon } from "leaflet";
import "leaflet/dist/leaflet.css";
import { useTheme } from "next-themes";
import {
  Anchor,
  Crosshair,
  Eye,
  History,
  Info,
  Loader2,
  Orbit as OrbitIcon,
  Plane,
  Plus,
  Radar,
  Shield,
  Trash2,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, StatTile } from "@/components/PageHeader";
import { EmptyState, LiveDataErrorNotice } from "@/components/DataStates";
import DemoBadge from "@/components/DemoBadge";
import BasemapLayer from "@/components/BasemapLayer";
import { useApiStatus } from "@/hooks/useApiStatus";
import { useMilitary, useSaveMilitaryWatchlist } from "@/hooks/useAirwavesApi";
import { useToast } from "@/hooks/use-toast";
import { demoModeEnabled } from "@/lib/demoMode";
import { demoMilitary } from "@/lib/demoMilitary";
import { useNodeStore } from "@/lib/nodeStore";
import { isNotFound, type MilitaryAircraft, type MilitaryOrbit, type MilitaryOrbitSighting, type MilitaryResponse, type MilitaryVessel, type MilitaryWatchEntry } from "@/lib/api";
import { aircraftIconKey, aircraftIconSvg } from "@/lib/aircraftIcons";
import { MARINE_ICONS } from "@/lib/marineIcons";
import { STATION_ICON_SVG, basemapFor } from "@/lib/mapLayers";
import { formatAltitude, useAltitudeUnit } from "@/lib/altitude";
import { NAVAL_COLOR, REASONS, ROLES, agoLabel, clockTime, durationLabel, isHex, roleInfo, type MilitaryRole } from "@/lib/military";
import { cn } from "@/lib/utils";

type Selection = { kind: "aircraft" | "vessel"; id: string } | { kind: "orbit"; id: string; started: number } | null;

// ── Map ──────────────────────────────────────────────────────────────────────

const iconCache = new Map<string, DivIcon>();

function aircraftIcon(a: MilitaryAircraft, selected: boolean): DivIcon {
  const color = roleInfo(a.role).color;
  const heading = Math.round(a.heading / 3) * 3;
  const size = selected ? 34 : 28;
  const key = `a|${a.aircraft_type}|${color}|${heading}|${size}|${selected}`;
  let icon = iconCache.get(key);
  if (!icon) {
    const svg = aircraftIconSvg(aircraftIconKey({ type: a.aircraft_type, military: true }), color).replace(
      'width="32" height="32"',
      `width="${size}" height="${size}"`,
    );
    const ring = selected
      ? `<div style="position:absolute;inset:-7px;border:2px solid ${color};border-radius:9999px;box-shadow:0 0 0 2px rgba(255,255,255,.7)"></div>`
      : "";
    icon = divIcon({
      html: `<div style="position:relative;width:${size}px;height:${size}px">${ring}<div style="transform:rotate(${heading}deg);width:${size}px;height:${size}px">${svg}</div></div>`,
      className: "airwaves-map-icon",
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    });
    iconCache.set(key, icon);
  }
  return icon;
}

function vesselIcon(v: MilitaryVessel, selected: boolean): DivIcon {
  const size = selected ? 32 : 26;
  const heading = Math.round(v.heading / 3) * 3;
  const key = `v|${heading}|${size}|${selected}`;
  let icon = iconCache.get(key);
  if (!icon) {
    const svg = MARINE_ICONS.military.svg.replace('width="32" height="32"', `width="${size}" height="${size}"`);
    const ring = selected
      ? `<div style="position:absolute;inset:-7px;border:2px solid ${NAVAL_COLOR};border-radius:9999px"></div>`
      : "";
    icon = divIcon({
      html: `<div style="position:relative;width:${size}px;height:${size}px">${ring}<div style="transform:rotate(${heading}deg);width:${size}px;height:${size}px">${svg}</div></div>`,
      className: "airwaves-map-icon",
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    });
    iconCache.set(key, icon);
  }
  return icon;
}

const stationIcon = divIcon({
  html: STATION_ICON_SVG.replace('width="32" height="32"', 'width="28" height="28"'),
  className: "airwaves-map-icon",
  iconSize: [28, 28],
  iconAnchor: [14, 24],
});

/** Fits the map to everything once, then to the selection when it changes. */
function FitView({
  points,
  focus,
  fitKey,
}: {
  points: [number, number][];
  focus: [number, number][] | null;
  fitKey: string;
}) {
  const map = useMap();
  const [fitted, setFitted] = useState(false);
  // A different station (demo node switch) fits the view again.
  useEffect(() => setFitted(false), [fitKey]);
  useEffect(() => {
    if (fitted || points.length === 0) return;
    map.fitBounds(latLngBounds(points), { padding: [40, 40], maxZoom: 9 });
    setFitted(true);
  }, [fitted, map, points]);
  useEffect(() => {
    if (!focus || focus.length === 0) return;
    if (focus.length === 1) map.setView(focus[0], Math.max(map.getZoom(), 8), { animate: true });
    else map.fitBounds(latLngBounds(focus), { padding: [60, 60], maxZoom: 10, animate: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  return null;
}

function MilitaryMap({
  data,
  aircraft,
  orbits,
  selected,
  onSelect,
  focus,
}: {
  data: MilitaryResponse;
  aircraft: MilitaryAircraft[];
  orbits: MilitaryOrbitSighting[];
  selected: Selection;
  onSelect: (s: Selection) => void;
  focus: [number, number][] | null;
}) {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme !== "light";
  const basemap = basemapFor("auto", dark);
  const unit = useAltitudeUnit();
  const station = data.station;
  const points = useMemo(() => {
    const pts: [number, number][] = aircraft.map((a) => [a.lat, a.lng]);
    for (const v of data.vessels) pts.push([v.lat, v.lng]);
    for (const o of orbits) if (o.active) pts.push([o.center_lat, o.center_lng]);
    if (station) pts.push(station);
    return pts;
  }, [aircraft, data.vessels, orbits, station]);
  const center: [number, number] = station ?? points[0] ?? [0, 0];

  return (
    <MapContainer
      center={center}
      zoom={7}
      minZoom={3}
      zoomControl={false}
      attributionControl
      className="h-full w-full"
      style={{ background: basemap.background }}
    >
      <ZoomControl position="bottomright" />
      <BasemapLayer basemap={basemap} />
      <FitView points={points} focus={focus} fitKey={station ? station.join(",") : ""} />

      {/* Orbits of the last day: faint when finished, solid while flown. */}
      {orbits.map((o) => (
        <Polyline
          key={`orbit-${o.id}-${o.started}`}
          positions={o.path}
          pathOptions={{
            color: roleInfo(o.role).color,
            weight: o.active ? 3 : 2,
            opacity: o.active ? 0.55 : 0.25,
            dashArray: o.active ? undefined : "4 6",
          }}
        >
          <MapTooltip sticky>
            {o.callsign}: {o.kind === "holding" ? "holding" : o.shape} with {o.laps} {o.laps === 1 ? "lap" : "laps"}
            {o.active ? ", flying now" : `, ended ${agoLabel(o.ended)}`}
          </MapTooltip>
        </Polyline>
      ))}

      {aircraft.map((a) => {
        const sel = selected?.kind === "aircraft" && selected.id === a.id;
        return (
          <Polyline
            key={`trk-${a.id}`}
            positions={a.track.map(([la, lo]) => [la, lo] as [number, number])}
            pathOptions={{ color: roleInfo(a.role).color, weight: sel ? 3 : 2, opacity: sel ? 0.95 : 0.6 }}
          />
        );
      })}
      {data.vessels.map((v) =>
        v.track.length > 1 ? (
          <Polyline
            key={`vtrk-${v.mmsi}`}
            positions={v.track.map(([la, lo]) => [la, lo] as [number, number])}
            pathOptions={{ color: NAVAL_COLOR, weight: 2, opacity: 0.6, dashArray: "2 5" }}
          />
        ) : null,
      )}

      {station && <Marker position={station} icon={stationIcon} interactive={false} />}

      {data.vessels.map((v) => (
        <Marker
          key={`v-${v.mmsi}`}
          position={[v.lat, v.lng]}
          icon={vesselIcon(v, selected?.kind === "vessel" && selected.id === v.mmsi)}
          eventHandlers={{ click: () => onSelect({ kind: "vessel", id: v.mmsi }) }}
        >
          <MapTooltip direction="top" offset={[0, -12]}>
            {v.name} · {v.speed.toFixed(1)} kn
          </MapTooltip>
        </Marker>
      ))}
      {aircraft.map((a) => (
        <Marker
          key={`a-${a.id}`}
          position={[a.lat, a.lng]}
          icon={aircraftIcon(a, selected?.kind === "aircraft" && selected.id === a.id)}
          eventHandlers={{ click: () => onSelect({ kind: "aircraft", id: a.id }) }}
          zIndexOffset={selected?.id === a.id ? 1000 : 0}
        >
          <MapTooltip direction="top" offset={[0, -14]}>
            <span className="font-semibold">{a.callsign}</span> · {a.aircraft_type ?? "Unknown type"} · {formatAltitude(a.altitude, unit)}
          </MapTooltip>
        </Marker>
      ))}
    </MapContainer>
  );
}

// ── Small pieces ─────────────────────────────────────────────────────────────

function RoleChip({ role, className }: { role: string; className?: string }) {
  const r = roleInfo(role);
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium", className)}
      style={{ borderColor: `${r.color}55`, background: `${r.color}18`, color: r.color }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: r.color }} />
      {r.short}
    </span>
  );
}

function orbitSummary(o: MilitaryOrbit): string {
  const what = o.kind === "holding" ? "Holding" : o.shape === "racetrack" ? "Racetrack" : "Circle";
  return `${what}, ${o.laps} ${o.laps === 1 ? "lap" : "laps"}`;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="truncate text-sm font-medium tabular-nums">{children}</div>
    </div>
  );
}

function AircraftRow({
  a,
  selected,
  onClick,
}: {
  a: MilitaryAircraft;
  selected: boolean;
  onClick: () => void;
}) {
  const unit = useAltitudeUnit();
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "w-full rounded-lg border px-3 py-2.5 text-left transition-colors",
        selected ? "border-primary/60 bg-primary/5" : "border-transparent hover:bg-muted/60",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono text-sm font-semibold">{a.callsign}</span>
          <RoleChip role={a.role} />
        </div>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {a.distance_nm != null ? `${Math.round(a.distance_nm)} NM` : ""}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="truncate">
          {[a.aircraft_type ?? "Unknown type", a.country, formatAltitude(a.altitude, unit)].filter(Boolean).join(" · ")}
        </span>
        {a.orbit && (
          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground">
            <OrbitIcon className="h-3 w-3" /> {orbitSummary(a.orbit)}
          </span>
        )}
      </div>
      {a.watch_label && <div className="mt-1 truncate text-xs text-amber-600 dark:text-amber-400">{a.watch_label}</div>}
    </button>
  );
}

function SelectedDetails({ data, selected }: { data: MilitaryResponse; selected: Selection }) {
  const unit = useAltitudeUnit();
  if (!selected) return null;
  if (selected.kind === "orbit") {
    const o = data.orbits.find((x) => x.id === selected.id && x.started === selected.started);
    if (!o) return null;
    return (
      <Card className="gap-0 py-0">
        <CardContent className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-lg font-semibold">{o.callsign}</span>
                <RoleChip role={o.role} />
              </div>
              <div className="mt-0.5 text-sm text-muted-foreground">{o.aircraft_type ?? "Type not known"}</div>
            </div>
            <span className="font-mono text-xs uppercase text-muted-foreground">{o.id}</span>
          </div>
          <div className="rounded-lg border bg-muted/40 p-3 text-sm">
            <div className="flex items-center gap-2 font-medium">
              <OrbitIcon className="h-4 w-4" /> {orbitSummary(o)}, {o.direction === "right" ? "turning right" : "turning left"}
            </div>
            <div className="mt-1 text-muted-foreground">
              {o.length_nm} by {o.width_nm} NM, long axis {o.axis_bearing}°, for {durationLabel(o.duration_minutes)}
              {o.altitude_median != null && ` around ${formatAltitude(o.altitude_median, unit)}`}.
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Fact label="Started">{clockTime(o.started)}</Fact>
            <Fact label="Ended">{o.active ? "Flying now" : clockTime(o.ended)}</Fact>
            <Fact label="Laps">{o.laps}</Fact>
          </div>
        </CardContent>
      </Card>
    );
  }
  if (selected.kind === "aircraft") {
    const a = data.aircraft.find((x) => x.id === selected.id);
    if (!a) return null;
    const reason = a.reason ? REASONS[a.reason] : null;
    return (
      <Card className="gap-0 py-0">
        <CardContent className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-lg font-semibold">{a.callsign}</span>
                <RoleChip role={a.role} />
              </div>
              <div className="mt-0.5 text-sm text-muted-foreground">
                {[a.aircraft_type, a.registration, a.country].filter(Boolean).join(" · ") || "Type not known"}
              </div>
            </div>
            <span className="font-mono text-xs uppercase text-muted-foreground">{a.id}</span>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Fact label="Altitude">{formatAltitude(a.altitude, unit)}</Fact>
            <Fact label="Speed">{Math.round(a.speed)} kt</Fact>
            <Fact label="Track">{Math.round(a.heading)}°</Fact>
            <Fact label="Distance">{a.distance_nm != null ? `${a.distance_nm} NM` : "Unknown"}</Fact>
            <Fact label="Squawk">{a.squawk ?? "None"}</Fact>
            <Fact label="First heard">{clockTime(a.first_seen)}</Fact>
          </div>
          {a.orbit && (
            <div className="rounded-lg border bg-muted/40 p-3 text-sm">
              <div className="flex items-center gap-2 font-medium">
                <OrbitIcon className="h-4 w-4" /> {orbitSummary(a.orbit)}, {a.orbit.direction === "right" ? "turning right" : "turning left"}
              </div>
              <div className="mt-1 text-muted-foreground">
                {a.orbit.length_nm} by {a.orbit.width_nm} NM, long axis {a.orbit.axis_bearing}°, for{" "}
                {durationLabel(a.orbit.duration_minutes)}
                {a.orbit.altitude_median != null && ` around ${formatAltitude(a.orbit.altitude_median, unit)}`}.
              </div>
            </div>
          )}
          {reason && (
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                <span className="font-medium text-foreground">Listed by {reason.label.toLowerCase()}.</span> {reason.hint}
              </span>
            </p>
          )}
        </CardContent>
      </Card>
    );
  }
  const v = data.vessels.find((x) => x.mmsi === selected.id);
  if (!v) return null;
  return (
    <Card className="gap-0 py-0">
      <CardContent className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-lg font-semibold">{v.name}</div>
            <div className="mt-0.5 text-sm text-muted-foreground">{[v.country, "Military operations (AIS type 35)"].filter(Boolean).join(" · ")}</div>
          </div>
          <span className="font-mono text-xs text-muted-foreground">{v.mmsi}</span>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Fact label="Speed">{v.speed.toFixed(1)} kn</Fact>
          <Fact label="Course">{Math.round(v.heading)}°</Fact>
          <Fact label="Length">{v.length ? `${Math.round(v.length)} m` : "Unknown"}</Fact>
          <Fact label="Distance">{v.distance_nm != null ? `${v.distance_nm} NM` : "Unknown"}</Fact>
          <Fact label="First heard">{clockTime(v.first_seen)}</Fact>
          <Fact label="Last heard">{agoLabel(v.last_seen)}</Fact>
        </div>
      </CardContent>
    </Card>
  );
}

function WatchList({ entries, demo, apiAvailable }: { entries: MilitaryWatchEntry[]; demo: boolean; apiAvailable: boolean }) {
  const save = useSaveMilitaryWatchlist();
  const { toast } = useToast();
  const [hex, setHex] = useState("");
  const [label, setLabel] = useState("");
  const canEdit = apiAvailable && !demo;
  const put = (next: MilitaryWatchEntry[], onSaved?: () => void) =>
    save.mutate(next, {
      onSuccess: () => onSaved?.(),
      onError: (e) => toast({ title: "Couldn't save the watch list", description: e instanceof Error ? e.message : String(e), variant: "destructive" }),
    });
  const add = () => {
    const sentHex = hex;
    const sentLabel = label;
    const h = sentHex.trim().replace(/^~/, "").toLowerCase();
    if (!isHex(h)) return;
    // Clear the form only once saved, and only if it wasn't edited meanwhile.
    put([...entries.filter((e) => e.hex !== h), { hex: h, label: sentLabel.trim() }], () => {
      setHex((cur) => (cur === sentHex ? "" : cur));
      setLabel((cur) => (cur === sentLabel ? "" : cur));
    });
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Eye className="h-4 w-4" /> Watch list
        </CardTitle>
        <CardDescription>
          Aircraft you know are military but fly on civil addresses, such as Guard units or contractors. Add their six-digit ICAO address.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Input
            value={hex}
            onChange={(e) => setHex(e.target.value)}
            placeholder="ICAO address, e.g. A1B2C3"
            className="font-mono sm:w-52"
            maxLength={7}
            disabled={!canEdit}
            aria-label="ICAO address"
          />
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Note (optional)" maxLength={60} disabled={!canEdit} aria-label="Note" />
          <Button type="submit" variant="secondary" className="gap-2" disabled={!canEdit || !isHex(hex) || save.isPending}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add
          </Button>
        </form>
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">No addresses yet.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {entries.map((e) => (
              <li key={e.hex} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <span className="font-mono font-medium uppercase">{e.hex}</span>
                  {e.label && <span className="ml-3 truncate text-muted-foreground">{e.label}</span>}
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  disabled={!canEdit || save.isPending}
                  onClick={() => put(entries.filter((x) => x.hex !== e.hex))}
                  aria-label={`Remove ${e.hex}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function Military() {
  const apiAvailable = useApiStatus();
  const demo = demoModeEnabled && !apiAvailable;
  const query = useMilitary(apiAvailable);
  const { activeNode } = useNodeStore();
  const unit = useAltitudeUnit();
  const demoData = useMemo(
    () => (demo ? demoMilitary({ lat: activeNode.location.lat, lng: activeNode.location.lng }) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [demo, activeNode.id, activeNode.location.lat, activeNode.location.lng],
  );
  const data = demo ? demoData : query.data;
  const oldManager = !demo && isNotFound(query.error);

  const [roleFilter, setRoleFilter] = useState<MilitaryRole | "all">("all");
  const [selected, setSelected] = useState<Selection>(null);
  const [focus, setFocus] = useState<[number, number][] | null>(null);

  const aircraft = useMemo(
    () => (data?.aircraft ?? []).filter((a) => roleFilter === "all" || a.role === roleFilter),
    [data, roleFilter],
  );
  const roleCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of data?.aircraft ?? []) m.set(a.role, (m.get(a.role) ?? 0) + 1);
    return m;
  }, [data]);

  const orbits = useMemo(
    () => (data?.orbits ?? []).filter((o) => roleFilter === "all" || o.role === roleFilter),
    [data, roleFilter],
  );
  const activeOrbits = data?.orbits.filter((o) => o.active) ?? [];
  const seenAircraft = data?.recent.filter((r) => r.kind === "aircraft").length ?? 0;
  const seenVessels = data?.recent.filter((r) => r.kind === "vessel").length ?? 0;

  const selectAircraft = (a: MilitaryAircraft) => {
    setSelected({ kind: "aircraft", id: a.id });
    // A new array each time, so choosing the same aircraft again re-centers.
    setFocus(a.orbit ? [...a.orbit.path] : [[a.lat, a.lng]]);
  };
  const selectOrbit = (o: MilitaryOrbitSighting) => {
    setSelected({ kind: "orbit", id: o.id, started: o.started });
    setFocus([...o.path]);
  };
  const selectFromMap = (s: Selection) => {
    if (s?.kind === "aircraft") {
      const a = data?.aircraft.find((x) => x.id === s.id);
      if (a) return selectAircraft(a);
    }
    if (s?.kind === "vessel") {
      const v = data?.vessels.find((x) => x.mmsi === s.id);
      if (v) {
        setSelected(s);
        setFocus([[v.lat, v.lng]]);
        return;
      }
    }
    setSelected(s);
  };

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Military"
        badge={<DemoBadge show={demo} />}
        description="Military aircraft and naval vessels your own radios hear, with the tracks and orbits they fly. Built on this device from what it receives; nothing is looked up online."
        actions={
          data && (
            <span className="text-xs text-muted-foreground">
              {data.sampled_at ? `Updated ${agoLabel(data.sampled_at)}` : "Starting up"}
            </span>
          )
        }
      />

      {oldManager && (
        <LiveDataErrorNotice message="This device's system manager is older than the Military page. Install the latest update on the Updates page to use it." />
      )}
      {!oldManager && query.isError && !demo && <LiveDataErrorNotice onRetry={() => query.refetch()} />}

      {!apiAvailable && !demo ? (
        <EmptyState icon={Shield} title="Not connected" description="Connect to an Airwaves OS device to see the military traffic it hears." />
      ) : !data ? (
        oldManager ? null : (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading
          </div>
        )
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile
              label="Military aircraft now"
              value={data.aircraft.length}
              icon={Plane}
              hint={data.aircraft_source ? "In range of your radios" : "No aircraft decoder running"}
            />
            <StatTile
              label="Flying orbits"
              value={activeOrbits.length}
              icon={OrbitIcon}
              hint={`${data.orbits.length} in the last 24 hours`}
              tone={activeOrbits.length ? "warn" : "default"}
            />
            <StatTile
              label="Naval vessels"
              value={data.ais_source ? data.vessels.length : "None"}
              icon={Anchor}
              hint={data.ais_source ? "Sending AIS type 35" : "No AIS heard; add an AIS radio"}
            />
            <StatTile label="Heard in the last 24 hours" value={seenAircraft + seenVessels} icon={History} hint={`${seenAircraft} aircraft, ${seenVessels} vessels`} />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={roleFilter === "all" ? "default" : "outline"} className="h-8 rounded-full" onClick={() => setRoleFilter("all")}>
              All <span className="ml-1 tabular-nums opacity-70">{data.aircraft.length}</span>
            </Button>
            {ROLES.filter((r) => roleCounts.get(r.role)).map((r) => (
              <Tooltip key={r.role}>
                <TooltipTrigger asChild>
                  <Button
                    size="sm"
                    variant={roleFilter === r.role ? "default" : "outline"}
                    className="h-8 gap-1.5 rounded-full"
                    onClick={() => setRoleFilter(roleFilter === r.role ? "all" : r.role)}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />
                    {r.label} <span className="tabular-nums opacity-70">{roleCounts.get(r.role)}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{r.hint}</TooltipContent>
              </Tooltip>
            ))}
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
            <Card className="relative h-[560px] overflow-hidden py-0">
              <MilitaryMap data={data} aircraft={aircraft} orbits={orbits} selected={selected} onSelect={selectFromMap} focus={focus} />
              <div className="pointer-events-none absolute left-3 top-3 z-[500] flex flex-wrap gap-1.5">
                {activeOrbits.slice(0, 3).map((o) => (
                  <span key={`${o.id}-${o.started}`} className="rounded-full border bg-background/90 px-2.5 py-1 text-xs font-medium shadow-sm backdrop-blur">
                    <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: roleInfo(o.role).color }} />
                    {o.callsign} {o.kind === "holding" ? "holding" : `in ${o.shape === "racetrack" ? "a racetrack" : "a circle"}`}
                  </span>
                ))}
              </div>
            </Card>

            <div className="space-y-4">
              <SelectedDetails data={data} selected={selected} />
              <Card className="gap-0 py-0">
                <CardHeader className="px-5 pb-2 pt-5">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Radar className="h-4 w-4" /> Up now
                  </CardTitle>
                </CardHeader>
                <CardContent className="max-h-[420px] overflow-y-auto px-2 pb-3">
                  {aircraft.length === 0 && data.vessels.length === 0 ? (
                    <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                      {data.aircraft_source
                        ? "Nothing military in range right now. Sightings stay listed below for a day."
                        : "Run an ADS-B decoder, such as readsb, Ultrafeeder or xng, to hear aircraft."}
                    </p>
                  ) : (
                    <div className="space-y-0.5">
                      {aircraft.map((a) => (
                        <AircraftRow key={a.id} a={a} selected={selected?.id === a.id} onClick={() => selectAircraft(a)} />
                      ))}
                      {roleFilter === "all" &&
                        data.vessels.map((v) => (
                          <button
                            key={v.mmsi}
                            type="button"
                            onClick={() => {
                              setSelected({ kind: "vessel", id: v.mmsi });
                              setFocus([[v.lat, v.lng]]);
                            }}
                            className={cn(
                              "w-full rounded-lg border px-3 py-2.5 text-left transition-colors",
                              selected?.id === v.mmsi ? "border-primary/60 bg-primary/5" : "border-transparent hover:bg-muted/60",
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="truncate text-sm font-semibold">{v.name}</span>
                                <span
                                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                                  style={{ borderColor: `${NAVAL_COLOR}55`, background: `${NAVAL_COLOR}18`, color: NAVAL_COLOR }}
                                >
                                  <Anchor className="h-3 w-3" /> Naval
                                </span>
                              </div>
                              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                                {v.distance_nm != null ? `${Math.round(v.distance_nm)} NM` : ""}
                              </span>
                            </div>
                            <div className="mt-1 text-xs text-muted-foreground">
                              {[v.country, `${v.speed.toFixed(1)} kn`, v.length ? `${Math.round(v.length)} m` : null].filter(Boolean).join(" · ")}
                            </div>
                          </button>
                        ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <OrbitIcon className="h-4 w-4" /> Orbits in the last 24 hours
              </CardTitle>
              <CardDescription>
                Tankers, surveillance aircraft and drones fly circles and racetracks over one area for hours. A lap is a full turn within 90 minutes;
                small, quick patterns are holding.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.orbits.length === 0 ? (
                <p className="text-sm text-muted-foreground">No orbits yet today.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Aircraft</TableHead>
                      <TableHead>Pattern</TableHead>
                      <TableHead className="text-right">Size</TableHead>
                      <TableHead className="text-right">Altitude</TableHead>
                      <TableHead>When</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.orbits.map((o) => (
                      <TableRow
                        key={`${o.id}-${o.started}`}
                        className="cursor-pointer"
                        onClick={() => selectOrbit(o)}
                      >
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              className="rounded font-mono font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              aria-label={`Show ${o.callsign}'s orbit on the map`}
                              onClick={(e) => {
                                e.stopPropagation();
                                selectOrbit(o);
                              }}
                            >
                              {o.callsign}
                            </button>
                            <RoleChip role={o.role} />
                          </div>
                          <div className="text-xs text-muted-foreground">{o.aircraft_type ?? "Unknown type"}</div>
                        </TableCell>
                        <TableCell>
                          {orbitSummary(o)}
                          <div className="text-xs text-muted-foreground">{o.direction === "right" ? "Right turns" : "Left turns"}, axis {o.axis_bearing}°</div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {o.length_nm} × {o.width_nm} NM
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {o.altitude_median != null ? formatAltitude(o.altitude_median, unit) : "Unknown"}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {clockTime(o.started)} to {clockTime(o.ended)}
                          <div className="text-xs text-muted-foreground">{durationLabel(o.duration_minutes)}</div>
                        </TableCell>
                        <TableCell className="text-right">
                          {o.active ? (
                            <Badge className="border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-400" variant="outline">
                              Flying now
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">{agoLabel(o.ended)}</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <History className="h-4 w-4" /> Heard in the last 24 hours
                </CardTitle>
                <CardDescription>Kept on this device for a day. A restart of the system manager starts the list over.</CardDescription>
              </CardHeader>
              <CardContent>
                {data.recent.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nothing yet.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Callsign</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Why listed</TableHead>
                        <TableHead className="text-right">Closest</TableHead>
                        <TableHead className="text-right">Highest</TableHead>
                        <TableHead>Heard</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.recent.slice(0, 100).map((r) => (
                        <TableRow key={`${r.kind}-${r.id}`}>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <span className={cn("font-semibold", r.kind === "aircraft" && "font-mono")}>{r.callsign}</span>
                              {r.current && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="In range now" />}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {r.callsigns.length > 1 ? `Also ${r.callsigns.filter((c) => c !== r.callsign).join(", ")}` : r.country ?? ""}
                            </div>
                          </TableCell>
                          <TableCell>
                            {r.kind === "vessel" ? (
                              <span className="inline-flex items-center gap-1 text-sm">
                                <Anchor className="h-3.5 w-3.5" /> Naval vessel
                              </span>
                            ) : (
                              <div className="flex items-center gap-2">
                                <span className="text-sm">{r.aircraft_type ?? "Unknown"}</span>
                                {r.role && <RoleChip role={r.role} />}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {r.kind === "vessel" ? "AIS type 35" : r.reason ? REASONS[r.reason].label : ""}
                            {r.orbits > 0 && (
                              <span className="ml-2 inline-flex items-center gap-1 text-foreground">
                                <OrbitIcon className="h-3 w-3" /> {r.orbits}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{r.closest_nm != null ? `${Math.round(r.closest_nm)} NM` : ""}</TableCell>
                          <TableCell className="text-right tabular-nums">{r.max_altitude != null ? formatAltitude(r.max_altitude, unit) : ""}</TableCell>
                          <TableCell className="whitespace-nowrap tabular-nums">
                            {clockTime(r.first_seen)} to {clockTime(r.last_seen)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <div className="space-y-4">
              <WatchList entries={data.watchlist} demo={demo} apiAvailable={apiAvailable} />
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Crosshair className="h-4 w-4" /> How aircraft are picked
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm text-muted-foreground">
                  {Object.values(REASONS).map((r) => (
                    <p key={r.label}>
                      <span className="font-medium text-foreground">{r.label}.</span> {r.hint}
                    </p>
                  ))}
                  <p>
                    <span className="font-medium text-foreground">Naval vessels.</span> Ships whose AIS reports say military operations (type 35). Many warships
                    turn AIS off, so this shows only the ones that choose to be seen.
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
