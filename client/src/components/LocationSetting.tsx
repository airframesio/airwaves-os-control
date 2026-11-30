// Settings: where the antenna is, and how much of that other networks see.
//
// The device keeps the exact position for its own decoders and maps. What
// leaves it is chosen per destination (manager src/location.rs):
// - Airframes (station map and ATC audio feed): precise, approximate or hidden.
// - Feeder apps for other networks: precise or approximate. MLAT needs it
//   precise, so that choice is locked while an app with MLAT on uses it.

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Circle } from "react-leaflet";
import {
  AlertTriangle, CheckCircle2, Crosshair, EyeOff, Info, Loader2, MapPin, Mountain, Radar, Save, Shuffle,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import StationLocationPicker, { parseCoordinate, type PickMeta } from "@/components/StationLocationPicker";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { demoModeEnabled } from "@/lib/demoMode";
import {
  locationApi,
  type LocationSharing,
  type ShareLevel,
  type StationLocation,
} from "@/lib/api";
import {
  APPROX_KM_CHOICES,
  MLAT_MAX_ACCURACY_M,
  accuracyLabel,
  formatCoord,
  groundElevation,
  preciseEnoughForMlat,
  sharedPreview,
  sourceLabel,
} from "@/lib/location";

const DEFAULT_SHARING: LocationSharing = { airframes: "precise", feeders: "precise", approx_km: 5 };

/** Sample station for the demo build, which has no device behind it. */
const DEMO_LOCATION: StationLocation = {
  set: true,
  latitude: 47.6205,
  longitude: -122.3493,
  altitude_m: 112,
  source: "map",
  accuracy_m: null,
  sharing: { airframes: "approximate", feeders: "precise", approx_km: 5 },
  shared: {
    airframes: { level: "approximate", latitude: 47.6253, longitude: -122.3326 },
    feeders: { level: "precise", latitude: 47.6205, longitude: -122.3493 },
  },
  mlat: { apps: [], problems: [], max_accuracy_m: MLAT_MAX_ACCURACY_M },
};

interface Draft {
  latitude: string;
  longitude: string;
  altitude: string;
  meta: PickMeta;
  sharing: LocationSharing;
}

function draftFrom(loc: StationLocation | undefined): Draft {
  return {
    latitude: loc?.set && loc.latitude != null ? String(loc.latitude) : "",
    longitude: loc?.set && loc.longitude != null ? String(loc.longitude) : "",
    altitude: loc && loc.altitude_m !== 0 ? String(loc.altitude_m) : "",
    meta: { source: loc?.source || "manual", accuracy_m: loc?.accuracy_m ?? null } as PickMeta,
    sharing: loc?.sharing ?? DEFAULT_SHARING,
  };
}

interface LevelOption {
  level: ShareLevel;
  title: string;
  icon: typeof Crosshair;
  text: string;
}

function LevelPicker({
  name,
  value,
  options,
  onChange,
  locked,
}: {
  name: string;
  value: ShareLevel;
  options: LevelOption[];
  onChange: (level: ShareLevel) => void;
  /** Levels that cannot be chosen, with the reason. */
  locked?: Partial<Record<ShareLevel, string>>;
}) {
  return (
    <div role="radiogroup" aria-label={name} className={cn("grid gap-2", options.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
      {options.map((o) => {
        const selected = value === o.level;
        const why = locked?.[o.level];
        return (
          <button
            key={o.level}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={!!why}
            title={why}
            onClick={() => onChange(o.level)}
            data-testid={`${name}-${o.level}`}
            className={cn(
              "flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected ? "border-primary bg-primary/[0.06] ring-1 ring-primary/40" : "border-border/70 hover:bg-muted/50",
              why && "cursor-not-allowed opacity-50 hover:bg-transparent",
            )}
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <o.icon className={cn("h-4 w-4", selected ? "text-primary" : "text-muted-foreground")} />
              {o.title}
            </span>
            <span className="text-xs leading-snug text-muted-foreground">{why ?? o.text}</span>
          </button>
        );
      })}
    </div>
  );
}

export default function LocationSetting({ apiAvailable }: { apiAvailable: boolean }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: live, isLoading } = useQuery<StationLocation>({
    queryKey: ["location"],
    queryFn: locationApi.get,
    enabled: apiAvailable,
    retry: 1,
  });
  const demo = !apiAvailable && demoModeEnabled;
  const loc = live ?? (demo ? DEMO_LOCATION : undefined);

  const [draft, setDraft] = useState<Draft>(() => draftFrom(loc));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [elevating, setElevating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Follow the device until the person starts editing.
  useEffect(() => {
    if (!dirty) setDraft(draftFrom(loc));
  }, [loc, dirty]);

  // Settings links here as /settings#location.
  useEffect(() => {
    if (window.location.hash === "#location") {
      document.getElementById("location")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  const edit = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
    setError(null);
  };
  const setSharing = (patch: Partial<LocationSharing>) => edit({ sharing: { ...draft.sharing, ...patch } });

  const lat = parseCoordinate(draft.latitude, 90);
  const lon = parseCoordinate(draft.longitude, 180);
  const hasPosition = lat !== null && lon !== null && !(lat === 0 && lon === 0);
  const coordsInvalid = (draft.latitude !== "" && lat === null) || (draft.longitude !== "" && lon === null);
  const altitude = draft.altitude.trim() === "" ? 0 : Number(draft.altitude);
  const altitudeInvalid = !Number.isFinite(altitude) || altitude < -500 || altitude > 9000;

  const mlatApps = loc?.mlat.apps ?? [];
  // The manager checks this too; showing it first saves a refused save.
  const mlatProblems = useMemo(() => {
    if (mlatApps.length === 0) return [];
    const out: string[] = [];
    if (!hasPosition) return ["Set the antenna's location."];
    if (!preciseEnoughForMlat(draft.meta.source, draft.meta.accuracy_m)) {
      out.push(
        draft.meta.source === "ip"
          ? "A location from the internet address is only accurate to a town. Drag the marker onto the antenna or type its coordinates."
          : `This location is only accurate to ${accuracyLabel(draft.meta.accuracy_m)}. Place the antenna on the map or type its coordinates.`,
      );
    }
    if (altitude === 0) out.push("Set the antenna's altitude above sea level.");
    if (draft.sharing.feeders !== "precise") out.push("Feeder apps must get the exact position.");
    return out;
  }, [mlatApps.length, hasPosition, draft, altitude]);

  const airframesPreview = hasPosition ? sharedPreview(lat!, lon!, draft.sharing.airframes, draft.sharing.approx_km) : null;
  const feederPreview = hasPosition ? sharedPreview(lat!, lon!, draft.sharing.feeders, draft.sharing.approx_km) : null;
  const anyApproximate = draft.sharing.airframes === "approximate" || draft.sharing.feeders === "approximate";

  const canSave = apiAvailable && dirty && !saving && !coordsInvalid && !altitudeInvalid && mlatProblems.length === 0;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const body = {
        ...(hasPosition
          ? { latitude: lat!, longitude: lon!, source: draft.meta.source, accuracy_m: draft.meta.accuracy_m }
          : { latitude: 0, longitude: 0, source: draft.meta.source, accuracy_m: null }),
        altitude_m: altitude,
        sharing: draft.sharing,
      };
      const next = await locationApi.update(body);
      queryClient.setQueryData(["location"], next);
      await queryClient.invalidateQueries({ queryKey: ["config"] });
      setDirty(false);
      const restarting = next.restarting ?? [];
      toast({
        title: "Location saved",
        description: restarting.length
          ? `Restarting ${restarting.join(", ")} with the new position.`
          : "Nothing needed restarting.",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const lookUpElevation = async () => {
    if (!hasPosition) return;
    setElevating(true);
    const e = await groundElevation(lat!, lon!);
    setElevating(false);
    if (e == null) {
      toast({ title: "Elevation lookup failed", description: "Type the altitude instead.", variant: "destructive" });
      return;
    }
    edit({ altitude: String(Math.round(e)) });
    toast({ title: `Ground elevation ${Math.round(e)} m`, description: "Add the antenna's height above the ground." });
  };

  const approxText = `Within about ${draft.sharing.approx_km} km. The exact position never leaves this device.`;

  return (
    <Card id="location" className="scroll-mt-6 bg-card/50 backdrop-blur-sm border-border/50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MapPin className="w-5 h-5 text-primary" /> Location
        </CardTitle>
        <CardDescription>
          Where the antenna is. Decoders and maps on this device use the exact position; you choose how much other
          networks see.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {!apiAvailable && !demo ? (
          <p className="text-sm text-muted-foreground">Connect to a device to set its location.</p>
        ) : isLoading && !loc ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : (
          <>
            <StationLocationPicker
              latitude={draft.latitude}
              longitude={draft.longitude}
              onChange={(la, lo, meta) => edit({ latitude: la, longitude: lo, meta })}
              detectFromInternet={apiAvailable ? locationApi.detect : undefined}
              mapClassName="h-64 sm:h-72"
            >
              {airframesPreview && draft.sharing.airframes === "approximate" && (
                <Circle
                  center={airframesPreview}
                  radius={(draft.sharing.approx_km * 1000) / 2}
                  pathOptions={{ color: "#f59e0b", weight: 1.5, dashArray: "4 4", fillOpacity: 0.08 }}
                />
              )}
              {hasPosition && draft.meta.accuracy_m != null && draft.meta.accuracy_m > 50 && (
                <Circle
                  center={[lat!, lon!]}
                  radius={Math.min(draft.meta.accuracy_m, 50_000)}
                  pathOptions={{ color: "#8b5cf6", weight: 1, fillOpacity: 0.06 }}
                />
              )}
            </StationLocationPicker>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="loc-lat">Latitude</Label>
                <Input
                  id="loc-lat"
                  inputMode="decimal"
                  placeholder="47.62050"
                  className="font-mono"
                  value={draft.latitude}
                  onChange={(e) => edit({ latitude: e.target.value, meta: { source: "manual", accuracy_m: null } })}
                  aria-invalid={draft.latitude !== "" && lat === null}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="loc-lon">Longitude</Label>
                <Input
                  id="loc-lon"
                  inputMode="decimal"
                  placeholder="-122.34930"
                  className="font-mono"
                  value={draft.longitude}
                  onChange={(e) => edit({ longitude: e.target.value, meta: { source: "manual", accuracy_m: null } })}
                  aria-invalid={draft.longitude !== "" && lon === null}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="loc-alt">Altitude (m above sea level)</Label>
                <div className="flex gap-2">
                  <Input
                    id="loc-alt"
                    inputMode="decimal"
                    placeholder="112"
                    className="font-mono"
                    value={draft.altitude}
                    onChange={(e) => edit({ altitude: e.target.value })}
                    aria-invalid={altitudeInvalid}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    onClick={() => void lookUpElevation()}
                    disabled={!hasPosition || elevating}
                    title="Use the ground elevation here"
                    aria-label="Use the ground elevation here"
                  >
                    {elevating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mountain className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            </div>
            <p className="-mt-3 text-xs text-muted-foreground" data-testid="location-source">
              {coordsInvalid
                ? "Latitude must be between -90 and 90 and longitude between -180 and 180."
                : hasPosition
                  ? [sourceLabel(draft.meta.source), accuracyLabel(draft.meta.accuracy_m)].filter(Boolean).join(" · ") +
                    ". Altitude is the antenna's height above sea level; the mountain button fills in the ground elevation."
                  : "No location yet. Use one of the buttons above, search, click the map or type the coordinates."}
            </p>

            <Separator />

            <div className="space-y-5">
              <div>
                <h3 className="text-base font-medium">What other networks see</h3>
                <p className="text-sm text-muted-foreground">
                  Apps on this device (xng, readsb, the maps here) always use the exact position.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Label className="text-sm">Airframes</Label>
                  <span className="text-xs text-muted-foreground">Station map and ATC audio feed</span>
                </div>
                <LevelPicker
                  name="share-airframes"
                  value={draft.sharing.airframes}
                  onChange={(airframes) => setSharing({ airframes })}
                  options={[
                    { level: "precise", title: "Precise", icon: Crosshair, text: "Your station is shown where the antenna is." },
                    { level: "approximate", title: "Approximate", icon: Shuffle, text: approxText },
                    {
                      level: "hidden",
                      title: "Hidden",
                      icon: EyeOff,
                      text: "No position is sent. Airframes places the station roughly from its internet address.",
                    },
                  ]}
                />
                <p className="text-xs text-muted-foreground" data-testid="share-airframes-preview">
                  {airframesPreview
                    ? `Airframes gets ${formatCoord(airframesPreview[0], 4)}, ${formatCoord(airframesPreview[1], 4)}${draft.sharing.airframes === "approximate" ? " (the middle of the dashed circle)" : ""}.`
                    : hasPosition
                      ? "Airframes gets no position from this device."
                      : "Nothing to share until a location is set."}
                  {draft.sharing.airframes !== "precise" &&
                    " Live ATC audio is still placed to within about " +
                      (draft.sharing.airframes === "hidden" ? "100 km" : `${Math.max(1, draft.sharing.approx_km)} km`) +
                      " so listeners can find nearby frequencies."}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Label className="text-sm">Feeder apps</Label>
                  <span className="text-xs text-muted-foreground">ADS-B and other networks you feed from the App catalog</span>
                </div>
                <LevelPicker
                  name="share-feeders"
                  value={draft.sharing.feeders}
                  onChange={(feeders) => setSharing({ feeders })}
                  locked={
                    mlatApps.length > 0
                      ? { approximate: `MLAT is on in ${mlatApps.map((a) => a.name).join(", ")}, which needs the exact position.` }
                      : undefined
                  }
                  options={[
                    { level: "precise", title: "Precise", icon: Crosshair, text: "Needed for MLAT. Apps get the position and altitude." },
                    { level: "approximate", title: "Approximate", icon: Shuffle, text: `Within about ${draft.sharing.approx_km} km, without altitude. MLAT can't be used.` },
                  ]}
                />
                {feederPreview && draft.sharing.feeders === "approximate" && (
                  <p className="text-xs text-muted-foreground">
                    Feeder apps get {formatCoord(feederPreview[0], 4)}, {formatCoord(feederPreview[1], 4)} and no altitude.
                    A position typed into an app's own settings is used as is.
                  </p>
                )}
              </div>

              {anyApproximate && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <Label htmlFor="approx-km" className="text-sm">Approximate to</Label>
                    <p className="text-xs text-muted-foreground">
                      The position is moved to the middle of a square this wide. It is the same every time, so it can't be averaged out.
                    </p>
                  </div>
                  <Select value={String(draft.sharing.approx_km)} onValueChange={(v) => setSharing({ approx_km: Number(v) })}>
                    <SelectTrigger id="approx-km" className="w-[140px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {APPROX_KM_CHOICES.map((km) => (
                        <SelectItem key={km} value={String(km)}>
                          {km} km
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div
                className={cn(
                  "flex gap-3 rounded-xl border p-4 text-sm",
                  mlatApps.length === 0
                    ? "border-border/70 bg-muted/30"
                    : mlatProblems.length
                      ? "border-amber-500/40 bg-amber-500/10"
                      : "border-emerald-500/30 bg-emerald-500/[0.06]",
                )}
                data-testid="mlat-notice"
              >
                {mlatApps.length === 0 ? (
                  <Radar className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                ) : mlatProblems.length ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                )}
                <div className="space-y-1">
                  <div className="font-medium">
                    {mlatApps.length === 0
                      ? "MLAT needs the exact position"
                      : mlatProblems.length
                        ? `MLAT is on in ${mlatApps.map((a) => a.name).join(", ")}: this location can't be saved`
                        : `Ready for MLAT in ${mlatApps.map((a) => a.name).join(", ")}`}
                  </div>
                  <p className="text-muted-foreground">
                    MLAT (multilateration) finds aircraft that don't broadcast a position by comparing when the same signal
                    reached several receivers. A receiver placed even a few hundred meters off puts those aircraft in the
                    wrong place for everyone, so ADS-B networks need the antenna's exact position and altitude, to within{" "}
                    {MLAT_MAX_ACCURACY_M} m. While an app has MLAT on, feeder apps get the precise position and a rough
                    location can't be saved. Airframes sharing is separate and can stay approximate or hidden.
                  </p>
                  {mlatProblems.length > 0 && (
                    <ul className="list-disc space-y-0.5 pl-4 text-amber-800 dark:text-amber-200">
                      {mlatProblems.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>

            {error && (
              <div role="alert" className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              {dirty && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setDirty(false);
                    setError(null);
                    setDraft(draftFrom(loc));
                  }}
                  disabled={saving}
                >
                  Discard
                </Button>
              )}
              <Button onClick={() => void save()} disabled={!canSave} data-testid="save-location">
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                Save location
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
