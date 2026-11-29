import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Clock, Gauge, Loader2, RefreshCw, Send, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PageHeader, StatTile } from "@/components/PageHeader";
import ProfilingExplainer, {
  PROFILING_INTERVALS,
  profilingIntervalLabel,
} from "@/components/ProfilingExplainer";
import { useApiStatus } from "@/hooks/useApiStatus";
import { useToast } from "@/hooks/use-toast";
import { demoModeEnabled } from "@/lib/demoMode";
import { profilingApi, type ProfilingStatus, type ProfilingSettingsUpdate } from "@/lib/api";

const DEMO_STATUS: ProfilingStatus = {
  enabled: true,
  interval_hours: 24,
  attach_device: false,
  profile_id: "6f1c2b8e-1d2a-4c3b-8a9f-0123456789ab",
  enabled_at: new Date(Date.now() - 30 * 3600_000).toISOString(),
  last_sent_at: new Date(Date.now() - 6 * 3600_000).toISOString(),
  intervals: [1, 6, 12, 24, 168],
  endpoint: "https://api.airframes.io/hardware-profiles/report",
  linked: false,
  collecting_since: new Date(Date.now() - 6 * 3600_000).toISOString(),
  samples: 180,
  sample_seconds: 120,
  next_report_at: new Date(Date.now() + 18 * 3600_000).toISOString(),
  last_result: { at: new Date(Date.now() - 6 * 3600_000).toISOString(), ok: true, status: 202 },
};

const DEMO_PREVIEW = {
  schema: 1,
  profile_id: DEMO_STATUS.profile_id,
  agent_version: "1.0.47",
  os_version: "1.0.47",
  board: "rpi4b",
  model: "Raspberry Pi 4 Model B Rev 1.4",
  os: "Debian GNU/Linux 13 (trixie)",
  kernel: "6.12.20-current-bcm2711",
  arch: "aarch64",
  cpu: { model: "Cortex-A72", cores: 4, max_mhz: 1800 },
  memory_total_mb: 3796,
  disk_total_gb: 31.3,
  uptime_hours: 52,
  interval_hours: 24,
  period: { start: DEMO_STATUS.collecting_since, end: new Date().toISOString(), samples: 180, sample_seconds: 120 },
  load: {
    cpu_percent: { avg: 31.2, p95: 58.0, max: 92.4 },
    memory_percent: { avg: 41.0, p95: 44.5, max: 47.0 },
    load_1m: { avg: 1.2, p95: 2.1, max: 3.9 },
    temperature_c: { avg: 54.1, p95: 61.0, max: 66.3 },
    disk_percent: 22.4,
  },
  throttling: { under_voltage: false, frequency_capped: false, throttled: false, soft_temperature_limit: false },
  sdrs: [
    { type: "rtl_sdr", name: "RTL-SDR Blog V4", usb_id: "0bda:2838", app: "xng" },
    { type: "rtl_sdr", name: "RTL-SDR Blog V4", usb_id: "0bda:2838", app: "xng" },
  ],
  apps: [
    { id: "gateway", version: "1.0.47", running_percent: 100, cpu_percent: { avg: 0.2, p95: 0.4, max: 1.1 }, memory_mb: { avg: 9.8, p95: 10.2, max: 10.4 }, messages_per_minute: null, sdrs: 0 },
    { id: "manager", version: "1.0.47", running_percent: 100, cpu_percent: { avg: 1.4, p95: 2.9, max: 6.0 }, memory_mb: { avg: 38.0, p95: 41.2, max: 44.9 }, messages_per_minute: null, sdrs: 0 },
    { id: "xng", version: "0.30.0", running_percent: 100, cpu_percent: { avg: 22.0, p95: 40.1, max: 71.3 }, memory_mb: { avg: 118.0, p95: 130.0, max: 141.0 }, messages_per_minute: 42.5, sdrs: 2 },
  ],
  messages_per_minute: { avg: 42.5, p95: 80.0, max: 120.0 },
  modes: { acars: 12.5, vdl2: 30.0 },
};

