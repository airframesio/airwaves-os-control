import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Activity,
  AlertTriangle,
  CloudUpload,
  ExternalLink,
  Loader2,
  MapPin,
  Radio,
  Settings2,
  Wind,
} from "lucide-react";
import { PageHeader, StatTile } from "@/components/PageHeader";
import { EmptyState, LiveDataErrorNotice } from "@/components/DataStates";
import { useToast } from "@/hooks/use-toast";
import { useApiStatus } from "@/hooks/useApiStatus";
import { useAppCatalog, useAutoRxStatus, useConfig, useUpdateAppConfig } from "@/hooks/useAirwavesApi";
import { cn } from "@/lib/utils";
import { isNotFound, type AutoRxStatus, type Vehicle } from "@/lib/api";
import { useStationLocation } from "@/components/planewatch/PlaneWatchParts";
import { recordedEnv } from "@/components/planewatch/planeWatchModel";
import AutoRxInstallWizard from "@/components/autorx/AutoRxInstallWizard";
import SondeDetails, { AltitudeProfile } from "@/components/autorx/SondeDetails";
import { AUTORX_ID, PHASE_LABELS, predictionOf, timeOf } from "@/components/autorx/autoRxModel";

const WEB_SITE = `/sites/${AUTORX_ID}/autorx-web`;

