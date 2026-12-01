import { useState } from "react";
import type React from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  CircuitBoard,
  Cpu,
  Hash,
  Info,
  Loader2,
  Radar,
  MapPin,
  MemoryStick,
  Radio as RadioIcon,
  Usb,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import RadioCard from "@/components/xng/RadioCard";
import { listJoin } from "@/components/xng/XngSteps";
import { MODE_GROUPS, SDR_TYPE_LABELS, modeInfo, planModes, type ModeId } from "@/components/xng/xngModel";
import { radioCapture } from "@/lib/sdrCapabilities";
import { portLabel } from "@/components/radios/serialModel";
import { SignalStatus } from "@/components/radios/SignalCheck";
import { useRunSignalCheck, useSignalChecks } from "@/hooks/useAirwavesApi";
import ModelPicker from "@/components/radios/ModelPicker";
import type { XngRadio } from "@/lib/api";
import { CPU_HEADROOM, WIZARD_MODES, busOf, canReceive, comfortableRadios } from "./setupPlan";
import type { GuidedSetup } from "./useGuidedSetup";

// ---------------------------------------------------------------------------
// Shared pieces

export function StepIntro({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {children && <p className="max-w-2xl text-sm text-muted-foreground">{children}</p>}
    </div>
  );
}

function Meter({ value, max, warnAt = 1 }: { value: number; max: number; warnAt?: number }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const over = max > 0 && value > max * warnAt;
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
      <div
        className={cn("h-full rounded-full transition-all", over ? "bg-amber-500" : "bg-primary")}
        style={{ width: `${Math.max(pct, value > 0 ? 3 : 0)}%` }}
      />
    </div>
  );
}

function Fact({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: React.ReactNode;
  detail?: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border/70 bg-card p-4">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="font-medium leading-snug">{value}</div>
        {detail && <div className="mt-0.5 text-xs text-muted-foreground">{detail}</div>}
      </div>
    </div>
  );
}

type CheckState = "ok" | "warn" | "info";

function CheckRow({ state, title, children }: { state: CheckState; title: string; children?: React.ReactNode }) {
  const Icon = state === "ok" ? CheckCircle2 : state === "warn" ? AlertTriangle : Info;
  return (
    <li className="flex items-start gap-3 py-3">
      <Icon
        className={cn(
          "mt-0.5 h-4 w-4 shrink-0",
          state === "ok" ? "text-emerald-500" : state === "warn" ? "text-amber-500" : "text-muted-foreground",
        )}
      />
      <div className="min-w-0 text-sm">
        <div className="font-medium">{title}</div>
        {children && <div className="mt-0.5 text-muted-foreground">{children}</div>}
      </div>
    </li>
  );
}

const fmtMemory = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(mb >= 10240 ? 0 : 1)} GB` : `${mb} MB`);

const usageLabel = (r: XngRadio): string => {
  switch (r.usage.state) {
    case "free":
      return "Free";
    case "xng":
      return "Used by xng";
    case "reclaimable":
      return `${r.usage.app_name ?? r.usage.app_id ?? "An app"} isn't using it`;
    case "in_use":
      return `Used by ${r.usage.app_name ?? r.usage.app_id ?? "another app"}`;
    case "conflict":
      return "Two apps claim it";
    case "ambiguous":
      return "Shares its serial with another radio";
    default:
      return "No decoder for it";
  }
};

// ---------------------------------------------------------------------------
// Step 1: look at the device