function when(iso: string | null | undefined): string {
  if (!iso) return "Not yet";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** "in 52 min", "3 h ago", or a date when it is days away. */
function relative(iso: string | null | undefined): string {
  if (!iso) return "Not yet";
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  const abs = Math.abs(minutes);
  if (abs < 1) return "Now";
  const span = abs < 60 ? `${abs} min` : abs < 48 * 60 ? `${Math.round(abs / 60)} h` : null;
  if (!span) return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return minutes > 0 ? `In ${span}` : `${span} ago`;
}

function sampleEvery(seconds: number): string {
  return seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;
}

/** Opt-in hardware profiling: settings, what is shared, and the next report. */
export default function HardwareProfiling() {
  const apiAvailable = useApiStatus();
  const demo = demoModeEnabled && !apiAvailable;
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [confirmForget, setConfirmForget] = useState(false);

  const statusQuery = useQuery<ProfilingStatus>({
    queryKey: ["profiling"],
    queryFn: profilingApi.status,
    enabled: apiAvailable,
    refetchInterval: 60_000,
  });
  const previewQuery = useQuery({
    queryKey: ["profiling", "preview"],
    queryFn: profilingApi.preview,
    enabled: apiAvailable,
    staleTime: 60_000,
  });
  const status = demo ? DEMO_STATUS : statusQuery.data;
  const preview = demo ? DEMO_PREVIEW : previewQuery.data;

  const onError = (title: string) => (err: unknown) =>
    toast({ title, description: err instanceof Error ? err.message : String(err), variant: "destructive" });

  const setStatus = async (s: ProfilingStatus) => {
    // A status poll started before the change must not overwrite it.
    await queryClient.cancelQueries({ queryKey: ["profiling"], exact: true });
    queryClient.setQueryData(["profiling"], s);
    queryClient.invalidateQueries({ queryKey: ["profiling", "preview"] });
  };

  const update = useMutation({
    mutationFn: (u: ProfilingSettingsUpdate) => profilingApi.update(u),
    onSuccess: setStatus,
    onError: onError("Could not change hardware profiling"),
  });
  const sendNow = useMutation({
    mutationFn: profilingApi.sendNow,
    onSuccess: async ({ result, status }) => {
      await setStatus(status);
      toast(
        result.ok
          ? { title: "Report sent", description: "Thanks for helping with hardware advice." }
          : { title: "Report not sent", description: result.error, variant: "destructive" },
      );
    },
    onError: onError("Could not send the report"),
  });
  const forget = useMutation({
    mutationFn: profilingApi.forget,
    onSuccess: async ({ deleted, status }) => {
      await setStatus(status);
      toast({
        title: "Sent reports deleted",
        description: `${deleted} report${deleted === 1 ? "" : "s"} removed.${status.enabled ? " Profiling continues with a new profile ID." : ""}`,
      });
    },
    onError: onError("Could not delete the sent reports"),
  });

  const enabled = Boolean(status?.enabled);
  const busy = update.isPending || demo || !status;
  const host = status?.endpoint ? new URL(status.endpoint).host : "";

  return (
    <div className="space-y-8 max-w-5xl">
      <PageHeader
        eyebrow="Device"
        title="Hardware profiling"
        badge={
          status && (
            <Badge variant={enabled ? "default" : "secondary"} className="text-xs">
              {enabled ? "On" : "Off"}
            </Badge>
          )
        }
        description={
          status?.linked && status.attach_device
            ? "Share load reports, attached to your linked device, so the community can learn which hardware handles which radios and decoders. Off unless you turn it on."
            : "Share anonymous load reports so the community can learn which hardware handles which radios and decoders. Off unless you turn it on, and no account needed."
        }
      />

      {enabled && status && (
        <div className="grid gap-4 sm:grid-cols-3">
          <StatTile
            label="Collecting"
            icon={Activity}
            value={status.samples}
            unit="samples"
            hint={
              status.collecting_since
                ? `One every ${sampleEvery(status.sample_seconds)} since ${when(status.collecting_since)}`
                : `First sample within a minute, then one every ${sampleEvery(status.sample_seconds)}`
            }
          />
          <StatTile
            label="Next report"
            icon={Clock}
            value={relative(status.next_report_at)}
            hint={`${when(status.next_report_at)} · ${profilingIntervalLabel(status.interval_hours)}`}
          />
          <StatTile
            label="Last report"
            icon={Send}
            tone={status.last_result && !status.last_result.ok ? "bad" : "default"}
            value={relative(status.last_result?.at ?? status.last_sent_at)}
            hint={
              status.last_result
                ? status.last_result.ok
                  ? `Received ${when(status.last_result.at)}`
                  : status.last_result.error
                : status.last_sent_at
                  ? "Received"
                  : "The first report goes out within an hour"
            }
          />
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Gauge className="h-5 w-5 text-primary" /> Profiling
          </CardTitle>
          <CardDescription>
            {apiAvailable || demo
              ? "Turn it on or off at any time. Turning it off stops collecting at once."
              : "Connect to the device to change hardware profiling."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <Label htmlFor="profiling-switch" className="text-base">Share hardware profiles</Label>
              <p className="text-sm text-muted-foreground">
                {!status
                  ? statusQuery.isError
                    ? `Could not read the device's profiling setting: ${statusQuery.error instanceof Error ? statusQuery.error.message : "unknown error"}.`
                    : apiAvailable
                      ? "Reading the device's setting…"
                      : "The setting shows here once the device is reachable."
                  : enabled
                    ? `Sending one summary ${profilingIntervalLabel(status.interval_hours).toLowerCase()} to ${host}${status.linked && status.attach_device ? ", attached to your linked device" : ""}.`
                    : "Nothing is collected or sent while this is off."}
              </p>
            </div>
            <Switch
              id="profiling-switch"
              data-testid="profiling-switch"
              checked={enabled}
              disabled={busy}
              onCheckedChange={(v) => update.mutate({ enabled: v })}
            />
          </div>
          <Separator />
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <Label htmlFor="profiling-interval" className="text-base">How often to report</Label>
              <p className="text-sm text-muted-foreground">
                More often gives finer detail; less often sends less. Each report covers the time since the last one.
              </p>
            </div>
            <Select
              value={String(status?.interval_hours ?? 24)}
              disabled={busy}
              onValueChange={(v) => update.mutate({ interval_hours: Number(v) })}
            >
              <SelectTrigger id="profiling-interval" className="w-44" data-testid="profiling-interval">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROFILING_INTERVALS.map((i) => (
                  <SelectItem key={i.hours} value={String(i.hours)}>{i.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {status?.linked && (
            <>
              <Separator />
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <Label htmlFor="profiling-attach" className="text-base">Attach to my linked device</Label>
                  <p className="text-sm text-muted-foreground">
                    This device is linked to an account. Attach the reports to it so they can show up with the device there. Off keeps them anonymous.
                  </p>
                </div>
                <Switch
                  id="profiling-attach"
                  checked={Boolean(status.attach_device)}
                  disabled={busy}
                  onCheckedChange={(v) => update.mutate({ attach_device: v })}
                />
              </div>
            </>
          )}
          <Separator />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!enabled || demo || sendNow.isPending}
              onClick={() => sendNow.mutate()}
            >
              {sendNow.isPending ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-2 h-3.5 w-3.5" />}
              Send a report now
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!status?.profile_id || demo || forget.isPending}
              onClick={() => setConfirmForget(true)}
            >
              {forget.isPending ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Trash2 className="mr-2 h-3.5 w-3.5" />}
              Delete sent reports
            </Button>
            {status?.profile_id && (
              <span className="text-xs text-muted-foreground">
                Random profile ID <span className="font-mono">{status.profile_id.slice(0, 8)}</span>, not linked to this device's ID
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>What is shared, and why</CardTitle>
          <CardDescription>
            Reports go to {host || "the profiling service"} with no sign-in. The IP address a report comes from is not stored.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProfilingExplainer />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div className="space-y-1.5">
            <CardTitle>{!status ? "Report preview" : enabled ? "Next report" : "Example report"}</CardTitle>
            <CardDescription>
              {!status
                ? "What a report from this device contains."
                : enabled
                  ? "Exactly what the next report will send, from what has been collected so far."
                  : "What a report from this device would contain. Nothing is sent while profiling is off."}
            </CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={!apiAvailable || previewQuery.isFetching}
            onClick={() => previewQuery.refetch()}
          >
            <RefreshCw className={previewQuery.isFetching ? "mr-2 h-3.5 w-3.5 animate-spin" : "mr-2 h-3.5 w-3.5"} />
            Refresh
          </Button>
        </CardHeader>
        <CardContent>
          {preview ? (
            <pre
              data-testid="profiling-preview"
              className="max-h-[28rem] overflow-auto rounded-lg border border-border/50 bg-muted/40 p-4 font-mono text-xs leading-relaxed"
            >
              {JSON.stringify(preview, null, 2)}
            </pre>
          ) : (
            <p className="text-sm text-muted-foreground">
              {previewQuery.isLoading ? "Collecting a sample…" : "Connect to the device to see a report."}
            </p>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={confirmForget} onOpenChange={setConfirmForget}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete the sent reports?</AlertDialogTitle>
            <AlertDialogDescription>
              Every report sent with this profile ID is deleted from {host || "the server"}.
              {enabled ? " Profiling stays on and starts again with a new random ID." : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => forget.mutate()}>Delete reports</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
