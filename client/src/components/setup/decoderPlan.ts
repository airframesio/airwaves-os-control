/**
 * Which decoder receives each signal in the guided setup, and which radio
 * each decoder app gets. The choices come from the app catalog (`decodes`),
 * so a new decoder app shows up here by itself. No decoder is favored: one is
 * filled in only when it already does the job here, or when it is the only
 * one that can. xng's own radios are planned in setupPlan.ts.
 */
import type { CatalogApp, ConfigField, ContainerInfo, XngRadio } from "@/lib/api";
import type { ModeId } from "@/components/xng/xngModel";

export const XNG = "xng";

const SDR_ID_ENV_PREFIX = "AIRWAVES_SDR_ID__";

/** SoapySDR driver per radio type. */
const SOAPY_DRIVERS: Record<string, string> = {
  rtl_sdr: "rtlsdr",
  airspy: "airspy",
  airspy_hf: "airspyhf",
  hack_rf: "hackrf",
  sdr_play: "sdrplay",
};

const TYPE_NAMES: Record<string, string> = {
  rtl_sdr: "an RTL-SDR",
  airspy: "an Airspy R2 or Mini",
  airspy_hf: "an Airspy HF+",
  hack_rf: "a HackRF",
  sdr_play: "an SDRplay",
};

/** The serial drivers open a radio by: Airspys report `AIRSPY SN:26A4...`,
 * and only the number after `SN:` works (manager `sdr::driver_serial`). */
export function driverSerial(serial: string): string {
  const s = serial.trim();
  const at = s.toUpperCase().indexOf("SN:");
  return (s.toUpperCase().startsWith("AIRSPY") && at >= 0 && s.slice(at + 3).trim()) || s;
}

/** A radio as an app's `sdr` field takes it. */
export function sdrFieldValue(
  format: string | undefined,
  radio: { device_type: string; serial?: string | null },
): string {
  const serial = driverSerial(radio.serial ?? "");
  if (format === "serial") return serial;
  const driver = `driver=${SOAPY_DRIVERS[radio.device_type] ?? "rtlsdr"}`;
  return serial ? `${driver},serial=${serial}` : driver;
}

export interface DecoderContext {
  /** Every radio on the device. */
  radios: XngRadio[];
  /** The ones guided setup may plan (free, xng's, or taken from an idle app). */
  candidates: XngRadio[];
  catalog: CatalogApp[];
  containers: ContainerInfo[];
  /** Ids of installed apps. */
  installed: Set<string>;
  /** The manager lets any app take a radio, not just xng (1.0.85). */
  anyAppReclaims: boolean;
}

export interface DecoderOption {
  id: string;
  name: string;
  description: string;
  /** Already receiving this signal here. */
  running: boolean;
  installed: boolean;
  /** Why it can't be picked. */
  problem: string | null;
}

export const decodes = (app: CatalogApp, mode: ModeId) => !!app.decodes?.includes(mode);

/** Radio an app is running on now. An app the manager calls idle still runs. */
export const runningRadio = (radios: XngRadio[], appId: string): XngRadio | undefined =>
  radios.find((r) => r.usage.app_id === appId && (r.usage.state === "in_use" || r.usage.reason === "idle"));

const joinOr = (items: string[]) =>
  items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;

/** What xng runs on a radio now. */
const xngModes = (r: XngRadio): string[] =>
  r.usage.state === "xng" && r.current ? [r.current.mode, ...(r.current.extra ?? []).map((e) => e.mode)] : [];

/** Radios the app can be given for these modes. */
export function radiosFor(app: CatalogApp, modes: ModeId[], ctx: DecoderContext): XngRadio[] {
  return ctx.radios.filter((r) => {
    if (!app.sdr_types.includes(r.device_type) || !modes.every((m) => r.modes.includes(m))) return false;
    // Its own stopped radio is its to use again.
    if (r.usage.app_id === app.id) return r.usage.state === "reclaimable";
    if (!ctx.candidates.some((c) => c.id === r.id)) return false;
    return r.usage.state === "free" || ctx.anyAppReclaims;
  });
}

