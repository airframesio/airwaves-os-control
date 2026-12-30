/**
 * The guided setup's planner: from the radios, the host and the modes the
 * user wants, a plan for every radio (which xng modes it runs), with what
 * that asks of the CPU and each USB bus.
 *
 * It only proposes. The plans become the xng setup's own `RadioPlan`s
 * (useXngSetup), so everything after this, settings, checks and saving, is
 * the xng flow's. Capture widths come from the manager's SDR catalog
 * (radio.capture), and shared radios are checked with `radioFit`, the same
 * rule the manager applies (xng::check_shared_fit).
 */
import type { UsbBus, XngRadio } from "@/lib/api";
import { USABLE_FRACTION, USB2_BUDGET_MBPS, radioCapture, usbMBps } from "@/lib/sdrCapabilities";
import {
  MAX_MODES_PER_RADIO,
  MODES,
  canShare,
  isUsable,
  modeInfo,
  planModes,
  presetFor,
  radioFit,
  type ModeId,
  type RadioPlan,
} from "@/components/xng/xngModel";

/** Modes the wizard places first, most wanted first; the rest follow in MODES order. */
const PRIORITY: ModeId[] = ["acars", "vdl2", "hfdl", "airband", "ais", "sonde", "iridium", "adsb", "uat", "std-c"];

/** HF and MF modes: an HF receiver does them far better than an RTL-SDR's direct sampling. */
const HF_MODES = new Set<ModeId>(["hfdl", "dsc", "navtex", "time", "ft8", "ft4", "wspr"]);
/** Radios built for HF. */
const HF_RADIOS = new Set(["airspy_hf"]);

/** Most radios the wizard puts on airband by itself. */
const MAX_AIRBAND_RADIOS = 4;

/** Modes the wizard can set up on its own (no hand-made channel list). */
export const WIZARD_MODES: ModeId[] = [
  ...PRIORITY,
  ...MODES.map((m) => m.id).filter((id) => !PRIORITY.includes(id)),
].filter((id) => !modeInfo(id)?.channelsRequired);

export const modeRank = (m: ModeId) => {
  const i = WIZARD_MODES.indexOf(m);
  return i < 0 ? WIZARD_MODES.length : i;
};

/** Radios the wizard can plan for: free, xng's, or taken back from an idle app. */
export function plannable(radios: XngRadio[], takeIdle: boolean): XngRadio[] {
  return radios.filter(
    (r) => isUsable(r) && r.modes.length > 0 && (r.usage.state !== "reclaimable" || takeIdle),
  );
}

/** Can any of these radios tune the mode? */
export const canReceive = (radios: XngRadio[], mode: ModeId) => radios.some((r) => r.modes.includes(mode));

/**
 * What the wizard turns on before the user changes anything: ACARS and VDL2
 * on any VHF radio, HFDL when there is an HF receiver, and ATC audio when
 * there are radios to spare and the device knows where it is.
 */
export function defaultInterests(radios: XngRadio[], hasLocation: boolean): ModeId[] {
  const out: ModeId[] = [];
  for (const m of ["acars", "vdl2"] as ModeId[]) if (canReceive(radios, m)) out.push(m);
  if (radios.some((r) => HF_RADIOS.has(r.device_type) && r.modes.includes("hfdl"))) out.push("hfdl");
  const vhf = radios.filter((r) => !HF_RADIOS.has(r.device_type) && r.modes.includes("airband")).length;
  if (hasLocation && vhf > 2) out.push("airband");
  return out;
}

/** Lower is better: how well a radio suits a mode it can tune. */
function suitability(r: XngRadio, mode: ModeId): number {
  const width = radioCapture(r).usable_mhz;
  let score = 0;
  if (HF_MODES.has(mode)) score += HF_RADIOS.has(r.device_type) ? 0 : r.device_type === "rtl_sdr" ? 60 : 20;
  else if (HF_RADIOS.has(r.device_type)) score += 100;
  // Airband gains from width (more channels per radio); everything else
  // takes the narrowest radio so wide ones stay free for what needs them.
  score += mode === "airband" ? -width : width;
  // Free radios before ones another app has to give up.
  if (r.usage.state === "reclaimable") score += 30;
  // A radio already on this mode keeps it.
  if (r.current?.mode === mode) score -= 5;
  return score;
}

/**
 * radioFit places airband (no channels yet) beside the modes already placed,
 * so it has to come last to be checked against them.
 */
const airbandLast = <T extends { mode: ModeId }>(modes: T[]): T[] => [
  ...modes.filter((m) => m.mode !== "airband"),
  ...modes.filter((m) => m.mode === "airband"),
];

export interface PlanNote {
  level: "info" | "warn";
  text: string;
}

export interface SetupPlan {
  /** A plan for every plannable radio (use: false for spares). */
  plans: Record<string, RadioPlan>;
  /** Modes the user wanted that no radio could take, with why. */
  unplaced: { mode: ModeId; reason: string }[];
  /** Radios left without a mode. */
  spare: string[];
}

