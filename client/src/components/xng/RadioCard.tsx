import { useState } from "react";
import { Link } from "wouter";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ChevronDown, Info, Layers, Lock, Plus, Radio as RadioIcon, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { XngRadio } from "@/lib/api";
import { radioCapture } from "@/lib/sdrCapabilities";
import {
  MAX_MODES_PER_RADIO,
  MODES,
  MODE_GROUPS,
  SDR_TYPE_LABELS,
  canShare,
  channelProblem,
  companionOptions,
  maxGain,
  modeInfo,
  normalizeMhz,
  planModes,
  radioFit,
  type ExtraMode,
  type ModeId,
  type ModeInfo,
  type RadioFit,
  type RadioPlan,
} from "./xngModel";

const DESTINATION_LABEL = {
  airframes: "Shared with Airframes",
  atc: "ATC audio",
  local: "This device only",
} as const;

const DESTINATION_TONE = {
  airframes: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
  atc: "bg-sky-500/10 text-sky-600 dark:text-sky-300",
  local: "bg-muted text-muted-foreground",
} as const;

function UsageBadge({ radio }: { radio: XngRadio }) {
  const app = radio.usage.app_name || radio.usage.app_id;
  switch (radio.usage.state) {
    case "free":
      return <Badge className="border-0 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300">Free</Badge>;
    case "xng":
      return <Badge className="border-0 bg-primary/12 text-primary">Used by xng</Badge>;
    case "reclaimable":
      return (
        <Badge className="border-0 bg-amber-500/12 text-amber-600 dark:text-amber-300">
          {radio.usage.reason === "idle" ? `${app} is idle` : `${app} is stopped`}
        </Badge>
      );
    case "in_use":
      return <Badge variant="outline">In use by {app}</Badge>;
    case "conflict":
      return <Badge variant="destructive">Claimed by {app}</Badge>;
    case "ambiguous":
      return <Badge variant="destructive">Duplicate serial</Badge>;
    default:
      return <Badge variant="outline">Not supported by xng</Badge>;
  }
}

/** Why a radio is out of reach, with the way to free it. */
function Blocked({ radio }: { radio: XngRadio }) {
  const app = radio.usage.app_name || radio.usage.app_id || "another app";
  const text =
    radio.usage.state === "in_use"
      ? `${app} is running on this radio. Stop it in My apps and it shows up here as a radio xng can take.`
      : radio.usage.state === "conflict"
        ? `More than one app is set to use this radio (${app}). Sort it out on the Radios page first.`
        : radio.usage.state === "ambiguous"
          ? "Another radio has the same serial number, so apps can't tell them apart. Give one a unique serial on the Radios page."
          : radio.usage.reason === "missing_airspyhf_driver"
            ? "This xng image lacks the Airspy HF+ driver. Choose another radio or update to an image with native HF+ support."
            : "xng has no driver for this radio.";
  const link =
    radio.usage.state === "in_use"
      ? { href: "/apps", label: "Open My apps" }
      : radio.usage.state === "conflict" || radio.usage.state === "ambiguous"
        ? { href: "/devices", label: "Open Radios" }
        : null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
      <span className="flex items-start gap-2">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" />
        {text}
      </span>
      {link && (
        <Link href={link.href} className="text-sm font-medium text-primary hover:underline">
          {link.label}
        </Link>
      )}
    </div>
  );
}