export function CheckStep({ g }: { g: GuidedSetup }) {
  const { setup, system, buses } = g;
  const host = setup.host;
  const radios = setup.radios;
  const comfortable = comfortableRadios(host);
  const shared = radios.filter((r) => r.device_type === "rtl_sdr").length > 1 && g.serialTrouble;
  const blocked = radios.filter((r) => ["in_use", "conflict", "ambiguous", "unsupported"].includes(r.usage.state));
  const loading = setup.radiosQuery.isLoading && !setup.demo;
  const busRows = (buses ?? []).filter((b) => b.radios.length > 0 || radios.length === 0);
  const byBus = new Map<string, XngRadio[]>();
  for (const r of radios) {
    const k = busOf(r, buses);
    byBus.set(k, [...(byBus.get(k) ?? []), r]);
  }
  const busKeys = Array.from(byBus.keys()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  // Antenna check: the manager can sample RTL-SDRs no app holds.
  const signalChecks = useSignalChecks(!setup.demo).data ?? {};
  const runSignalCheck = useRunSignalCheck();
  const [checkingAll, setCheckingAll] = useState(false);
  const checking = runSignalCheck.isPending ? runSignalCheck.variables : null;
  const checkable = radios.filter(
    (r) =>
      r.device_type === "rtl_sdr" &&
      (r.usage.state === "free" || (r.usage.state === "reclaimable" && r.usage.reason !== "idle")),
  );
  const checkAll = async () => {
    setCheckingAll(true);
    for (const r of checkable) {
      try {
        await runSignalCheck.mutateAsync(r.id);
      } catch {
        // The radio went away or the manager is too old: leave it unchecked.
      }
    }
    setCheckingAll(false);
  };
  const quiet = radios.filter((r) => signalChecks[r.id]?.status === "quiet");
  const heard = radios.filter((r) => signalChecks[r.id]?.status === "heard");

  return (
    <div className="space-y-8">
      <StepIntro title="Your device">
        What this device has to work with. Nothing is changed until the last step.
      </StepIntro>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Fact icon={CircuitBoard} label="Board" value={system?.model || system?.airwaves_board || "Unknown"} detail={system?.architecture} />
        <Fact
          icon={Cpu}
          label="Processor"
          value={host ? `${host.cpus} core${host.cpus === 1 ? "" : "s"}` : system ? `${system.cpu_cores} cores` : "…"}
          detail={system?.cpu_model}
        />
        <Fact icon={MemoryStick} label="Memory" value={host?.memory_mb ? fmtMemory(host.memory_mb) : "…"} />
        <Fact
          icon={RadioIcon}
          label="Radios"
          value={loading ? "Looking…" : `${radios.length} found`}
          detail={busKeys.length ? `on ${busKeys.length} USB bus${busKeys.length === 1 ? "" : "es"}` : undefined}
        />
      </div>

      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold">Radios by USB bus</h3>
            {!setup.demo && checkable.length > 0 && (
              <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={checkAll} disabled={checkingAll || !!checking}>
                {checkingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />}
                {checkingAll ? "Listening…" : `Check antenna${checkable.length === 1 ? "" : "s"}`}
              </Button>
            )}
          </div>
          {loading ? (
            <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" /> Looking for radios…
            </div>
          ) : radios.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center">
              <RadioIcon className="mx-auto h-8 w-8 text-muted-foreground/60" />
              <p className="mt-3 font-medium">No radios found</p>
              <p className="mt-1 text-sm text-muted-foreground">Plug in an SDR; it shows up here within a few seconds.</p>
            </div>
          ) : (
            busKeys.map((k) => {
              const info = buses?.find((b) => String(b.bus) === k);
              return (
                <div key={k} className="rounded-xl border border-border/70 bg-card" data-usb-bus={k}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5 text-xs text-muted-foreground">
                    <span className="flex items-center gap-2 font-medium text-foreground">
                      <Usb className="h-3.5 w-3.5" />
                      {info ? `USB ${info.version} bus ${k}` : `USB bus ${k}`}
                    </span>
                    <span>{info ? `${info.controller_name}${info.budget_mbps ? ` · about ${info.budget_mbps} MB/s` : ""}` : ""}</span>
                  </div>
                  <ul className="divide-y divide-border/60">
                    {byBus.get(k)!.map((r) => {
                      const cap = radioCapture(r);
                      return (
                        <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
                          <div className="min-w-0">
                            <div className="truncate font-medium">{r.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {cap.model_name || SDR_TYPE_LABELS[r.device_type]} · {cap.usable_mhz} MHz wide
                              {r.serial ? ` · serial ${r.serial}` : ""}
                              {portLabel(r) ? ` · ${portLabel(r)}` : ""}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {checking === r.id ? (
                              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Listening…
                              </span>
                            ) : (
                              signalChecks[r.id] && <SignalStatus check={signalChecks[r.id]} />
                            )}
                            {!setup.demo && (
                              <ModelPicker
                                choiceOnly
                                radioId={r.id}
                                vendorId={r.vendor_id}
                                productId={r.product_id}
                                model={r.capture?.model}
                              />
                            )}
                            <span
                              className={cn(
                                "rounded-full px-2.5 py-0.5 text-xs",
                                r.usage.state === "free" || r.usage.state === "xng"
                                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                  : r.usage.state === "reclaimable"
                                    ? "bg-sky-500/10 text-sky-700 dark:text-sky-300"
                                    : "bg-muted text-muted-foreground",
                              )}
                            >
                              {usageLabel(r)}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })
          )}
          {busRows.length === 0 && !g.busesLoading && radios.length > 0 && !setup.demo && !buses && (
            <p className="text-xs text-muted-foreground">
              This device's software doesn't list its USB buses yet, so buses are read from the radios' ports.
            </p>
          )}
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Checks</h3>
          <ul className="divide-y divide-border/60 rounded-xl border border-border/70 bg-card px-4">
            {comfortable != null && (
              <CheckRow
                state={radios.length > comfortable ? "warn" : "ok"}
                title={`Room for about ${comfortable} radio${comfortable === 1 ? "" : "s"}`}
              >
                With one mode each, leaving {Math.round((1 - CPU_HEADROOM) * 100)}% of the processor spare.
              </CheckRow>
            )}
            <CheckRow state={setup.location ? "ok" : "info"} title={setup.location ? "Location is set" : "No location yet"}>
              {setup.location ? (
                "Used to find nearby ATC channels."
              ) : (
                <>
                  ATC audio needs it to find nearby channels. <Link href="/settings" className="underline">Set it in Settings</Link>.
                </>
              )}
            </CheckRow>
            {quiet.length > 0 && (
              <CheckRow state="warn" title={`${quiet.length} radio${quiet.length === 1 ? " hears" : "s hear"} nothing`}>
                {listJoin(quiet.map((r) => r.name))}: nothing but noise where they were checked. Check the antenna and its cable.
              </CheckRow>
            )}
            {quiet.length === 0 && heard.length > 0 && (
              <CheckRow state="ok" title="Antennas are picking up signals">
                {heard.length} radio{heard.length === 1 ? "" : "s"} checked.
              </CheckRow>
            )}
            {shared && (
              <CheckRow state="warn" title="Some radios share a serial">
                The wizard can give each its own, so modes stay on the right radio after a reboot.
              </CheckRow>
            )}
            {g.reclaimable.length > 0 && (
              <CheckRow state="info" title={`${g.reclaimable.length} radio${g.reclaimable.length === 1 ? "" : "s"} idle in other apps`}>
                The plan can take them over; you choose on the next step.
              </CheckRow>
            )}
            {blocked.length > 0 && (
              <CheckRow state="info" title={`${blocked.length} radio${blocked.length === 1 ? "" : "s"} left alone`}>
                {listJoin(blocked.map((r) => `${r.name} (${usageLabel(r).toLowerCase()})`))}.
              </CheckRow>
            )}
            {host?.usbfs_memory_mb != null && host.usbfs_memory_mb > 0 && host.usbfs_memory_mb < 64 && radios.length > 3 && (
              <CheckRow state="warn" title="USB buffer limit is low">
                {host.usbfs_memory_mb} MB is too little for {radios.length} radios. Restart the device to apply the higher limit.
              </CheckRow>
            )}
            {!setup.sharedRadios && radios.length > 0 && (
              <CheckRow state="info" title="One mode per radio">
                This xng version runs one mode on each radio. Update xng to share wide radios between modes.
              </CheckRow>
            )}
            {setup.installed && (
              <CheckRow state="info" title="xng is already set up">
                Applying the plan replaces its radio settings. The station ID and sharing choices are kept.
              </CheckRow>
            )}
          </ul>
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 2: what to receive

export function ModesStep({ g }: { g: GuidedSetup }) {
  const radios = g.candidates;
  const [showMore, setShowMore] = useState(false);
  const groups = MODE_GROUPS.filter((grp) => showMore || !grp.more);
  const modesIn = (group: string) =>
    WIZARD_MODES.map((id) => modeInfo(id)!).filter((m) => m.group === group);
  const hidden = MODE_GROUPS.filter((grp) => grp.more).flatMap((grp) => modesIn(grp.id));
  const hiddenOn = hidden.filter((m) => g.interests.includes(m.id)).length;

  return (
    <div className="space-y-8">
      <StepIntro title="What would you like to receive?">
        Turn on what your antennas are for. The wizard puts each on the radio that suits it best, and shares a wide
        radio between modes when there aren't enough to go round.
      </StepIntro>

      {g.reclaimable.length > 0 && (
        <div className="flex items-start justify-between gap-6 rounded-xl border border-border/70 bg-card p-4">
          <div className="text-sm">
            <Label htmlFor="take-idle" className="font-semibold">
              Use radios other apps aren't using
            </Label>
            <p className="mt-1 text-muted-foreground">
              {listJoin(g.reclaimable.map((r) => `${r.name} (${r.usage.app_name ?? r.usage.app_id})`))}. Those apps stay
              installed and start again once they get a radio back.
            </p>
          </div>
          <Switch id="take-idle" checked={g.takeIdle} onCheckedChange={g.setTakeIdle} />
        </div>
      )}

      {groups.map((grp) => (
        <section key={grp.id} className="space-y-3">
          <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{grp.label}</h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {modesIn(grp.id).map((m) => {
              const able = canReceive(radios, m.id);
              const on = g.interests.includes(m.id);
              return (
                <label
                  key={m.id}
                  htmlFor={`mode-${m.id}`}
                  data-mode={m.id}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors",
                    on ? "border-primary/50 bg-primary/5" : "border-border/70 bg-card hover:border-border",
                    !able && "cursor-not-allowed opacity-55",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-medium">{m.label}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{m.band}</span>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{m.description}</p>
                    {able && m.needs && <p className="mt-2 text-xs text-muted-foreground">Needs {m.needs.charAt(0).toLowerCase() + m.needs.slice(1)}</p>}
                    {!able && <p className="mt-2 text-xs text-muted-foreground">None of these radios tunes it.</p>}
                  </div>
                  <Switch
                    id={`mode-${m.id}`}
                    checked={on && able}
                    disabled={!able}
                    onCheckedChange={(v) => g.toggleInterest(m.id as ModeId, v)}
                    className="mt-0.5"
                  />
                </label>
              );
            })}
          </div>
        </section>
      ))}
      <Button variant="ghost" size="sm" onClick={() => setShowMore((v) => !v)}>
        {showMore ? "Fewer modes" : `More modes: navaids, amateur, mesh, paging and rail${hiddenOn ? ` (${hiddenOn} on)` : ""}`}
      </Button>
      <p className="text-xs text-muted-foreground">
        VOR, ILS, DME and Inmarsat Aero need channel lists of your own; add them on the xng page after setup.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 3: the plan

export function PlanStep({ g }: { g: GuidedSetup }) {
  const { setup, load, notes, proposal } = g;
  const host = setup.host;
  const [open, setOpen] = useState<string | null>(null);
  const planned = setup.radios.filter((r) => g.candidates.some((c) => c.id === r.id));
  const using = planned.filter((r) => setup.plans[r.id]?.use);
  const spare = planned.filter((r) => !setup.plans[r.id]?.use);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <StepIntro title="Your plan">
          {using.length
            ? `${using.length} radio${using.length === 1 ? "" : "s"} with ${listJoin(
                Array.from(new Set(using.flatMap((r) => planModes(setup.plans[r.id]).map((m) => modeInfo(m.mode)?.short ?? m.mode)))),
              )}. Open a radio to change its mode, channels or gain.`
            : "Turn on at least one mode on the previous step."}
        </StepIntro>
        <Button variant="outline" size="sm" onClick={g.replan}>
          Start the plan over
        </Button>
      </div>

      <div className="grid gap-3 md:grid-cols-[1fr_1fr]" data-plan-load>
        <div className="space-y-2 rounded-xl border border-border/70 bg-card p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 font-medium">
              <Cpu className="h-4 w-4 text-muted-foreground" /> Processor
            </span>
            <span className="text-muted-foreground">
              about {load.cores.toFixed(1)} of {host?.cpus ?? "?"} cores
            </span>
          </div>
          <Meter value={load.cores} max={(host?.cpus ?? 1) * CPU_HEADROOM} />
          <div className="flex items-center justify-between pt-2 text-sm">
            <span className="flex items-center gap-2 font-medium">
              <MemoryStick className="h-4 w-4 text-muted-foreground" /> Memory
            </span>
            <span className="text-muted-foreground">
              about {fmtMemory(load.memoryMb)}
              {host?.memory_mb ? ` of ${fmtMemory(host.memory_mb)}` : ""}
            </span>
          </div>
          <Meter value={load.memoryMb} max={(host?.memory_mb || load.memoryMb) * 0.8} />
        </div>
        <div className="space-y-3 rounded-xl border border-border/70 bg-card p-4">
          {load.buses.length === 0 && <div className="text-sm text-muted-foreground">No radios streaming yet.</div>}
          {load.buses.map((b) => (
            <div key={b.bus} className="space-y-1.5">
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 font-medium">
                  <Usb className="h-4 w-4 text-muted-foreground" /> {b.label}
                </span>
                <span className="text-muted-foreground">
                  {b.mbps.toFixed(1)} of {b.budget} MB/s · {b.radios.length} radio{b.radios.length === 1 ? "" : "s"}
                </span>
              </div>
              <Meter value={b.mbps} max={b.budget} />
            </div>
          ))}
        </div>
      </div>

      {(notes.length > 0 || proposal.unplaced.length > 0) && (
        <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm" data-plan-notes>
          {proposal.unplaced.map((u) => (
            <div key={u.mode} className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span className="text-muted-foreground">
                <span className="font-medium text-foreground">{modeInfo(u.mode)?.short ?? u.mode} isn't in the plan.</span> {u.reason}
              </span>
            </div>
          ))}
          {notes.map((n) => (
            <div key={n.text} className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span className="text-muted-foreground">{n.text}</span>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-4">
        {[...using, ...spare].map((r) =>
          setup.plans[r.id] ? (
            <RadioCard
              key={r.id}
              radio={r}
              plan={setup.plans[r.id]}
              onChange={(patch) => setup.setPlan(r.id, patch)}
              reclaimed={!!setup.reclaimed[r.id]}
              onReclaim={(take) => setup.setReclaim(r.id, take)}
              expanded={open === r.id}
              onExpand={(v) => setOpen(v ? r.id : null)}
              sharedRadios={setup.sharedRadios}
            />
          ) : null,
        )}
        {spare.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {spare.length === 1 ? "One radio is" : `${spare.length} radios are`} spare. Turn on another mode, or switch a
            spare radio on above to give it a job.
          </p>
        )}
      </div>

      <SerialsSection g={g} />
    </div>
  );
}

function SerialsSection({ g }: { g: GuidedSetup }) {
  if (g.serialRows.length === 0 || g.setup.demo) return null;
  return (
    <section className="space-y-4 rounded-xl border border-border/70 bg-card p-5" data-serials>
      <div className="flex items-start justify-between gap-6">
        <div className="flex items-start gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <Hash className="h-5 w-5" />
          </div>
          <div>
            <Label htmlFor="serialize" className="text-sm font-semibold">
              Give each RTL-SDR its own serial
            </Label>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Named after what the radio does, so each keeps its job after a reboot or a replug, whatever port it ends
              up in. {g.serialTrouble ? "Some of these radios have a factory or shared serial." : "Optional: these radios already have serials of their own."}
            </p>
          </div>
        </div>
        <Switch id="serialize" checked={g.serialsOn} onCheckedChange={(v) => g.setSerialize(v)} className="mt-1" />
      </div>
      {g.serialsOn && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Style:</span>
            {(
              [
                ["prefix", "ACARS-01"],
                ["range", "101"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => g.setSerialStyle(id)}
                className={cn(
                  "rounded-full border px-3 py-1 font-mono text-xs transition-colors",
                  g.serialStyle === id ? "border-primary bg-primary/10 text-primary" : "border-border/70 text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
            <Link href="/devices" className="ml-auto text-xs text-muted-foreground underline">
              Other schemes on the Radios page
            </Link>
          </div>
          <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
            {g.serialRows.map((row) => (
              <li key={row.radio.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <span className="min-w-0 truncate">
                  {row.radio.name}
                  <span className="ml-2 text-xs text-muted-foreground">{portLabel(row.radio)}</span>
                </span>
                <span className="flex items-center gap-2 font-mono text-xs">
                  <span className="text-muted-foreground">{row.radio.serial || "none"}</span>
                  <span aria-hidden>→</span>
                  <span className={cn(row.problem ? "text-destructive" : row.changed ? "text-foreground" : "text-muted-foreground")}>
                    {row.serial}
                  </span>
                </span>
                {row.problem && <span className="w-full text-xs text-destructive">{row.problem}</span>}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Writing serials stops the apps using these radios for a moment. A radio that doesn't show its new serial
            needs unplugging and plugging back in.
          </p>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Last step: review and apply

type ActionState = "todo" | "running" | "done" | "failed" | "skipped";

function ActionRow({ state, title, detail }: { state: ActionState; title: string; detail?: React.ReactNode }) {
  const Icon =
    state === "done" ? CheckCircle2 : state === "running" ? Loader2 : state === "failed" ? XCircle : CircleDashed;
  return (
    <li className="flex items-start gap-3 py-3.5" data-action-state={state}>
      <Icon
        className={cn(
          "mt-0.5 h-5 w-5 shrink-0",
          state === "done" && "text-emerald-500",
          state === "running" && "animate-spin text-primary",
          state === "failed" && "text-destructive",
          (state === "todo" || state === "skipped") && "text-muted-foreground/60",
        )}
      />
      <div className="min-w-0 text-sm">
        <div className={cn("font-medium", state === "skipped" && "text-muted-foreground line-through")}>{title}</div>
        {detail && <div className="mt-0.5 text-muted-foreground">{detail}</div>}
      </div>
    </li>
  );
}

export function ApplyStep({ g }: { g: GuidedSetup }) {
  const { setup, phase } = g;
  const using = setup.active;
  const serials = g.serialChanges.length;
  const order: Record<string, number> = { idle: 0, serials: 1, refresh: 2, xng: 3, done: 4, error: -1 };
  const at = order[phase];
  const failedAt = phase === "error" ? (g.serialResult ? 3 : serials ? 1 : 3) : null;
  const stateOf = (step: number): ActionState => {
    if (failedAt != null) return step < failedAt ? "done" : step === failedAt ? "failed" : "todo";
    if (at >= step + 1 || (step === 1 && at >= 2)) return "done";
    return at === step || (step === 1 && at === 2) ? "running" : "todo";
  };
  // "ACARS, VDL2 + ATC and ATC on 3 radios": each radio's modes, the same ones counted once.
  const counts = new Map<string, number>();
  for (const r of using) {
    const label = planModes(setup.plans[r.id]).map((m) => modeInfo(m.mode)?.short ?? m.mode).join(" + ");
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const modes = Array.from(counts.entries()).map(([label, n]) => (n > 1 ? `${label} on ${n} radios` : label));
  const replug = g.serialResult?.results.filter((r) => r.status === "replug") ?? [];

  return (
    <div className="space-y-8">
      <StepIntro title={phase === "done" ? "All set" : "Review and apply"}>
        {phase === "done"
          ? `xng is ${g.wasInstalled ? "running with the new plan" : "starting"}. Messages show up under Live messages within a minute or two.`
          : "These run in order. You can come back to this wizard, or change any of it on the xng page, at any time."}
      </StepIntro>

      <ol className="divide-y divide-border/60 rounded-xl border border-border/70 bg-card px-5">
        {serials > 0 ? (
          <ActionRow
            state={stateOf(1)}
            title={`Write ${serials} serial${serials === 1 ? "" : "s"}`}
            detail={listJoin(g.serialChanges.map((r) => `${r.radio.serial || "none"} → ${r.serial}`))}
          />
        ) : (
          <ActionRow state="skipped" title="Write serials" detail="Not needed." />
        )}
        {setup.reclaim.length > 0 && (
          <ActionRow
            state={stateOf(3)}
            title={`Take ${setup.reclaim.length} radio${setup.reclaim.length === 1 ? "" : "s"} from idle apps`}
            detail={listJoin(
              setup.radios
                .filter((r) => setup.reclaim.includes(r.id))
                .map((r) => `${r.name} from ${r.usage.app_name ?? r.usage.app_id}`),
            )}
          />
        )}
        <ActionRow
          state={stateOf(3)}
          title={`${setup.installed ? "Restart" : "Install"} xng on ${using.length} radio${using.length === 1 ? "" : "s"}`}
          detail={modes.length ? listJoin(modes) : undefined}
        />
        {setup.airband && (
          <ActionRow
            state={stateOf(3)}
            title={`Listen to ${setup.channels.length} ATC channel${setup.channels.length === 1 ? "" : "s"}`}
            detail={setup.atcFeed ? "Audio shared with the ATC network." : "Audio kept on this device."}
          />
        )}
        <ActionRow
          state={stateOf(3)}
          title={setup.feed ? `Share decoded messages as ${setup.env.XNG_STATION_ID || "your station"}` : "Keep decoded messages on this device"}
          detail={setup.feed ? "Change sharing at any time on the xng page." : undefined}
        />
      </ol>

      {g.error && (
        <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>{g.error}</div>
        </div>
      )}
      {replug.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span className="text-muted-foreground">
            Unplug {replug.length === 1 ? "one radio" : `${replug.length} radios`} and plug{" "}
            {replug.length === 1 ? "it" : "them"} back in to finish the new serial: {listJoin(replug.map((r) => r.serial))}.
          </span>
        </div>
      )}
      {phase === "done" && (
        <div className="flex flex-wrap gap-3">
          <Button asChild>
            <Link href="/messages">Live messages</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/airframes">xng settings</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/">Overview</Link>
          </Button>
        </div>
      )}
      {phase === "idle" && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <MapPin className="h-3.5 w-3.5" /> Station ID {setup.env.XNG_STATION_ID || "not set"}
          {setup.deviceName ? ` on ${setup.deviceName}` : ""}.
        </p>
      )}
    </div>
  );
}
