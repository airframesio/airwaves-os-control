import { useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Cpu,
  Fan,
  HardDrive,
  Info,
  Loader2,
  MemoryStick,
  Network,
  Plug,
  RefreshCw,
  ScanSearch,
  Thermometer,
  Zap,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PageHeader, StatTile } from "@/components/PageHeader";
import { demoSensors } from "@/components/sensors/demoSensors";
import { useApiStatusState } from "@/hooks/useApiStatus";
import { useToast } from "@/hooks/use-toast";
import { demoModeEnabled } from "@/lib/demoMode";
import {
  ApiError,
  hardwareApi,
  type SensorCategory,
  type SensorChip,
  type SensorReading,
  type SensorsReport,
  type SensorStatus,
  type SensorThrottling,
} from "@/lib/api";
import { cn } from "@/lib/utils";

const POLL_MS = 5_000;
/** History kept per reading while the page is open: 10 minutes, at most 120 samples. */
const HISTORY_MS = 10 * 60_000;
const HISTORY = 120;

const STATUS: Record<SensorStatus, { label: string; badge: string; text: string; bar: string }> = {
  ok: {
    label: "Normal",
    badge: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    text: "",
    bar: "bg-emerald-500",
  },
  warn: {
    label: "Warning",
    badge: "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400",
    text: "text-amber-600 dark:text-amber-400",
    bar: "bg-amber-500",
  },
  crit: {
    label: "Critical",
    badge: "border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400",
    text: "text-red-600 dark:text-red-400",
    bar: "bg-red-500",
  },
};

const SECTIONS: { category: SensorCategory; title: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { category: "cpu", title: "Processor", icon: Cpu },
  { category: "gpu", title: "Graphics", icon: MemoryStick },
  { category: "storage", title: "Drives", icon: HardDrive },
  { category: "board", title: "Board and fans", icon: Fan },
  { category: "power", title: "Power", icon: Plug },
  { category: "network", title: "Network", icon: Network },
  { category: "other", title: "Other sensors", icon: Thermometer },
];

const SOURCE: Record<SensorsReport["source"], string> = {
  "lm-sensors": "Read with lm-sensors on the device.",
  "lm-sensors-container": "Read with the manager's copy of lm-sensors.",
  sysfs: "Read straight from the kernel (lm-sensors isn't available).",
  none: "",
};

function key(chip: SensorChip, r: SensorReading) {
  return `${chip.id}/${r.kind}/${r.label}`;
}

function fmt(r: SensorReading, v: number | null | undefined = r.value): string {
  // Alarm-only inputs (Raspberry Pi supply monitor) have no value.
  if (v == null) return r.kind === "voltage" ? (r.alarms?.length ? "Low" : "OK") : "–";
  switch (r.kind) {
    case "temperature":
      return `${v.toFixed(1)} °C`;
    case "fan":
      return `${Math.round(v).toLocaleString("en-US")} RPM`;
    case "voltage":
      return `${v.toFixed(Math.abs(v) >= 10 ? 2 : 3)} V`;
    case "power":
      return `${v.toFixed(1)} W`;
    case "current":
      return `${v.toFixed(2)} A`;
    case "humidity":
      return `${v.toFixed(0)} %`;
  }
}