/** Another running app that publishes a port this one needs. */
function portClash(app: CatalogApp, ctx: DecoderContext): string | null {
  const key = (p: { host_port?: number | null; protocol?: string }) => `${p.host_port}/${(p.protocol || "tcp").toLowerCase()}`;
  const wanted = new Set(app.ports.filter((p) => p.host_port != null).map(key));
  const other = ctx.containers.find(
    (c) =>
      c.state === "running" &&
      c.name !== `airwaves-${app.id}` &&
      c.ports.some((p) => p.host_port != null && wanted.has(key(p))),
  );
  if (!other) return null;
  const id = other.name.replace(/^airwaves-/, "");
  return ctx.catalog.find((a) => a.id === id)?.name ?? id;
}

/** Every decoder for a mode: ones in use here first, then installed, then by name. */
export function decoderOptions(mode: ModeId, ctx: DecoderContext): DecoderOption[] {
  const out: DecoderOption[] = ctx.catalog
    .filter((a) => a.id !== XNG && decodes(a, mode))
    .map((app) => {
      const running = runningRadio(ctx.radios, app.id);
      const clash = running ? null : portClash(app, ctx);
      const problem = running
        ? null
        : !ctx.radios.some((r) => app.sdr_types.includes(r.device_type) && r.modes.includes(mode))
          ? `Needs ${joinOr(app.sdr_types.map((t) => TYPE_NAMES[t] ?? t))}.`
          : radiosFor(app, [mode], ctx).length === 0
            ? "Every radio it can use is taken by another app."
            : clash
              ? `${clash} is running and uses the same network ports. Stop it first.`
              : null;
      return {
        id: app.id,
        name: app.name,
        description: app.description,
        running: !!running,
        installed: ctx.installed.has(app.id),
        problem,
      };
    });
  const xngRadios = ctx.radios.filter((r) => r.modes.includes(mode));
  if (xngRadios.length > 0) {
    out.push({
      id: XNG,
      name: XNG,
      description: "One app that decodes many kinds of signal, on as many radios as you give it. Sharing with Airframes is up to you.",
      running: xngRadios.some((r) => xngModes(r).includes(mode)),
      installed: ctx.installed.has(XNG),
      problem: ctx.candidates.some((r) => r.modes.includes(mode))
        ? null
        : "Every radio it can use is taken by another app.",
    });
  }
  const rank = (o: DecoderOption) => (o.running ? 0 : o.installed ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** The decoder for a mode: the user's pick, else the one doing it now, else
 * the only one that can. Null when the user has to choose. */
export function decoderFor(options: DecoderOption[], picked: string | undefined): string | null {
  const open = options.filter((o) => !o.problem);
  if (picked && open.some((o) => o.id === picked)) return picked;
  const running = open.filter((o) => o.running);
  if (running.length === 1) return running[0].id;
  return open.length === 1 ? open[0].id : null;
}

export interface AppJob {
  app: CatalogApp;
  modes: ModeId[];
  radioId: string;
}

export interface AppPlan {
  /** Apps to set up, each on a radio of its own. */
  jobs: AppJob[];
  /** Apps that already do their job; left alone. */
  running: AppJob[];
  unplaced: { mode: ModeId; reason: string }[];
}

/** Radios held by the apps this plan leaves alone, idle ones included. */
export const keptRadios = (running: AppJob[], radios: XngRadio[]): Set<string> =>
  new Set(radios.filter((r) => running.some((j) => j.app.id === r.usage.app_id)).map((r) => r.id));

const HF_ONLY = new Set(["airspy_hf"]);

/**
 * Give each chosen app a radio of its own. Apps go before xng's modes because
 * those can share what is left. `pins` holds the user's own choice of radio.
 */
export function planApps(
  choices: { mode: ModeId; decoder: string | null }[],
  ctx: DecoderContext,
  pins: Record<string, string> = {},
): AppPlan {
  const wanted = new Map<string, { app: CatalogApp; modes: ModeId[] }>();
  for (const c of choices) {
    const app = ctx.catalog.find((a) => a.id === c.decoder);
    if (!app || app.id === XNG) continue;
    const entry = wanted.get(app.id) ?? { app, modes: [] };
    entry.modes.push(c.mode);
    wanted.set(app.id, entry);
  }
  const plan: AppPlan = { jobs: [], running: [], unplaced: [] };
  const waiting: { app: CatalogApp; modes: ModeId[]; able: XngRadio[] }[] = [];
  for (const w of Array.from(wanted.values())) {
    const on = runningRadio(ctx.radios, w.app.id);
    if (on) plan.running.push({ ...w, radioId: on.id });
    else waiting.push({ ...w, able: radiosFor(w.app, w.modes, ctx) });
  }
  const kept = keptRadios(plan.running, ctx.radios);
  for (const w of waiting) w.able = w.able.filter((r) => !kept.has(r.id));

  // A radio that is some other mode's only chance is taken last.
  const onlyChance = (r: XngRadio, own: ModeId[]) =>
    choices.some((c) => {
      if (own.includes(c.mode) || !r.modes.includes(c.mode)) return false;
      const other = ctx.catalog.find((a) => a.id === c.decoder && a.id !== XNG);
      if (other && runningRadio(ctx.radios, other.id)) return false;
      const able = (
        other ? radiosFor(other, [c.mode], ctx) : ctx.candidates.filter((x) => x.modes.includes(c.mode))
      ).filter((x) => !kept.has(x.id));
      return able.length === 1 && able[0].id === r.id;
    });
  const cost = (r: XngRadio, app: CatalogApp, modes: ModeId[]) => {
    const hf = modes.includes("hfdl");
    let score = r.capture?.usable_mhz ?? 2;
    if (onlyChance(r, modes)) score += 200;
    if (HF_ONLY.has(r.device_type) !== hf) score += hf ? 60 : 100;
    if (r.usage.app_id === app.id) score -= 50;
    else if (r.usage.state === "reclaimable") score += 30;
    // The radio already on this signal has the antenna for it.
    if (modes.some((m) => xngModes(r).includes(m))) score -= 40;
    else if (xngModes(r).length > 0) score += 10;
    return score;
  };

  const taken = new Set<string>();
  const pinned = (w: { app: CatalogApp; able: XngRadio[] }) => w.able.some((r) => r.id === pins[w.app.id]);
  waiting.sort((a, b) => Number(pinned(b)) - Number(pinned(a)) || a.able.length - b.able.length || a.app.id.localeCompare(b.app.id));
  for (const w of waiting) {
    const free = w.able.filter((r) => !taken.has(r.id));
    const radio =
      free.find((r) => r.id === pins[w.app.id]) ??
      [...free].sort((a, b) => cost(a, w.app, w.modes) - cost(b, w.app, w.modes))[0];
    if (radio) {
      taken.add(radio.id);
      plan.jobs.push({ app: w.app, modes: w.modes, radioId: radio.id });
    } else {
      for (const mode of w.modes)
        plan.unplaced.push({
          mode,
          reason: `${w.app.name} needs a radio to itself, and every one it can use is taken. Plug in another radio, or choose a different decoder.`,
        });
    }
  }
  return plan;
}

const radioField = (app: CatalogApp): ConfigField | undefined =>
  app.config_fields?.find((f) => f.kind === "sdr" && f.required) ?? app.config_fields?.find((f) => f.kind === "sdr");

/** Settings the app can't run without, besides its radio. */
export const neededFields = (app: CatalogApp): ConfigField[] =>
  (app.config_fields ?? []).filter((f) => f.required && f.kind !== "sdr");

/** The settings to install (or update) an app with. */
export function jobEnv(app: CatalogApp, radio: XngRadio, values: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const f of neededFields(app)) env[f.key] = (values[f.key] ?? f.default ?? "").trim();
  const field = radioField(app);
  if (field) {
    env[field.key] = sdrFieldValue(field.format, radio);
    env[`${SDR_ID_ENV_PREFIX}${field.key}`] = radio.id;
  }
  return env;
}

/**
 * Radios each app has to ask for: ones an idle app holds, and, when xng is
 * left with none (`stopXng`), all of xng's with the first app. While xng
 * keeps some, saving xng first frees the others.
 */
export function jobReclaims(jobs: AppJob[], radios: XngRadio[], stopXng: boolean): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  jobs.forEach((job, i) => {
    const r = radios.find((x) => x.id === job.radioId);
    const ids = r?.usage.state === "reclaimable" && r.usage.app_id !== job.app.id ? [r.id] : [];
    if (stopXng && i === 0) ids.push(...radios.filter((x) => x.usage.state === "xng").map((x) => x.id));
    out[job.app.id] = ids;
  });
  return out;
}

/** An installed app's saved settings, from the device's config. */
export function recordedEnv(apps: unknown, id: string): Record<string, string> {
  const list = Array.isArray(apps) ? apps : [];
  return (list.find((a) => a?.id === id) as { env?: Record<string, string> } | undefined)?.env ?? {};
}

export const recordedIds = (apps: unknown): string[] =>
  (Array.isArray(apps) ? apps : []).map((a) => a?.id).filter((id): id is string => typeof id === "string");