export const emptyPlan = (r: XngRadio, mode: ModeId, use: boolean): RadioPlan => ({
  use,
  mode,
  preset: presetFor(mode, []),
  channels: [],
  gain: r.current?.gain ?? null,
  extra: [],
});

/**
 * Place the wanted modes on the radios. One mode per radio while radios
 * last, the best-suited radio first; then modes that still have no radio
 * share one whose capture holds them; then spare radios widen airband.
 */
export function planRadios(
  radios: XngRadio[],
  interests: ModeId[],
  opts: { sharedRadios: boolean },
): SetupPlan {
  const wanted = Array.from(new Set(interests)).sort((a, b) => modeRank(a) - modeRank(b));
  const plans: Record<string, RadioPlan> = {};
  const free = new Set(radios.map((r) => r.id));
  const byId = new Map(radios.map((r) => [r.id, r]));
  const unplaced: SetupPlan["unplaced"] = [];
  const waiting: ModeId[] = [];

  // Modes with the fewest radios that can take them go first, so a mode
  // only one radio tunes isn't crowded out.
  const order = [...wanted].sort(
    (a, b) =>
      radios.filter((r) => r.modes.includes(a)).length - radios.filter((r) => r.modes.includes(b)).length ||
      modeRank(a) - modeRank(b),
  );
  for (const mode of order) {
    const able = radios.filter((r) => r.modes.includes(mode));
    if (able.length === 0) {
      const info = modeInfo(mode);
      unplaced.push({
        mode,
        reason: info?.needs ? `No radio here tunes ${info.short}. ${info.needs}` : `No radio here tunes ${info?.short ?? mode}.`,
      });
      continue;
    }
    // An HF receiver only takes a VHF mode once sharing has had its turn.
    const pick = able
      .filter((r) => free.has(r.id) && (HF_MODES.has(mode) || !HF_RADIOS.has(r.device_type)))
      .sort((a, b) => suitability(a, mode) - suitability(b, mode))[0];
    if (pick) {
      plans[pick.id] = emptyPlan(pick, mode, true);
      free.delete(pick.id);
    } else {
      waiting.push(mode);
    }
  }

  // Out of radios: share one whose capture holds the mode beside its own.
  for (const mode of waiting.sort((a, b) => modeRank(a) - modeRank(b))) {
    const info = modeInfo(mode);
    if ((!opts.sharedRadios || !canShare(mode)) && !radios.some((r) => free.has(r.id) && r.modes.includes(mode))) {
      unplaced.push({ mode, reason: `Every radio is taken. Plug in another radio for ${info?.short ?? mode}.` });
      continue;
    }
    const host = Object.entries(plans)
      .map(([id, p]) => ({ r: byId.get(id)!, p }))
      .filter(
        ({ r, p }) =>
          opts.sharedRadios &&
          canShare(mode) &&
          r.modes.includes(mode) &&
          canShare(p.mode) &&
          planModes(p).length < MAX_MODES_PER_RADIO,
      )
      .map(({ r, p }) => ({ r, p, fit: radioFit(r, airbandLast([...planModes(p), { mode, channels: [] }])) }))
      .filter((c) => c.fit.fits)
      .sort((a, b) => b.fit.usable - b.fit.span - (a.fit.usable - a.fit.span))[0];
    const fallback = radios
      .filter((r) => free.has(r.id) && r.modes.includes(mode))
      .sort((a, b) => suitability(a, mode) - suitability(b, mode))[0];
    if (host) {
      if (host.p.mode === "airband") {
        // Airband goes last on a shared radio, where its channels are fitted
        // beside the other modes (xng::AirbandRoom).
        host.p.extra.unshift({ mode: "airband", preset: host.p.preset, channels: [] });
        host.p.mode = mode;
        host.p.preset = presetFor(mode, []);
      } else {
        host.p.extra.push({ mode, preset: presetFor(mode, []), channels: [] });
      }
    } else if (fallback) {
      plans[fallback.id] = emptyPlan(fallback, mode, true);
      free.delete(fallback.id);
    } else {
      unplaced.push({
        mode,
        reason: `No radio has room for ${info?.short ?? mode} beside its other modes. Plug in another radio for it.`,
      });
    }
  }

  // Spare radios widen airband, which has more channels than one radio hears.
  const onAirband = () => Object.values(plans).filter((p) => p.use && planModes(p).some((m) => m.mode === "airband")).length;
  if (wanted.includes("airband")) {
    for (const r of radios
      .filter((x) => free.has(x.id) && x.modes.includes("airband") && !HF_RADIOS.has(x.device_type))
      .sort((a, b) => suitability(a, "airband") - suitability(b, "airband"))) {
      if (onAirband() >= MAX_AIRBAND_RADIOS) break;
      plans[r.id] = emptyPlan(r, "airband", true);
      free.delete(r.id);
    }
  }

  const spare = radios.filter((r) => free.has(r.id)).map((r) => r.id);
  for (const id of spare) {
    const r = byId.get(id)!;
    plans[id] = emptyPlan(r, (r.suggested_mode ?? r.modes[0]) as ModeId, false);
  }
  return { plans, unplaced, spare };
}