/** Keeps the last readings of every input while the page is open (10 minutes, at most HISTORY samples). */
function useHistory(report: SensorsReport | undefined) {
  const ref = useRef(new Map<string, { t: number; v: number }[]>());
  const [, bump] = useState(0);
  const at = report?.read_at;
  useEffect(() => {
    if (!report) return;
    const now = Date.now();
    const cutoff = now - HISTORY_MS;
    for (const c of report.chips) {
      for (const r of c.readings) {
        if (r.value == null) continue;
        const k = key(c, r);
        const list = (ref.current.get(k) ?? []).filter((p) => p.t >= cutoff);
        list.push({ t: now, v: r.value });
        if (list.length > HISTORY) list.shift();
        ref.current.set(k, list);
      }
    }
    bump((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);
  const cutoff = Date.now() - HISTORY_MS;
  return (k: string) => (ref.current.get(k) ?? []).filter((p) => p.t >= cutoff).map((p) => p.v);
}

function Sparkline({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2) return <div className={cn("h-6 w-24", className)} />;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * 96},${22 - ((v - lo) / span) * 20}`)
    .join(" ");
  return (
    <svg viewBox="0 0 96 24" className={cn("h-6 w-24 text-muted-foreground", className)} preserveAspectRatio="none">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** A temperature as a bar from 20 °C to past its critical limit, with ticks at warn and crit. */
function TempBar({ r }: { r: SensorReading }) {
  // Ticks only for limits the manager gave; without them the bar just shows the value.
  const crit = r.crit_at;
  const warn = crit == null ? null : (r.warn_at ?? crit - 10);
  const lo = 20;
  const hi = (crit ?? Math.max(r.value ?? 0, 90)) + 8;
  const pos = (v: number) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100));
  const v = r.value ?? lo;
  return (
    <div className="relative h-2 w-full rounded-full bg-muted">
      <div
        className={cn("absolute inset-y-0 left-0 rounded-full transition-all duration-500", STATUS[r.status].bar)}
        style={{ width: `${Math.max(pos(v), 2)}%` }}
      />
      {warn != null && (
        <Tooltip>
          <TooltipTrigger asChild>
            <div className="absolute -inset-y-1 w-0.5 rounded bg-amber-500" style={{ left: `${pos(warn)}%` }} />
          </TooltipTrigger>
          <TooltipContent>
            Warning at {warn.toFixed(0)} °C{r.default_limits ? " (Airwaves default)" : ""}
          </TooltipContent>
        </Tooltip>
      )}
      {crit != null && (
        <Tooltip>
          <TooltipTrigger asChild>
            <div className="absolute -inset-y-1 w-0.5 rounded bg-red-500" style={{ left: `${pos(crit)}%` }} />
          </TooltipTrigger>
          <TooltipContent>
            Critical at {crit.toFixed(0)} °C{r.default_limits ? " (Airwaves default)" : ""}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

function rangeText(r: SensorReading): string | null {
  if (r.kind === "temperature") {
    if (r.crit_at == null) return null;
    const warn = r.warn_at ?? r.crit_at - 10;
    return `warn ${warn.toFixed(0)} · crit ${r.crit_at.toFixed(0)} °C${r.default_limits ? " (default)" : ""}`;
  }
  if (r.kind === "fan" && r.min) return `min ${Math.round(r.min).toLocaleString("en-US")} RPM`;
  if (r.kind === "voltage" && r.min != null && r.max != null && r.max > r.min) {
    return `${fmt(r, r.min)} to ${fmt(r, r.max)}`;
  }
  return null;
}

function ReadingIcon({ r }: { r: SensorReading }) {
  const Icon = r.kind === "temperature" ? Thermometer : r.kind === "fan" ? Fan : Zap;
  const spin = r.kind === "fan" && (r.value ?? 0) > 0;
  return (
    <Icon
      className={cn(
        "h-4 w-4 shrink-0 text-muted-foreground",
        spin && "animate-spin [animation-duration:2.5s] motion-reduce:animate-none",
        r.status !== "ok" && STATUS[r.status].text,
      )}
    />
  );
}

function ReadingRow({ chip, r, history }: { chip: SensorChip; r: SensorReading; history: number[] }) {
  const range = rangeText(r);
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_6rem_7.5rem]">
      <div className="flex min-w-0 items-center gap-2">
        <ReadingIcon r={r} />
        <span className="truncate text-sm">{r.label}</span>
        {r.note && (
          <span className={cn("hidden truncate text-xs md:inline", STATUS[r.status].text)}>{r.note}</span>
        )}
      </div>
      <Sparkline values={history} className="hidden sm:block" />
      <span className={cn("text-right font-mono text-sm tabular-nums", STATUS[r.status].text)}>{fmt(r)}</span>
      {(r.kind === "temperature" || range || r.note) && (
        <div className="col-span-full space-y-1">
          {r.kind === "temperature" && r.value != null && <TempBar r={r} />}
          <div className="flex justify-between gap-2 text-[11px] text-muted-foreground">
            <span className={cn("md:hidden", STATUS[r.status].text)}>{r.note}</span>
            {range && <span className="ml-auto">{range}</span>}
          </div>
        </div>
      )}
      <span className="sr-only">{chip.title}</span>
    </div>
  );
}

function ChipCard({ chip, history }: { chip: SensorChip; history: (key: string) => number[] }) {
  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-medium">{chip.title}</h3>
            <p className="truncate font-mono text-xs text-muted-foreground">
              {chip.name}
              {chip.adapter ? ` · ${chip.adapter}` : ""}
            </p>
          </div>
          <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium", STATUS[chip.status].badge)}>
            {STATUS[chip.status].label}
          </span>
        </div>
        <div className="mt-2 divide-y divide-border/60">
          {chip.readings.map((r) => (
            <ReadingRow key={key(chip, r)} chip={chip} r={r} history={history(key(chip, r))} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function ThrottlingCard({ t }: { t: SensorThrottling }) {
  const rows: { now: boolean; boot: boolean; label: string; hint: string }[] = [
    {
      now: t.under_voltage_now,
      boot: t.under_voltage_since_boot,
      label: "Under-voltage",
      hint: "The power supply can't keep up. Use the official supply or a shorter, thicker cable; SDRs draw a lot.",
    },
    {
      now: t.throttled_now,
      boot: t.throttled_since_boot,
      label: "Throttled",
      hint: "The CPU was slowed down, which can make decoders drop samples.",
    },
    {
      now: t.frequency_capped_now,
      boot: t.frequency_capped_since_boot,
      label: "Speed capped",
      hint: "The CPU's top speed was limited.",
    },
    {
      now: t.soft_temperature_limit_now,
      boot: t.soft_temperature_limit_since_boot,
      label: "Soft temperature limit",
      hint: "The CPU reached 80 °C. A heatsink or fan helps.",
    },
  ];
  const any = rows.some((r) => r.now || r.boot);
  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-medium">Raspberry Pi power and throttling</h3>
            <p className="text-xs text-muted-foreground">What the Pi's firmware reports now and since it started.</p>
          </div>
          <span
            className={cn(
              "rounded-full border px-2 py-0.5 text-xs font-medium",
              STATUS[rows.some((r) => r.now) ? "crit" : any ? "warn" : "ok"].badge,
            )}
          >
            {rows.some((r) => r.now) ? "Happening now" : any ? "Since boot" : "All clear"}
          </span>
        </div>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {rows.map((r) => (
            <li key={r.label} className="flex items-start gap-2 text-sm">
              <span
                className={cn(
                  "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                  r.now ? "bg-red-500" : r.boot ? "bg-amber-500" : "bg-emerald-500",
                )}
              />
              <span>
                <span className="font-medium">{r.label}</span>{" "}
                <span className="text-muted-foreground">
                  {r.now ? "now" : r.boot ? "since boot" : "never"}
                </span>
                {(r.now || r.boot) && <span className="block text-xs text-muted-foreground">{r.hint}</span>}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function tone(s: SensorStatus | undefined): "good" | "warn" | "bad" | "default" {
  return s === "crit" ? "bad" : s === "warn" ? "warn" : s === "ok" ? "good" : "default";
}

/** Status of the CPU temperature alone, for its tile. */
function cpuStatus(report: SensorsReport): SensorStatus | undefined {
  const order: SensorStatus[] = ["ok", "warn", "crit"];
  const cpu = report.chips.filter((c) => c.category === "cpu");
  if (!cpu.length) return undefined;
  return cpu
    .flatMap((c) => c.readings.filter((r) => r.kind === "temperature").map((r) => r.status))
    .reduce<SensorStatus>((a, b) => (order.indexOf(b) > order.indexOf(a) ? b : a), "ok");
}

const DETECT_KEY = ["hardware", "sensors", "detect"];

/** Hardware sensors: temperatures, fans and voltages. */
export default function Sensors() {
  const { available: apiAvailable, resolved: apiResolved } = useApiStatusState();
  const demo = demoModeEnabled && !apiAvailable;
  const { toast } = useToast();
  const qc = useQueryClient();
  const query = useQuery<SensorsReport>({
    queryKey: ["hardware", "sensors"],
    queryFn: hardwareApi.sensors,
    enabled: apiAvailable,
    // Paused while a detection runs, so an older poll can't replace its fresh report.
    refetchInterval: () => (qc.isMutating({ mutationKey: DETECT_KEY }) ? false : POLL_MS),
    retry: false,
  });
  const [demoTick, setDemoTick] = useState(0);
  useEffect(() => {
    if (!demo) return;
    const t = setInterval(() => setDemoTick((n) => n + 1), POLL_MS);
    return () => clearInterval(t);
  }, [demo]);
  const demoData = useMemo(() => (demo ? demoSensors() : undefined), [demo, demoTick]);
  const data = demo ? demoData : query.data;
  const history = useHistory(data);

  const detect = useMutation({
    mutationKey: DETECT_KEY,
    mutationFn: hardwareApi.detectSensors,
    onMutate: () => qc.cancelQueries({ queryKey: ["hardware", "sensors"] }),
    onSuccess: (res) => {
      qc.setQueryData(["hardware", "sensors"], res.sensors);
      toast({
        title:
          res.method === "device-tree"
            ? "This board's sensors are already loaded"
            : res.loaded.length
              ? `Sensor drivers loaded: ${res.loaded.join(", ")}`
              : "No more sensors found",
        description:
          res.method === "device-tree"
            ? "Raspberry Pi and other ARM boards describe their sensors to the system, so there's nothing to search for."
            : res.loaded.length
              ? "They load again at every start."
              : "This device has no other sensors lm-sensors can read.",
      });
    },
    onError: (e: Error) => toast({ title: "Couldn't look for sensors", description: e.message, variant: "destructive" }),
  });

  const s = data?.summary;
  const sections = SECTIONS.map((sec) => ({
    ...sec,
    chips: (data?.chips ?? []).filter((c) => c.category === sec.category),
  })).filter((sec) => sec.chips.length > 0);

  return (
    <div className="max-w-6xl space-y-8">
      <PageHeader
        eyebrow="Device"
        title="Sensors"
        badge={
          s && data.chips.length > 0 ? (
            <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium", STATUS[s.status].badge)}>
              {s.status === "crit" ? "Needs attention" : s.status === "warn" ? "Warnings" : "All normal"}
            </span>
          ) : null
        }
        description="Temperatures, fan speeds and voltages the device reports, with its warning and critical limits. Updates every 5 seconds."
        actions={
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => detect.mutate()}
                    disabled={!apiAvailable || detect.isPending}
                  >
                    {detect.isPending ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <ScanSearch className="mr-2 h-4 w-4" />
                    )}
                    {detect.isPending ? "Looking…" : "Look for more sensors"}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">
                Runs lm-sensors' detection on x86 devices to find motherboard fans, voltages and drive temperatures.
                Takes up to a few minutes.
              </TooltipContent>
            </Tooltip>
            <Button variant="outline" size="sm" onClick={() => query.refetch()} disabled={!apiAvailable || query.isFetching || detect.isPending}>
              {query.isFetching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Refresh
            </Button>
          </>
        }
      />

      {!data && (
        <Card>
          <CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground">
            {query.isError ? (
              <>
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                {!apiAvailable
                  ? "The manager isn't answering."
                  : query.error instanceof ApiError && query.error.status === 404
                    ? "This manager can't read sensors yet. Update Airwaves OS to see them."
                    : `Couldn't read the sensors${query.error?.message ? ` (${query.error.message})` : ""}. Try Refresh in a moment.`}
              </>
            ) : apiAvailable || (!apiResolved && !demoModeEnabled) ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Reading sensors…
              </>
            ) : (
              "Connect to an Airwaves OS device to see its sensors."
            )}
          </CardContent>
        </Card>
      )}

      {data && s && !demo && query.isError && (
        <div className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Couldn't refresh the sensors. Showing the readings from{" "}
          {new Date(data.read_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" })}.
        </div>
      )}

      {data && s && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            <StatTile
              label="CPU"
              icon={Cpu}
              value={s.cpu_temperature != null ? s.cpu_temperature.toFixed(1) : "–"}
              unit={s.cpu_temperature != null ? "°C" : undefined}
              hint={s.cpu_temperature != null ? "processor temperature" : "no CPU sensor"}
              tone={tone(cpuStatus(data))}
            />
            <StatTile
              label="Hottest"
              icon={Thermometer}
              value={s.hottest ? s.hottest.value.toFixed(1) : "–"}
              unit={s.hottest ? "°C" : undefined}
              hint={
                s.hottest
                  ? s.hottest.label === s.hottest.chip
                    ? s.hottest.chip
                    : `${s.hottest.chip}: ${s.hottest.label}`
                  : "no temperatures"
              }
            />
            <StatTile label="Fans" icon={Fan} value={s.fans} hint={`${s.voltages} ${s.voltages === 1 ? "voltage" : "voltages"}, ${s.temperatures} ${s.temperatures === 1 ? "temperature" : "temperatures"}`} />
            <StatTile
              label="Alerts"
              icon={AlertTriangle}
              value={s.critical + s.warnings}
              hint={
                s.critical
                  ? `${s.critical} critical`
                  : s.warnings
                    ? `${s.warnings} ${s.warnings === 1 ? "warning" : "warnings"}`
                    : "everything in range"
              }
              tone={s.critical ? "bad" : s.warnings ? "warn" : "good"}
            />
          </div>

          {data.throttling && <ThrottlingCard t={data.throttling} />}

          {data.chips.length === 0 && (
            <Card>
              <CardContent className="flex items-start gap-3 p-6 text-sm text-muted-foreground">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  This device doesn't report any sensors yet.{" "}
                  {data.arch.startsWith("x86")
                    ? "Use Look for more sensors to load the drivers for its CPU, drives and motherboard."
                    : "Virtual machines and some boards have none."}
                </span>
              </CardContent>
            </Card>
          )}

          {sections.map((sec) => (
            <section key={sec.category} className="space-y-3">
              <h2 className="flex items-center gap-2 text-lg font-semibold">
                <sec.icon className="h-4 w-4 text-muted-foreground" />
                {sec.title}
              </h2>
              <div className={cn("grid gap-4", sec.chips.length > 1 && "lg:grid-cols-2")}>
                {sec.chips.map((c) => (
                  <ChipCard key={c.id} chip={c} history={history} />
                ))}
              </div>
            </section>
          ))}

          {data.chips.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {SOURCE[data.source]} Limits come from each chip; where a chip sends none, Airwaves OS warns at 80 °C (drives
              60 °C) and calls 90 °C (drives 70 °C) critical.
            </p>
          )}
        </>
      )}
    </div>
  );
}
