import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Archive,
  BarChart3,
  Bell,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Link2,
  MonitorSmartphone,
  RefreshCw,
  Rss,
  ShieldCheck,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import AirframesAccountCard from "@/components/airframes/AirframesAccountCard";
import RemoteControlCard from "@/components/airframes/RemoteControlCard";
import {
  AIRFRAMES_BILLING_URL,
  airframesAnalyticsUrl,
  airframesApi,
  deviceAnalyticsApi,
  type AirframesDevice,
  type DeviceEntitlements,
} from "@/lib/api";

const PLAN_LABEL: Record<string, string> = {
  free: "Free",
  feeder_pro: "Feeder Pro",
  pro: "Airframes Pro",
  business: "Airframes Business",
  enterprise: "Enterprise",
  custom: "Custom",
};

function bytes(n: number): string {
  if (n >= 1024 ** 3) return `${Math.round(n / 1024 ** 3)} GB`;
  return `${Math.round(n / 1024 ** 2)} MB`;
}

function days(n: number): string {
  if (n >= 365 && n % 365 === 0) return n === 365 ? "1 year" : `${n / 365} years`;
  return n === 1 ? "1 day" : `${n} days`;
}

function ago(iso: string | null | undefined): string {
  if (!iso) return "never";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} minutes ago`;
  if (s < 86400) return `${Math.round(s / 3600)} hours ago`;
  return `${Math.round(s / 86400)} days ago`;
}

interface Feature {
  icon: typeof Cloud;
  title: string;
  on: (e: DeviceEntitlements) => boolean;
  detail: (e: DeviceEntitlements) => string;
  off: string;
  /** Not on devices yet: shown, but marked as coming. */
  soon?: boolean;
  /** Where the feature lives on the device, once it does. */
  href?: string;
}

const FEATURES: Feature[] = [
  {
    icon: Archive,
    title: "Cloud backups",
    href: "/backups",
    on: (e) => e.backups.enabled,
    detail: (e) =>
      `${bytes(e.backups.quotaBytes)} for your account, ${e.backups.maxPerDevice} backups per device, kept ${days(e.backups.retentionDays)}, with ${days(e.backups.logDays)} of logs. Encrypted and compressed on the device.`,
    off: "Encrypted, compressed backups of settings and logs, restorable onto new hardware. Local backup files stay free.",
  },
  {
    icon: MonitorSmartphone,
    title: "Remote control and updates",
    href: "#remote",
    on: (e) => e.remote.enabled,
    detail: (e) =>
      `Open this device from airframes.io, Desktop or Mobile, update it and restart apps from anywhere${e.remote.fleet ? ", and manage several devices at once" : ""}. Turned on here on the device.`,
    off: "Manage and update this device from airframes.io, Desktop or Mobile, with no port forwarding.",
  },
  {
    icon: BarChart3,
    title: "Analytics history",
    on: (e) => e.analytics.historyDays > 0,
    detail: (e) => `Reception, coverage, signal and device health for ${days(e.analytics.historyDays)}, everywhere you use Airframes.`,
    off: "Reception, coverage and signal history beyond the last 24 hours kept on the device.",
  },
  {
    icon: Bell,
    title: "Alerts",
    soon: true,
    on: (e) => e.alerts.all,
    detail: (e) => `Offline, SDR, disk, temperature and feed alerts by push and email${e.alerts.webhooks ? ", plus webhooks" : ""}.`,
    off: "Offline alerts are included. Paid plans add SDR, disk, temperature and feed alerts.",
  },
];

function LinkCard({ data, onRefresh, refreshing }: { data: AirframesDevice; onRefresh: () => void; refreshing: boolean }) {
  const d = data.device;
  const feeds = d?.heartbeat?.feeds ?? [];
  return (
    <Card className="bg-card/50 backdrop-blur-sm border-border/50">
      <CardHeader className="flex flex-col sm:flex-row sm:items-start sm:justify-between space-y-0 gap-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Link2 className="h-4 w-4" /> Linked device
          </CardTitle>
          <CardDescription>What Airframes knows about this device. The web app, Desktop and Mobile show the same.</CardDescription>
        </div>
        <Button variant="ghost" size="sm" className="self-start -ml-3 sm:ml-0" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw className={`mr-2 h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} /> Sync now
        </Button>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {data.error && <p className="text-amber-500">{data.error}. Showing what was last known.</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <div className="text-muted-foreground">Name in your account</div>
            <div className="font-medium" data-testid="device-name">{d?.name ?? "Unknown"}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Status</div>
            <div className="flex items-center gap-2 font-medium">
              <span className={`h-2 w-2 rounded-full ${d?.state === "online" ? "bg-emerald-500" : "bg-muted-foreground"}`} />
              {d?.state === "online"
                ? "Online"
                : d?.lastHeartbeatAt
                  ? "Offline"
                  : "Waiting for the first heartbeat"}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground">Last sync</div>
            <div className="font-medium">{ago(d?.lastHeartbeatAt)}</div>
          </div>
        </div>
        <Link href="/settings#global-dns" className="inline-flex items-center gap-1 text-primary hover:underline">
          Manage global DNS names in Settings
        </Link>
        <div>
          <div className="mb-2 flex items-center gap-2 text-muted-foreground">
            <Rss className="h-3.5 w-3.5" /> Feeds reported to your account
          </div>
          {feeds.length ? (
            <div className="flex flex-wrap gap-2">
              {feeds.map((f, i) => (
                <Badge key={i} variant="outline" className="font-normal">
                  {f.target === "airframes" ? "Airframes" : f.target}
                  {f.ident ? <span className="ml-1 font-mono text-muted-foreground">{f.ident}</span> : null}
                  {f.state === "disabled" ? <span className="ml-1 text-muted-foreground">(off)</span> : null}
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground">No feeds yet. Feeds to any aggregator show here by name, never with their keys.</p>
          )}
        </div>
        {!!data.stations?.length && (
          <div>
            <div className="mb-2 text-muted-foreground">Stations in your account</div>
            <div className="flex flex-wrap gap-2">
              {data.stations.map((s) => (
                <Badge
                  key={s.id}
                  variant="secondary"
                  className={`font-mono font-normal ${d?.station?.id === s.id ? "ring-1 ring-primary" : ""}`}
                >
                  {s.ident}
                  {d?.station?.id === s.id ? <span className="ml-1 font-sans text-muted-foreground">this device</span> : null}
                </Badge>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function PlanCard({ e }: { e: DeviceEntitlements }) {
  return (
    <Card className="bg-card/50 backdrop-blur-sm border-border/50">
      <CardHeader className="flex flex-col sm:flex-row sm:items-start sm:justify-between space-y-0 gap-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Cloud className="h-4 w-4" /> Your plan: {PLAN_LABEL[e.plan] ?? e.plan}
          </CardTitle>
          <CardDescription>
            {e.paid
              ? "These extras are on for this device."
              : "Everything on this device works without a paid plan. Paid plans add these extras."}
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" className="self-start" asChild>
          <a href={AIRFRAMES_BILLING_URL} target="_blank" rel="noreferrer">
            {e.paid ? "Manage plan" : "See plans"} <ExternalLink className="ml-2 h-3.5 w-3.5" />
          </a>
        </Button>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        {FEATURES.map((f) => {
          const on = f.on(e);
          return (
            <div key={f.title} className="rounded-lg border border-border/60 p-3" data-testid={`feature-${f.title}`}>
              <div className="flex items-center gap-2 font-medium">
                <f.icon className="h-4 w-4 text-muted-foreground" />
                {f.title}
                {on ? (
                  <Badge variant="outline" className="ml-auto bg-emerald-500/10 text-emerald-500 border-emerald-500/30">Included</Badge>
                ) : (
                  <Badge variant="outline" className="ml-auto text-muted-foreground">Paid plans</Badge>
                )}
              </div>
              <p className="mt-1.5 text-sm text-muted-foreground">{on ? f.detail(e) : f.off}</p>
              {f.soon && <p className="mt-1 text-xs text-muted-foreground/80">Coming in a later Airwaves OS update.</p>}
              {f.href?.startsWith("#") ? (
                <a
                  href={f.href}
                  onClick={(ev) => {
                    ev.preventDefault();
                    document.getElementById(f.href!.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className="mt-1 inline-block text-xs text-primary hover:underline"
                >
                  Open {f.title.toLowerCase()}
                </a>
              ) : f.href ? (
                <Link href={f.href} className="mt-1 inline-block text-xs text-primary hover:underline">
                  Open {f.title.toLowerCase()}
                </Link>
              ) : null}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

/**
 * Device analytics: what this device sends to Airframes on plans that keep
 * history, with the owner's switch.
 */
function AnalyticsCard({ deviceId }: { deviceId?: string }) {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ["analytics", "status"],
    queryFn: () => deviceAnalyticsApi.status(),
    refetchInterval: 60_000,
    retry: 1,
  });
  const toggle = useMutation({
    mutationFn: (upload: boolean) => deviceAnalyticsApi.setUpload(upload),
    onSuccess: (s) => qc.setQueryData(["analytics", "status"], s),
  });
  const s = status.data;
  if (!s || !s.available) return null;
  const line = !s.upload
    ? "Off. Nothing is sampled or sent."
    : s.last_error
      ? s.last_error
      : s.last_sent_at
        ? `Sending every 5 minutes. Last sent ${ago(s.last_sent_at)}.`
        : "On. The first stats go out within 5 minutes.";
  return (
    <Card className="bg-card/50 backdrop-blur-sm border-border/50" data-testid="analytics-card">
      <CardHeader className="flex flex-row items-start justify-between space-y-0 gap-4">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <BarChart3 className="h-4 w-4" /> Analytics history
          </CardTitle>
          <CardDescription>
            Messages by decoder, signal level, CPU, memory, temperature, SDRs and apps, every 5 minutes, kept for{" "}
            {days(s.history_days)} in your Airframes account. No aircraft, positions or message text.
          </CardDescription>
        </div>
        <Switch
          checked={s.upload}
          disabled={toggle.isPending}
          onCheckedChange={(v) => toggle.mutate(v)}
          aria-label="Send device analytics to Airframes"
        />
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className={s.last_error && s.upload ? "text-amber-500" : "text-muted-foreground"}>
          {line}
          {s.upload && s.queued > 1 && ` ${s.queued} reports waiting to be sent.`}
        </span>
        {deviceId && (
          <Button variant="outline" size="sm" asChild>
            <a href={airframesAnalyticsUrl(deviceId)} target="_blank" rel="noreferrer">
              View history <ExternalLink className="ml-2 h-3.5 w-3.5" />
            </a>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export default function AirframesAccount() {
  const qc = useQueryClient();
  const device = useQuery({
    queryKey: ["airframes", "device"],
    queryFn: () => airframesApi.device(),
    staleTime: 60_000,
    retry: 1,
  });
  // "Sync now" writes into the same cache, so signing out (which
  // invalidates ["airframes"]) always replaces what is shown.
  const sync = useMutation({
    mutationFn: () => airframesApi.device(true),
    onSuccess: (d) => qc.setQueryData(["airframes", "device"], d),
  });
  const data = device.data;

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-10">
      <div>
        <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">
          Airframes account
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Optional. Airwaves OS works fully without an account, and feeds to every aggregator stay exactly as you set them.
          Linking adds sync with your Airframes devices and stations.
        </p>
      </div>

      <AirframesAccountCard description="Sign in once with a code on any phone or computer. This links the device to your account and lets xng feed ATC audio under it. Signing out unlinks the device and stops its account sync and ATC audio. Message feeds to Airframes use your station ID and keep running unless you turn them off." />

      {(device.isError || sync.isError) && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardContent className="flex flex-col gap-3 py-4 text-sm sm:flex-row sm:items-center sm:justify-between">
            <span>
              Could not read this device's link: {String((sync.error ?? device.error) as Error)}.
              {data ? " Showing what was last known." : ""}
            </span>
            <Button variant="outline" size="sm" className="self-start" onClick={() => (data ? sync.mutate() : device.refetch())}>
              <RefreshCw className="mr-2 h-3.5 w-3.5" /> Try again
            </Button>
          </CardContent>
        </Card>
      )}

      {data?.revoked && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardContent className="py-4 text-sm">
            This device was removed from your Airframes account. Sign out and in again to link it.
          </CardContent>
        </Card>
      )}

      {data?.linked && (
        <>
          <LinkCard data={data} onRefresh={() => sync.mutate()} refreshing={sync.isPending} />
          <div id="remote">
            <RemoteControlCard entitlements={data.entitlements} />
          </div>
          {data.entitlements && <PlanCard e={data.entitlements} />}
          {(data.entitlements?.analytics.historyDays ?? 0) > 0 && <AnalyticsCard deviceId={data.device_id ?? data.device?.id} />}
        </>
      )}

      {data && !data.linked && !data.revoked && (
        <Card className="bg-card/50 backdrop-blur-sm border-border/50">
          <CardHeader>
            <CardTitle className="text-base">What linking adds</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="flex gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              <span>This device in your Airframes account, with its health and feeds, in the web app, Desktop and Mobile. Free.</span>
            </div>
            <div className="flex gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              <span>Your Airframes stations listed here, with the one this device feeds marked. Free.</span>
            </div>
            <div className="flex gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              <span>Optional global DNS names for opening this device on your local network.</span>
            </div>
            <div className="flex gap-2">
              <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>With a paid plan: cloud backups, remote control and updates, analytics history and alerts.</span>
            </div>
            <div className="flex gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>Device sync and ATC audio start only when you sign in, and signing out stops them. Message feeds use your station ID and never need an account.</span>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
