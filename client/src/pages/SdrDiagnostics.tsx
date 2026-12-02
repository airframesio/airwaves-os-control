import { useMemo } from "react";
import type React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Info,
  Lightbulb,
  Loader2,
  Radio,
  RefreshCw,
  Usb,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PageHeader, StatTile } from "@/components/PageHeader";
import { demoDiagnostics, demoSondeScan } from "@/components/diagnostics/demoDiagnostics";
import { SondeScanSection } from "@/components/diagnostics/SondeScan";
import { useApiStatus } from "@/hooks/useApiStatus";
import { demoModeEnabled } from "@/lib/demoMode";
import { hardwareApi, type DiagBus, type DiagIssue, type DiagRadio, type SdrDiagnostics as Diagnostics } from "@/lib/api";
import { cn } from "@/lib/utils";

const STATUS: Record<DiagRadio["status"], { label: string; className: string }> = {
  bad: { label: "Problem", className: "border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400" },
  warn: { label: "Warning", className: "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400" },
  good: { label: "Healthy", className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  idle: { label: "Idle", className: "border-border bg-muted text-muted-foreground" },
  unknown: { label: "No data", className: "border-border bg-muted text-muted-foreground" },
};

const CAPACITY: Record<DiagRadio["capacity"], { label: string; hint: string; className: string }> = {
  over: {
    label: "Over capacity",
    hint: "Asked to do more than it, its USB bus or the host can keep up with.",
    className: "text-red-600 dark:text-red-400",
  },
  ok: { label: "Within capacity", hint: "Keeping up with room to spare.", className: "text-emerald-600 dark:text-emerald-400" },
  under: {
    label: "Room to spare",
    hint: "Could take another mode or more channels.",
    className: "text-sky-600 dark:text-sky-400",
  },
  unused: { label: "Unused", hint: "No app uses this radio.", className: "text-muted-foreground" },
  unknown: { label: "Capacity unknown", hint: "xng hasn't reported on this radio yet.", className: "text-muted-foreground" },
};

const BUS_TONE: Record<DiagBus["status"], string> = {
  over: "bg-red-500",
  busy: "bg-amber-500",
  ok: "bg-emerald-500",
  empty: "bg-muted",
};

const SEGMENT_TONE: Record<DiagRadio["status"], string> = {
  bad: "bg-red-500/80",
  warn: "bg-amber-500/80",
  good: "bg-emerald-500/80",
  idle: "bg-muted-foreground/30",
  unknown: "bg-sky-500/60",
};

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function IssueLine({ issue }: { issue: DiagIssue }) {
  const Icon = issue.level === "bad" ? XCircle : issue.level === "warn" ? AlertTriangle : Info;
  return (
    <li className="flex items-start gap-2 text-sm">
      <Icon
        className={cn(
          "mt-0.5 h-4 w-4 shrink-0",
          issue.level === "bad" && "text-red-500",
          issue.level === "warn" && "text-amber-500",
          issue.level === "info" && "text-muted-foreground",
        )}
      />
      <span>{issue.text}</span>
    </li>
  );
}

function Suggestions({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul className="space-y-1.5 rounded-md border border-sky-500/30 bg-sky-500/5 p-3">
      {items.map((s) => (
        <li key={s} className="flex items-start gap-2 text-sm">
          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" />
          <span>{s}</span>
        </li>
      ))}
    </ul>
  );
}

/** A bus's load as one bar: a segment per radio, the budget as a line. */
function BusBar({ bus, radios }: { bus: DiagBus; radios: DiagRadio[] }) {
  const scale = Math.max(bus.budget_mbps, bus.load_mbps) * 1.08 || 1;
  const budgetAt = (bus.budget_mbps / scale) * 100;
  return (
    <div className="space-y-1.5">
      <div className="relative h-7 w-full overflow-hidden rounded-md bg-muted">
        <div className="absolute inset-y-0 left-0 flex" style={{ width: `${(bus.load_mbps / scale) * 100}%` }}>
          {radios
            .filter((r) => r.usb_mbps > 0)
            .map((r) => (
              <Tooltip key={r.id}>
                <TooltipTrigger asChild>
                  <div
                    className={cn("h-full border-r border-background/70 last:border-r-0", SEGMENT_TONE[r.status])}
                    style={{ width: `${(r.usb_mbps / bus.load_mbps) * 100}%` }}
                  />
                </TooltipTrigger>
                <TooltipContent>
                  {r.name}: {r.usb_mbps.toFixed(1)} MB/s ({r.sample_rate_msps} MS/s{r.rate_live ? "" : ", planned"})
                </TooltipContent>
              </Tooltip>
            ))}
        </div>
        <div
          className="absolute -inset-y-0 w-1 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-background"
          style={{ left: `${budgetAt}%` }}
        />
      </div>
      <div className="relative h-4 text-[11px] text-muted-foreground">
        <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${Math.min(budgetAt, 92)}%` }}>
          {bus.budget_mbps} MB/s limit
        </span>
      </div>
    </div>
  );
}

function BusCard({ bus, radios }: { bus: DiagBus; radios: DiagRadio[] }) {
  const on = radios.filter((r) => r.bus === bus.bus);
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Usb className="h-4 w-4 text-muted-foreground" />
              Bus {bus.bus}
              <Badge variant="outline" className="font-normal">
                USB {bus.version}
              </Badge>
            </CardTitle>
            <CardDescription className="mt-1">
              {bus.controller_name}
              {bus.controller ? ` (${bus.controller})` : ""} · {plural(on.length, "radio")}
            </CardDescription>
          </div>
          <div className="text-right">
            <div className="flex items-baseline justify-end gap-1.5">
              <span className={cn("h-2.5 w-2.5 rounded-full", BUS_TONE[bus.status])} />
              <span className="text-2xl font-semibold tabular-nums">{bus.load_percent}%</span>
            </div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {bus.load_mbps.toFixed(1)} of {bus.budget_mbps} MB/s
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <BusBar bus={bus} radios={on} />
        {bus.issues.length > 0 && (
          <ul className="space-y-1.5">
            {bus.issues.map((i) => (
              <IssueLine key={i.text} issue={i} />
            ))}
          </ul>
        )}
        <Suggestions items={bus.suggestions} />
      </CardContent>
    </Card>
  );
}

function Metric({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "bad" | "warn" | "good";
}) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</div>
      <div
        className={cn(
          "mt-0.5 truncate text-sm font-semibold tabular-nums",
          tone === "bad" && "text-red-600 dark:text-red-400",
          tone === "warn" && "text-amber-600 dark:text-amber-400",
          tone === "good" && "text-emerald-600 dark:text-emerald-400",
        )}
      >
        {value}
      </div>
      {hint && <div className="truncate text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function perMinute(count: number, seconds: number): number {
  return seconds > 0 && seconds < 60 ? Math.round((count * 60) / seconds) : count;
}

function CaptureMeter({ radio }: { radio: DiagRadio }) {
  if (radio.capture_used_percent == null || radio.span_mhz == null) return null;
  const pct = radio.capture_used_percent;
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-[11px] text-muted-foreground">
        <span>Channels use of capture</span>
        <span className="tabular-nums">
          {radio.span_mhz.toFixed(2)} of {radio.usable_mhz.toFixed(2)} MHz
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full", pct > 100 ? "bg-red-500" : pct >= 85 ? "bg-amber-500" : "bg-emerald-500")}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </div>
    </div>
  );
}

function RadioCard({ radio }: { radio: DiagRadio }) {
  const h = radio.health;
  const secs = h?.recent_seconds || 60;
  const overflows = h ? perMinute(h.overflows_recent, secs) : null;
  const lostMs = h && radio.sample_rate_msps > 0 ? h.dropped_samples_recent / (radio.sample_rate_msps * 1000) : null;
  const sig = h?.signal;
  const heard = sig ? sig.wide_signals > 0 || sig.bursts_per_s >= 2 : null;
  const status = STATUS[radio.status];
  const capacity = CAPACITY[radio.capacity];
  const usedBy =
    radio.used_by === "xng"
      ? radio.modes.map((m) => m.mode.toUpperCase()).join(" + ") || "xng"
      : radio.used_by === "in_use"
        ? radio.app_name ?? "Another app"
        : radio.used_by === "free" || radio.used_by === "reclaimable"
          ? "Not in use"
          : radio.used_by;

  return (
    <Card className="gap-0 py-0" data-testid={`diag-radio-${radio.id}`}>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="truncate font-semibold">{radio.name}</span>
              <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", status.className)}>
                {status.label}
              </span>
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {radio.model_name}
              {radio.serial ? ` · ${radio.serial}` : ""}
              {radio.usb_port ? ` · port ${radio.usb_port}` : ""} · {usedBy}
            </div>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className={cn("cursor-default text-sm font-medium", capacity.className)}>{capacity.label}</span>
            </TooltipTrigger>
            <TooltipContent>{capacity.hint}</TooltipContent>
          </Tooltip>
        </div>

        {radio.used_by === "xng" || radio.used_by === "in_use" ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
            <Metric
              label="Sample rate"
              value={`${radio.sample_rate_msps} MS/s`}
              hint={
                h?.achieved_rate
                  ? `${(h.achieved_rate / 1e6).toFixed(2)} delivered`
                  : radio.rate_live
                    ? "live"
                    : "planned"
              }
              tone={h?.achieved_rate && h.achieved_rate < h.sample_rate * 0.97 ? "warn" : undefined}
            />
            <Metric label="USB" value={`${radio.usb_mbps.toFixed(1)} MB/s`} hint={radio.bus ? `bus ${radio.bus}` : undefined} />
            <Metric
              label="Overflows"
              value={overflows == null ? "–" : `${overflows}/min`}
              hint={h ? `${h.overflows.toLocaleString()} since start` : undefined}
              tone={overflows == null ? undefined : overflows >= 6 ? "bad" : overflows > 0 ? "warn" : "good"}
            />
            <Metric
              label="Lost samples"
              value={lostMs == null ? "–" : lostMs < 1 ? "None" : `${Math.round(lostMs)} ms/min`}
              hint={h ? `${(h.errors + h.timeouts).toLocaleString()} read errors` : undefined}
              tone={lostMs == null ? undefined : lostMs >= 100 ? "bad" : lostMs >= 1 ? "warn" : "good"}
            />
            <Metric
              label="Decoder CPU"
              value={radio.cpu_percent == null ? "–" : `${Math.round(radio.cpu_percent)}%`}
              hint="of one core"
              tone={radio.cpu_percent != null && radio.cpu_percent >= 90 ? "bad" : undefined}
            />
            <Metric
              label="Signal"
              value={
                sig == null
                  ? "–"
                  : heard
                    ? `+${sig.signal_margin_db.toFixed(0)} dB`
                    : "Quiet"
              }
              hint={
                sig
                  ? `floor ${sig.noise_floor_dbfs.toFixed(0)} dBFS · ${sig.bursts_per_s.toFixed(1)} bursts/s`
                  : undefined
              }
              tone={sig == null ? undefined : heard ? "good" : "warn"}
            />
          </div>
        ) : null}

        {radio.modes.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {radio.modes.map((m) => (
              <Badge key={m.mode} variant="secondary" className="gap-1 font-normal">
                <Cpu className="h-3 w-3" />
                {m.mode.toUpperCase()} {m.cpu_percent == null ? "" : `${Math.round(m.cpu_percent)}%`}
                {m.behind_samples > 0 ? " · falling behind" : ""}
              </Badge>
            ))}
          </div>
        )}

        <CaptureMeter radio={radio} />

        {radio.issues.length > 0 && (
          <ul className="space-y-1.5">
            {radio.issues.map((i) => (
              <IssueLine key={i.text} issue={i} />
            ))}
          </ul>
        )}
        <Suggestions items={radio.suggestions} />
      </CardContent>
    </Card>
  );
}

/** SDR diagnostics: USB bus load and how each radio is doing. */
export default function SdrDiagnostics() {
  const apiAvailable = useApiStatus();
  const demo = demoModeEnabled && !apiAvailable;
  const query = useQuery<Diagnostics>({
    queryKey: ["hardware", "sdr-diagnostics"],
    queryFn: hardwareApi.sdrDiagnostics,
    enabled: apiAvailable,
    refetchInterval: 5_000,
    retry: false,
  });
  const demoData = useMemo(() => (demo ? demoDiagnostics() : undefined), [demo]);
  const data = demo ? demoData : query.data;

  const buses = (data?.buses ?? []).filter((b) => b.status !== "empty");
  const emptyBuses = (data?.buses ?? []).filter((b) => b.status === "empty");
  const s = data?.summary;
  const overall: DiagRadio["status"] | undefined = !data
    ? undefined
    : data.radios.some((r) => r.status === "bad") || data.buses.some((b) => b.status === "over")
      ? "bad"
      : data.radios.some((r) => r.status === "warn")
        ? "warn"
        : "good";

  return (
    <div className="max-w-6xl space-y-8">
      <PageHeader
        eyebrow="Device"
        title="SDR diagnostics"
        badge={
          overall && (
            <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium", STATUS[overall].className)}>
              {overall === "bad" ? "Needs attention" : overall === "warn" ? "Warnings" : "Healthy"}
            </span>
          )
        }
        description="How loaded each USB bus is and how every radio is doing: lost samples, USB overflows, decoder CPU and what it hears. Updates every 5 seconds."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => query.refetch()}
            disabled={!apiAvailable || query.isFetching}
          >
            {query.isFetching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Refresh
          </Button>
        }
      />

      {!data && (
        <Card>
          <CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground">
            {query.isError ? (
              <>
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                {apiAvailable
                  ? "This manager can't report diagnostics yet. Update Airwaves OS to see them."
                  : "The manager isn't answering."}
              </>
            ) : apiAvailable ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Checking radios…
              </>
            ) : (
              "Connect to an Airwaves OS device to see its radios."
            )}
          </CardContent>
        </Card>
      )}

      {data && s && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            <StatTile
              label="Radios"
              icon={Radio}
              value={s.radios}
              hint={`${s.with_issues} with issues`}
              tone={s.with_issues ? "warn" : "good"}
            />
            <StatTile
              label="Over capacity"
              icon={AlertTriangle}
              value={s.over}
              hint="radios losing samples or overloaded"
              tone={s.over ? "bad" : "good"}
            />
            <StatTile
              label="Room to spare"
              icon={CheckCircle2}
              value={s.under + s.unused}
              hint={`${s.under} under capacity, ${s.unused} unused`}
            />
            <StatTile
              label="USB buses over"
              icon={Usb}
              value={s.buses_over}
              hint={`of ${buses.length} in use`}
              tone={s.buses_over ? "bad" : "good"}
            />
          </div>

          <XngLine data={data} />

          {(data.issues.length > 0 || data.suggestions.length > 0) && (
            <Card>
              <CardContent className="space-y-3 p-5">
                <ul className="space-y-1.5">
                  {data.issues.map((i) => (
                    <IssueLine key={i.text} issue={i} />
                  ))}
                </ul>
                <Suggestions items={data.suggestions} />
              </CardContent>
            </Card>
          )}

          <section className="space-y-3">
            <div>
              <h2 className="text-lg font-semibold">USB buses</h2>
              <p className="text-sm text-muted-foreground">
                Radios on one bus share its bandwidth. SDRs are USB 2.0 devices: a blue USB 3 port or a hub on the
                same controller doesn't give them more room.
              </p>
            </div>
            <div className={cn("grid gap-4", buses.length > 1 && "lg:grid-cols-2")}>
              {buses.map((b) => (
                <BusCard key={b.bus} bus={b} radios={data.radios} />
              ))}
            </div>
            {emptyBuses.length > 0 && (
              <p className="text-xs text-muted-foreground">
                No radios on{" "}
                {emptyBuses.map((b) => `bus ${b.bus} (USB ${b.version}, ${b.controller_name})`).join(", ")}.
              </p>
            )}
          </section>

          <section className="space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Radios</h2>
              <p className="text-sm text-muted-foreground">
                Worst first. Overflows and lost samples cover the last minute; signal covers the last 10 seconds.{" "}
                <Link href="/devices" className="underline underline-offset-2">
                  Change radios
                </Link>
              </p>
            </div>
            <div className="grid gap-4">
              {data.radios.map((r) => (
                <RadioCard key={r.id} radio={r} />
              ))}
            </div>
          </section>

          <SondeScanSection enabled={apiAvailable} demo={demo ? demoSondeScan() : undefined} />
        </>
      )}
    </div>
  );
}

function XngLine({ data }: { data: Diagnostics }) {
  const x = data.xng;
  if (!x.installed) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <Activity className="h-4 w-4" />
        xng {x.running ? "running" : "not running"}
        {x.container_status ? ` (${x.container_status})` : ""}
      </span>
      {x.cpu_percent != null && (
        <span className="flex items-center gap-1.5">
          <Cpu className="h-4 w-4" />
          xng {x.cpu_percent.toFixed(0)}% of the host CPU · host {data.host.cpu_percent.toFixed(0)}% of{" "}
          {plural(data.host.cpus, "core")}
        </span>
      )}
      <span className={cn(x.restarts_last_hour > 0 && "text-amber-600 dark:text-amber-400")}>
        {x.restarts_last_hour > 0 ? `${plural(x.restarts_last_hour, "restart")} in the last hour` : "No restarts in the last hour"}
      </span>
    </div>
  );
}