/** A mode's channel presets and custom list. */
function ChannelPicker({
  info,
  preset,
  channels,
  onChange,
  compact,
}: {
  info: ModeInfo;
  preset: string;
  channels: string[];
  onChange: (patch: { preset?: string; channels?: string[] }) => void;
  compact?: boolean;
}) {
  const [draft, setDraft] = useState("");
  if (!((info.presets?.length ?? 0) > 0 || info.channelsRequired)) return null;
  const problem = preset === "custom" ? channelProblem(info.id, channels) : null;
  const pickPreset = (id: string) => {
    if (id === "custom") {
      onChange({ preset: "custom" });
      return;
    }
    const p = info.presets?.find((x) => x.id === id);
    onChange({ preset: id, channels: p?.channels ?? [] });
  };
  const addChannel = () => {
    const mhz = normalizeMhz(draft);
    if (!mhz || channels.includes(mhz)) return;
    onChange({ preset: "custom", channels: [...channels, mhz].sort((a, b) => Number(a) - Number(b)) });
    setDraft("");
  };
  const chip = (id: string, label: string) => (
    <button
      key={id}
      type="button"
      onClick={() => pickPreset(id)}
      className={cn(
        "rounded-full border px-3.5 py-1.5 text-sm transition-colors",
        compact && "px-3 py-1 text-xs",
        preset === id ? "border-primary bg-primary/10 text-primary" : "border-border/70 text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
  return (
    <div className="space-y-3">
      {!compact && <div className="text-sm font-medium">Channels</div>}
      {info.channelHint && <p className="text-sm text-muted-foreground">{info.channelHint}</p>}
      <div className={cn("flex flex-wrap gap-2", info.channelsRequired && !info.presets?.length && "hidden")}>
        {(info.presets ?? []).map((p) => chip(p.id, p.label))}
        {info.custom && chip("custom", "Custom")}
      </div>
      {preset !== "custom" ? (
        <p className={cn("text-sm text-muted-foreground", compact && "text-xs")}>
          {info.presets?.find((p) => p.id === preset)?.hint ?? ""}
          {channels.length > 0 && <span className="mt-1 block font-mono text-xs">{channels.join("  ")}</span>}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {channels.map((c) => (
              <span
                key={c}
                className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/30 py-1 pl-2.5 pr-1 font-mono text-sm"
              >
                {c}
                <button
                  type="button"
                  aria-label={`Remove ${c}`}
                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => onChange({ channels: channels.filter((x) => x !== c) })}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
            {channels.length === 0 && (
              <span className="text-sm text-muted-foreground">
                {info.channelsRequired ? "No channels yet." : "No channels yet: xng uses its plan until you add some."}
              </span>
            )}
          </div>
          <div className="flex max-w-sm gap-2">
            <Input
              value={draft}
              inputMode="decimal"
              placeholder="Frequency in MHz"
              aria-label={`Add a ${info.short} channel in MHz`}
              onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ""))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addChannel();
                }
              }}
            />
            <Button type="button" variant="outline" onClick={addChannel} disabled={!normalizeMhz(draft)}>
              <Plus className="mr-1 h-4 w-4" /> Add
            </Button>
          </div>
          <p className={cn("text-xs", problem ? "text-destructive" : "text-muted-foreground")}>
            {problem ?? `One radio hears ${info.short} channels within ${info.span ?? 1.9} MHz of each other.`}
          </p>
        </div>
      )}
    </div>
  );
}

/** How much of the radio's capture its modes take. */
function CaptureMeter({ fit, modelName }: { fit: RadioFit; modelName: string }) {
  const pct = fit.usable > 0 ? Math.min(100, (fit.span / fit.usable) * 100) : 0;
  return (
    <div className="space-y-1.5" data-capture>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {fit.fits
            ? `Uses ${fit.span.toFixed(1)} of ${fit.usable.toFixed(1)} MHz this ${modelName} captures at once`
            : `Needs ${fit.span.toFixed(1)} MHz; one ${modelName} capture holds ${fit.usable.toFixed(1)} MHz`}
        </span>
        <span className="font-mono">
          {fit.lo.toFixed(3)} to {fit.hi.toFixed(3)} MHz
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full", fit.fits ? (pct > 85 ? "bg-amber-500" : "bg-primary") : "bg-destructive")}
          style={{ width: `${fit.fits ? Math.max(pct, 4) : 100}%` }}
        />
      </div>
    </div>
  );
}