// ---------------------------------------------------------------------------
// Load: CPU, memory, USB.

/** Rough CPU cores one mode takes at an RTL-SDR's usual 2.4 MS/s. */
const MODE_CPU: Partial<Record<ModeId, number>> = {
  acars: 0.2,
  vdl2: 0.35,
  hfdl: 0.3,
  airband: 0.25,
  ais: 0.15,
  adsb: 0.45,
  uat: 0.35,
  iridium: 0.6,
  "std-c": 0.3,
  sonde: 0.2,
};
const DEFAULT_MODE_CPU = 0.25;
/** Channelizing a wider capture costs about this much per extra MS/s. */
const CPU_PER_MSPS = 0.06;
const MB_PER_RADIO = 70;
const MB_BASE = 160;
/** Leave this share of the CPU for the system and bursts. */
export const CPU_HEADROOM = 0.7;

/** The sample rate a radio's plan runs at (MS/s), as the xng flow estimates it. */
export function planRate(r: XngRadio, p: RadioPlan): number {
  const cap = radioCapture(r);
  const modes = planModes(p);
  if (modes.length === 1 && modeInfo(p.mode)?.wideband) return cap.max_rate_msps;
  const fit = modes.length > 1 ? radioFit(r, airbandLast(modes)) : null;
  return Math.min(cap.max_rate_msps, Math.max(fit ? fit.span / USABLE_FRACTION : 0, Math.min(2.4, cap.max_rate_msps)));
}

export interface BusLoad {
  bus: string;
  label: string;
  mbps: number;
  budget: number;
  radios: { id: string; name: string; mbps: number }[];
}

export interface Load {
  cores: number;
  memoryMb: number;
  buses: BusLoad[];
}

/** The bus a radio sits on: the manager's list, else its USB port or label. */
export function busOf(r: XngRadio, buses: UsbBus[] | undefined): string {
  const listed = buses?.find((b) => b.radios.includes(r.id));
  if (listed) return String(listed.bus);
  return (r.usb_port ?? r.usb?.replace(/^USB\s*/, "") ?? "?").split(/[-/ ]/)[0] || "?";
}

export function planLoad(radios: XngRadio[], plans: Record<string, RadioPlan>, buses?: UsbBus[]): Load {
  let cores = 0;
  let memoryMb = MB_BASE;
  const byBus = new Map<string, BusLoad>();
  for (const r of radios) {
    const p = plans[r.id];
    if (!p?.use) continue;
    const rate = planRate(r, p);
    cores += planModes(p).reduce((n, m) => n + (MODE_CPU[m.mode] ?? DEFAULT_MODE_CPU), 0);
    cores += Math.max(0, rate - 2.4) * CPU_PER_MSPS;
    memoryMb += MB_PER_RADIO;
    const bus = busOf(r, buses);
    const info = buses?.find((b) => String(b.bus) === bus);
    const entry =
      byBus.get(bus) ??
      ({
        bus,
        label: info ? `USB ${info.version} bus ${bus}` : `USB bus ${bus}`,
        mbps: 0,
        budget: info?.budget_mbps ?? USB2_BUDGET_MBPS,
        radios: [],
      } as BusLoad);
    const mbps = usbMBps(r, rate);
    entry.mbps += mbps;
    entry.radios.push({ id: r.id, name: r.name, mbps });
    byBus.set(bus, entry);
  }
  return {
    cores: Math.round(cores * 100) / 100,
    memoryMb,
    buses: Array.from(byBus.values()).sort((a, b) => a.bus.localeCompare(b.bus, undefined, { numeric: true })),
  };
}

/** What the plan asks of the host that it may not keep up with. */
export function loadNotes(load: Load, host: { cpus: number; memory_mb: number } | null): PlanNote[] {
  const notes: PlanNote[] = [];
  if (host && load.cores > host.cpus * CPU_HEADROOM)
    notes.push({
      level: "warn",
      text: `This plan needs about ${load.cores.toFixed(1)} of ${host.cpus} CPU cores. Decoders that fall behind miss messages, so turn off a mode or two.`,
    });
  if (host && host.memory_mb > 0 && load.memoryMb > host.memory_mb * 0.8)
    notes.push({
      level: "warn",
      text: `This plan needs about ${load.memoryMb} MB of the device's ${host.memory_mb} MB of memory.`,
    });
  for (const b of load.buses)
    if (b.mbps > b.budget)
      notes.push({
        level: "warn",
        text: `${b.label} would carry about ${Math.round(b.mbps)} MB/s from ${b.radios.length} radios, more than the ${b.budget} MB/s it moves. Plug a radio into a port on another bus.`,
      });
  return notes;
}

/** About how many single-mode radios the host runs comfortably. */
export function comfortableRadios(host: { cpus: number } | null): number | null {
  if (!host) return null;
  return Math.max(1, Math.floor((host.cpus * CPU_HEADROOM) / 0.3));
}