const ago = (iso?: string) => {
  if (!iso) return null;
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (!Number.isFinite(s)) return null;
  if (s < 60) return `${Math.max(0, s)} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
};

function stateNotice(s: AutoRxStatus): { tone: "bad" | "warn"; text: string } | null {
  if (s.state && s.state !== "running")
    return { tone: "bad", text: `auto_rx is ${s.state}. Start it from My apps.` };
  if (!s.reachable)
    return {
      tone: "warn",
      text: s.error ?? "auto_rx is starting. Its web interface hasn't answered yet.",
    };
  return null;
}

function SondeRow({
  v,
  selected,
  onSelect,
}: {
  v: Vehicle;
  selected: boolean;
  onSelect: () => void;
}) {
  const d = v.details ?? {};
  const phase = typeof d.phase === "string" ? PHASE_LABELS[d.phase] ?? d.phase : null;
  const altM = typeof d.altitude_m === "number" ? d.altitude_m : null;
  const pred = predictionOf(d);
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors",
        selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border/70 hover:bg-muted/40",
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="whitespace-nowrap font-mono text-sm font-semibold">{v.callsign}</span>
          {v.subtype && <Badge variant="secondary">{v.subtype}</Badge>}
          {phase && <span className="text-xs text-muted-foreground">{phase}</span>}
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">
          {altM != null ? `${Math.round(altM).toLocaleString()} m` : "No altitude"}
          {typeof d.frequency === "string" || typeof d.frequency === "number" ? ` · ${d.frequency} MHz` : ""}
          {pred?.landing_time ? ` · lands ${timeOf(pred.landing_time)}` : ""}
        </div>
      </div>
      <span className="text-xs text-muted-foreground">{ago(d.last_heard as string | undefined)}</span>
    </button>
  );
}

export default function Radiosondes() {
  const apiAvailable = useApiStatus();
  const { toast } = useToast();
  const status = useAutoRxStatus(apiAvailable);
  const { data: config, isSuccess: configLoaded } = useConfig();
  const { data: catalog } = useAppCatalog();
  const locQuery = useStationLocation(apiAvailable);
  const loc = locQuery.data;
  const station = loc?.set && loc.latitude != null && loc.longitude != null ? { lat: loc.latitude, lng: loc.longitude } : null;
  const update = useUpdateAppConfig();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const app = catalog?.find((a) => a.id === AUTORX_ID);
  const recorded = useMemo(() => recordedEnv(config?.apps, AUTORX_ID), [config?.apps]);
  const s = status.data;
  const sondes = s?.sondes ?? [];
  const selected = sondes.find((v) => v.id === selectedId) ?? sondes[0] ?? null;
  const notice = s ? stateNotice(s) : null;
  const oldManager = isNotFound(status.error);

  const save = (env: Record<string, string>) =>
    update.mutate(
      { appId: AUTORX_ID, env },
      {
        onSuccess: () => {
          setEditing(false);
          toast({ title: "auto_rx restarted with the new settings" });
          status.refetch();
        },
        onError: (e) =>
          toast({ title: "Couldn't apply the settings", description: String(e), variant: "destructive" }),
      },
    );

  const header = (
    <PageHeader
      title="Radiosondes"
      description="Weather balloons radiosonde_auto_rx hears, with their telemetry and predicted landing."
      badge={s?.version ? <Badge variant="outline">auto_rx {s.version}</Badge> : undefined}
      actions={
        s?.installed ? (
          <>
            <Button variant="outline" asChild>
              <Link href="/map">
                <MapPin className="mr-2 h-4 w-4" /> Show on map
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={WEB_SITE}>
                <ExternalLink className="mr-2 h-4 w-4" /> auto_rx page
              </Link>
            </Button>
            {/* The wizard starts from the installed settings, so wait for them. */}
            <Button onClick={() => setEditing(true)} disabled={!app || !configLoaded}>
              <Settings2 className="mr-2 h-4 w-4" /> Settings
            </Button>
          </>
        ) : undefined
      }
    />
  );

  if (!apiAvailable) {
    return (
      <div className="space-y-6">
        {header}
        <EmptyState icon={Wind} title="No device connected" description="Radiosondes shows what auto_rx hears on an Airwaves device." />
      </div>
    );
  }
  if (status.isLoading) {
    return (
      <div className="space-y-6">
        {header}
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Asking auto_rx…
        </div>
      </div>
    );
  }
  if (oldManager || (s && !s.installed)) {
    return (
      <div className="space-y-6">
        {header}
        <EmptyState
          icon={Wind}
          title={oldManager ? "Update Airwaves OS first" : "radiosonde_auto_rx isn't installed"}
          description={
            oldManager
              ? "This device's manager is too old for this page. Install the latest update."
              : "Install it from the App Store to track weather balloons."
          }
          action={
            <Button asChild variant="outline">
              <Link href={oldManager ? "/updates" : `/store/${AUTORX_ID}`}>{oldManager ? "Updates" : "Open in App Store"}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const decoding = s?.radios.filter((r) => r.task === "decoding").length ?? 0;
  const scanning = s?.radios.filter((r) => r.task === "scanning").length ?? 0;
  const idle = (s?.radios.length ?? 0) - decoding - scanning;
  const uploads = [s?.settings.sondehub && "SondeHub", s?.settings.aprs && `APRS (${s.settings.aprs_server})`].filter(Boolean);

  return (
    <div className="space-y-6">
      {header}
      {status.isError && <LiveDataErrorNotice message="Couldn't reach the manager." onRetry={() => status.refetch()} />}
      {notice && (
        <div
          className={cn(
            "flex items-center gap-2 rounded-lg border px-4 py-3 text-sm",
            notice.tone === "bad"
              ? "border-destructive/30 bg-destructive/10 text-destructive"
              : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
          )}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" /> {notice.text}
        </div>
      )}

      {s && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile label="Sondes" value={sondes.length} icon={Wind} hint="Heard in the last hours" />
            <StatTile
              label="Radios"
              value={s.radios.length}
              icon={Radio}
              hint={
                s.radios.length
                  ? [`${decoding} decoding`, `${scanning} scanning`, idle ? `${idle} idle` : ""].filter(Boolean).join(", ")
                  : "None reported yet"
              }
            />
            <StatTile label="Frames" value={s.frames.length} icon={Activity} hint="Recent, newest below" />
            <StatTile
              label="Uploads"
              value={uploads.length ? uploads.length : "Off"}
              icon={CloudUpload}
              hint={uploads.length ? uploads.join(", ") : "SondeHub and APRS uploads are off"}
            />
          </div>

          {s.xng_decodes_sondes && (
            <p className="text-sm text-muted-foreground">
              xng decodes sondes on this device too.{" "}
              {s.also_heard_by_xng > 0
                ? `${s.also_heard_by_xng === 1 ? "One of these sondes is" : `${s.also_heard_by_xng} of these sondes are`} heard by both; the Map shows each once.`
                : "A sonde both hear shows once on the Map."}
            </p>
          )}

          <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Sondes</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {sondes.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    No sondes yet. Launches are usually around 00:00 and 12:00 UTC.
                  </p>
                ) : (
                  sondes.map((v) => (
                    <SondeRow key={v.id} v={v} selected={selected?.id === v.id} onSelect={() => setSelectedId(v.id)} />
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  {selected ? (
                    <>
                      <span className="font-mono">{selected.callsign}</span>
                      {selected.subtype && <Badge variant="secondary">{selected.subtype}</Badge>}
                    </>
                  ) : (
                    "Sonde"
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {selected ? (
                  <div className="grid gap-6 xl:grid-cols-2">
                    <SondeDetails details={selected.details ?? {}} station={station} hideProfile />
                    <AltitudeProfile details={selected.details ?? {}} className="h-56" />
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Pick a sonde to see its telemetry and prediction.</p>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Radios</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {s.radios.length === 0 ? (
                  <p className="text-muted-foreground">auto_rx hasn't reported its radios yet.</p>
                ) : (
                  s.radios.map((r) => (
                    <div key={r.sdr} className="flex items-center justify-between rounded-lg border border-border/60 px-3 py-2.5">
                      <span className="font-mono">{r.sdr}</span>
                      <span className="text-muted-foreground">
                        {r.task === "decoding"
                          ? `Decoding ${r.sonde_type ?? ""} ${r.freq_mhz ? `${r.freq_mhz.toFixed(3)} MHz` : ""}`
                          : r.task === "scanning"
                            ? "Scanning"
                            : "Idle"}
                      </span>
                    </div>
                  ))
                )}
                <dl className="space-y-1.5 pt-3 text-xs text-muted-foreground">
                  <div className="flex justify-between gap-3">
                    <dt>Scan range</dt>
                    <dd>
                      {s.settings.only_scan
                        ? `Only ${s.settings.only_scan}`
                        : s.settings.scan_min_mhz != null
                          ? `${s.settings.scan_min_mhz}-${s.settings.scan_max_mhz} MHz`
                          : "-"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>Station</dt>
                    <dd>{s.settings.callsign || "-"}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>Position with uploads</dt>
                    <dd>{s.settings.position_shared}</dd>
                  </div>
                  {s.settings.summary_target && (
                    <div className="flex justify-between gap-3">
                      <dt>ChaseMapper / OziMux</dt>
                      <dd>{s.settings.summary_target}</dd>
                    </div>
                  )}
                  {s.settings.rotator && (
                    <div className="flex justify-between gap-3">
                      <dt>Rotator</dt>
                      <dd>{s.settings.rotator}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <dt>E-mail alerts</dt>
                    <dd>{s.settings.email ? "On" : "Off"}</dd>
                  </div>
                </dl>
                {s.sondehub_error && <p className="pt-2 text-xs text-amber-600 dark:text-amber-400">SondeHub: {s.sondehub_error}</p>}
                {s.latest_version && s.version && s.latest_version !== s.version && (
                  <p className="pt-2 text-xs text-muted-foreground">auto_rx {s.latest_version} is out; the catalog moves to it once it's checked.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Recent frames</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                {s.frames.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Frames show here as auto_rx decodes them.</p>
                ) : (
                  <table className="w-full min-w-[40rem] text-sm">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="pb-2 font-medium">Time</th>
                        <th className="pb-2 font-medium">Serial</th>
                        <th className="pb-2 font-medium">Frame</th>
                        <th className="pb-2 text-right font-medium">Altitude</th>
                        <th className="pb-2 text-right font-medium">Climb</th>
                        <th className="pb-2 text-right font-medium">Temp</th>
                        <th className="pb-2 text-right font-medium">Position</th>
                        <th className="pb-2 text-right font-medium">SNR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50 font-mono text-xs">
                      {s.frames.slice(0, 40).map((f) => (
                        <tr key={f.id}>
                          <td className="py-1.5">{new Date(f.time).toLocaleTimeString()}</td>
                          <td>{f.serial}</td>
                          <td>{f.frame}</td>
                          <td className="text-right">{Math.round(f.alt).toLocaleString()} m</td>
                          <td className="text-right">{f.vel_v != null ? `${f.vel_v > 0 ? "+" : ""}${f.vel_v.toFixed(1)}` : "-"}</td>
                          <td className="text-right">{f.temp != null && f.temp > -273 ? `${f.temp.toFixed(1)} °C` : "-"}</td>
                          <td className="text-right">
                            {f.lat.toFixed(4)}, {f.lon.toFixed(4)}
                          </td>
                          <td className="text-right">{f.snr != null ? f.snr.toFixed(1) : "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}

      {app && configLoaded && (
        <AutoRxInstallWizard
          app={app}
          open={editing}
          onOpenChange={setEditing}
          installing={update.isPending}
          initialEnv={recorded}
          confirmLabel="Save and restart"
          onConfirm={(env) => save(env)}
        />
      )}
    </div>
  );
}