/** Other modes on the same radio: what's added and what would fit. */
function SharedModes({
  radio,
  plan,
  onChange,
  sharedRadios,
}: {
  radio: XngRadio;
  plan: RadioPlan;
  onChange: (patch: Partial<RadioPlan>) => void;
  sharedRadios: boolean;
}) {
  const capture = radioCapture(radio);
  const fit = radioFit(radio, planModes(plan));
  const options = companionOptions(radio, plan);
  const full = plan.extra.length + 1 >= MAX_MODES_PER_RADIO;
  const setExtra = (i: number, patch: Partial<ExtraMode>) =>
    onChange({ extra: plan.extra.map((e, k) => (k === i ? { ...e, ...patch } : e)) });
  const add = (mode: ModeId) =>
    onChange({ extra: [...plan.extra, { mode, preset: "auto", channels: [] }] });
  if (!canShare(plan.mode)) {
    return (
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {modeInfo(plan.mode)?.short} decodes this radio's whole capture, so it can't share the radio with another mode.
      </p>
    );
  }
  if (plan.extra.length === 0 && options.length === 0) return null;
  return (
    <div className="space-y-3 rounded-lg border border-dashed border-border/80 p-4" data-shared-modes>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-sm font-medium">
            <Layers className="h-4 w-4 text-muted-foreground" /> Also on this radio
          </div>
          <p className="mt-0.5 max-w-xl text-xs text-muted-foreground">
            Modes whose channels sit close together can share one capture. Each extra mode costs some CPU.
          </p>
        </div>
      </div>
      {!sharedRadios && (
        <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          This device's xng can only run one mode per radio. Update xng to share a radio.
        </p>
      )}
      {plan.extra.map((e, i) => {
        const m = modeInfo(e.mode);
        if (!m) return null;
        return (
          <div key={e.mode} className="space-y-3 rounded-md bg-muted/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm">
                <span className="whitespace-nowrap rounded-md bg-primary/10 px-2 py-0.5 font-medium text-primary">{m.label}</span>
                <span className="whitespace-nowrap text-xs text-muted-foreground">{m.band}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", DESTINATION_TONE[m.destination])}>
                  {DESTINATION_LABEL[m.destination]}
                </span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onChange({ extra: plan.extra.filter((_, k) => k !== i) })}
                aria-label={`Remove ${m.label}`}
              >
                <X className="mr-1 h-3.5 w-3.5" /> Remove
              </Button>
            </div>
            {e.mode === "airband" ? (
              <p className="text-xs text-muted-foreground">You'll pick the ATC channels near you in a later step.</p>
            ) : (
              <ChannelPicker info={m} preset={e.preset} channels={e.channels} onChange={(patch) => setExtra(i, patch)} compact />
            )}
          </div>
        );
      })}
      {plan.extra.length > 0 && <CaptureMeter fit={fit} modelName={capture.model_name} />}
      {options.length > 0 && !full && (
        <div className="flex flex-wrap gap-2">
          {options.map((o) => {
            const m = modeInfo(o.mode)!;
            return (
              <button
                key={o.mode}
                type="button"
                disabled={!o.fit.fits}
                onClick={() => add(o.mode)}
                title={
                  o.fit.fits
                    ? undefined
                    : `${m.short} needs ${o.fit.span.toFixed(1)} MHz with the other modes; this radio holds ${o.fit.usable.toFixed(1)} MHz`
                }
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors",
                  o.fit.fits
                    ? o.suggested
                      ? "border-primary/50 bg-primary/5 text-foreground hover:bg-primary/10"
                      : "border-border/70 text-muted-foreground hover:text-foreground"
                    : "cursor-not-allowed border-border/50 text-muted-foreground/60",
                )}
              >
                <Plus className="h-3.5 w-3.5" />
                {m.short}
                {o.suggested && <span className="text-[11px] font-medium text-primary">Fits</span>}
                {!o.fit.fits && <span className="text-[11px]">needs {o.fit.span.toFixed(1)} MHz</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface RadioCardProps {
  radio: XngRadio;
  plan: RadioPlan;
  onChange: (patch: Partial<RadioPlan>) => void;
  /** The user agreed to take this radio from its app. */
  reclaimed: boolean;
  onReclaim: (take: boolean) => void;
  /** Settings open; otherwise a one-line summary. */
  expanded: boolean;
  onExpand: (open: boolean) => void;
  /** The device's xng can run several modes on one radio. */
  sharedRadios?: boolean;
}

export default function RadioCard({
  radio,
  plan,
  onChange,
  reclaimed,
  onReclaim,
  expanded,
  onExpand,
  sharedRadios = false,
}: RadioCardProps) {
  const [confirming, setConfirming] = useState(false);
  const usable = radio.usage.state === "free" || radio.usage.state === "xng" || (radio.usage.state === "reclaimable" && reclaimed);
  const reclaimable = radio.usage.state === "reclaimable";
  const app = radio.usage.app_name || radio.usage.app_id || "the other app";
  const info = modeInfo(plan.mode);
  const typeLabel = SDR_TYPE_LABELS[radio.device_type] ?? radio.device_type;
  const supported = MODES.filter((m) => radio.modes.includes(m.id));
  const moreGroups = new Set(MODE_GROUPS.filter((g) => g.more).map((g) => g.id));
  const moreCount = supported.filter((m) => moreGroups.has(m.group)).length;
  const [moreOpen, setShowMore] = useState(false);
  // The current mode stays in view even when it is one of the less common ones.
  const showMore = moreOpen || (!!info && moreGroups.has(info.group));
  const active = usable && plan.use;

  const pickMode = (mode: ModeId) =>
    onChange({
      mode,
      preset: modeInfo(mode)?.channelsRequired ? "custom" : "auto",
      channels: [],
      // Extra modes stay unless the new mode can't share, or is one of them.
      extra: canShare(mode) ? plan.extra.filter((e) => e.mode !== mode) : [],
    });

  return (
    <div
      className={cn(
        "rounded-xl border bg-card transition-colors",
        active ? "border-primary/50 shadow-sm" : "border-border/70",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-4 p-5">
        <div className="flex min-w-0 items-start gap-4">
          <div
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg",
              active ? "bg-primary/12 text-primary" : "bg-muted text-muted-foreground",
            )}
          >
            <RadioIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{radio.name}</span>
              <UsageBadge radio={radio} />
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span>{typeLabel}</span>
              {radio.serial && <span className="font-mono">Serial {radio.serial}</span>}
              {radio.usb_port ? <span>USB port {radio.usb_port}</span> : radio.usb && <span>{radio.usb}</span>}
            </div>
          </div>
        </div>
        {usable && (
          <div className="flex items-center gap-3">
            <Label htmlFor={`use-${radio.id}`} className="text-sm text-muted-foreground">
              Use with xng
            </Label>
            <Switch
              id={`use-${radio.id}`}
              checked={plan.use}
              onCheckedChange={(v) => {
                onChange({ use: v });
                if (v) onExpand(true);
              }}
            />
          </div>
        )}
      </div>

      {reclaimable && !reclaimed && (
        <div className="mx-5 mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3">
          <p className="max-w-xl text-sm text-muted-foreground">
            {radio.usage.reason === "idle"
              ? `${app} has this radio but hasn't decoded anything in the last hour.`
              : `${app} has this radio but isn't running.`}{" "}
            xng can take it over.
          </p>
          <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
            Use this radio
          </Button>
        </div>
      )}
      {reclaimable && reclaimed && (
        <div className="mx-5 mb-4 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-600 dark:text-amber-300">
          <span>
            {radio.usage.reason === "idle" ? `${app} will be stopped` : `${app} stays stopped`} and gives this radio to xng.
          </span>
          <Button variant="ghost" size="sm" onClick={() => onReclaim(false)}>
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Leave it with {app}
          </Button>
        </div>
      )}
      {!usable && !reclaimable && (
        <div className="px-5 pb-5">
          <Blocked radio={radio} />
        </div>
      )}

      {active && !expanded && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 px-5 py-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded-md bg-primary/10 px-2.5 py-1 font-medium text-primary">
              {[info?.label ?? plan.mode, ...plan.extra.map((e) => modeInfo(e.mode)?.short ?? e.mode)].join(" + ")}
            </span>
            <span className="text-muted-foreground">
              {plan.mode === "airband"
                ? "ATC channels in a later step"
                : info?.wideband
                  ? info.band
                  : plan.channels.length
                    ? `${info?.presets?.find((p) => p.id === plan.preset)?.label ?? "Custom"}: ${plan.channels.length} channels`
                    : "Automatic channels"}
              {" · "}
              {plan.gain == null ? "automatic gain" : `${plan.gain.toFixed(1)} dB`}
            </span>
            {info && (
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", DESTINATION_TONE[info.destination])}>
                {DESTINATION_LABEL[info.destination]}
              </span>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={() => onExpand(true)}>
            Change
          </Button>
        </div>
      )}

      {active && expanded && (
        <div className="space-y-6 border-t border-border/60 p-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-medium">What should it listen to?</div>
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Shared with Airframes
              </span>
            </div>
            <div className="space-y-4">
              {MODE_GROUPS.filter((g) => !g.more || showMore).map((g) => {
                const list = supported.filter((m) => m.group === g.id);
                if (list.length === 0) return null;
                return (
                  <div key={g.id} className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{g.label}</div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {list.map((m) => {
                        const selected = plan.mode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => pickMode(m.id)}
                            className={cn(
                              "rounded-lg border px-3.5 py-3 text-left transition-colors",
                              selected
                                ? "border-primary bg-primary/8 ring-1 ring-primary/40"
                                : "border-border/70 hover:border-primary/40 hover:bg-muted/40",
                            )}
                            aria-pressed={selected}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium">{m.label}</span>
                              {radio.suggested_mode === m.id ? (
                                <span className="text-[11px] font-medium text-primary">Suggested</span>
                              ) : (
                                m.destination === "airframes" && (
                                  <span
                                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
                                    title={DESTINATION_LABEL.airframes}
                                    aria-label={DESTINATION_LABEL.airframes}
                                  />
                                )
                              )}
                            </div>
                            <div className="mt-0.5 text-xs text-muted-foreground">{m.band}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {moreCount > 0 && (
                <button
                  type="button"
                  className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                  aria-expanded={showMore}
                  onClick={() => setShowMore((v) => !v)}
                >
                  <ChevronDown className={cn("h-4 w-4 transition-transform", showMore && "rotate-180")} />
                  {showMore ? "Fewer modes" : `${moreCount} more modes: navaids, amateur radio, mesh, pagers, rail, time signals${supported.some((m) => m.group === "drones") ? ", drones and Bluetooth" : ""}`}
                </button>
              )}
            </div>
            {info && (
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg bg-muted/30 px-4 py-3 text-sm">
                <div className="max-w-2xl space-y-1">
                  <p className="text-muted-foreground">{info.description}</p>
                  {info.needs && <p className="text-xs text-muted-foreground">You need: {info.needs}</p>}
                </div>
                <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", DESTINATION_TONE[info.destination])}>
                  {DESTINATION_LABEL[info.destination]}
                </span>
              </div>
            )}
            {info && (info.range?.[1] ?? 100) < 30 && radio.device_type === "rtl_sdr" && (
              <p className="flex items-start gap-2 text-xs text-muted-foreground">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {info.short} on an RTL-SDR needs a model that tunes HF (RTL-SDR Blog V4, or direct sampling) and an HF antenna.
              </p>
            )}
          </div>

          {info && (
            <ChannelPicker
              info={info}
              preset={plan.preset}
              channels={plan.channels}
              onChange={(patch) => onChange(patch)}
            />
          )}

          {plan.mode === "airband" && (
            <p className="text-sm text-muted-foreground">You'll pick the ATC channels near you in a later step.</p>
          )}

          <SharedModes radio={radio} plan={plan} onChange={onChange} sharedRadios={sharedRadios} />

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium">Gain</div>
                <p className="text-xs text-muted-foreground">
                  {info?.gainHint ?? "Automatic suits most antennas. Lower it if strong nearby signals swamp the radio."}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Label htmlFor={`auto-gain-${radio.id}`} className="text-sm text-muted-foreground">
                  Automatic
                </Label>
                <Switch
                  id={`auto-gain-${radio.id}`}
                  checked={plan.gain == null}
                  onCheckedChange={(auto) => onChange({ gain: auto ? null : plan.mode === "adsb" ? 40 : 30 })}
                />
              </div>
            </div>
            {plan.gain != null && (
              <div className="flex items-center gap-4" data-gain>
                <Slider
                  value={[plan.gain]}
                  min={0}
                  max={maxGain(radio.device_type)}
                  step={0.5}
                  onValueChange={([v]) => onChange({ gain: v })}
                  aria-label="Gain in dB"
                />
                <span className="w-16 text-right font-mono text-sm">{plan.gain.toFixed(1)} dB</span>
              </div>
            )}
          </div>
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => onExpand(false)}>
              Done
            </Button>
          </div>
        </div>
      )}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Take this radio from {app}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>
                  {radio.usage.reason === "idle"
                    ? `${app} is running but hasn't decoded a message in the last hour. Installing xng stops it.`
                    : `${app} isn't running right now.`}{" "}
                  Its radio setting is cleared so the two apps never fight over {radio.name}
                  {radio.serial ? ` (serial ${radio.serial})` : ""}.
                </p>
                <p>
                  {app} stays installed with all its other settings. To run it again, choose a radio for it in its
                  settings.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it with {app}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                onReclaim(true);
                onChange({ use: true });
                onExpand(true);
              }}
            >
              Use with xng
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
