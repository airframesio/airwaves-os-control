/**
 * The xng setup model shared by the install flow and the Feed Airframes page:
 * what each mode does, frequency presets, and how choices become the app's
 * settings (XNG_MODES, XNG_CHANNELS, ...). The manager checks the same rules
 * (airwaves-manager src/xng.rs).
 */
import type { XngRadio } from "@/lib/api";

export type ModeId =
  | "acars"
  | "vdl2"
  | "hfdl"
  | "adsb"
  | "uat"
  | "ais"
  | "iridium"
  | "std-c"
  | "sonde"
  | "airband";

/** Where a mode's results go when sharing is on. */
export type Destination = "airframes" | "atc" | "local";

export interface Preset {
  id: string;
  label: string;
  hint?: string;
  /** MHz with three decimals; empty = xng's own plan. */
  channels: string[];
}

export interface ModeInfo {
  id: ModeId;
  label: string;
  short: string;
  band: string;
  description: string;
  destination: Destination;
  /** Whole-capture modes take no channel list. */
  wideband?: boolean;
  /** Channels one capture holds (MHz). */
  span?: number;
  presets?: Preset[];
  /** Custom channel lists allowed. */
  custom?: boolean;
  gainHint?: string;
}

const AUTO_PRESET: Preset = {
  id: "auto",
  label: "Automatic",
  hint: "xng listens on the busiest channels of its built-in plan.",
  channels: [],
};

export const MODES: ModeInfo[] = [
  {
    id: "acars",
    label: "ACARS",
    short: "ACARS",
    band: "129 to 132 MHz",
    description: "Text messages between aircraft and airlines on VHF. The most common place to start.",
    destination: "airframes",
    span: 1.9,
    custom: true,
    presets: [
      AUTO_PRESET,
      {
        id: "core",
        label: "Core channels",
        hint: "131.550 worldwide, plus the busiest US and European channels.",
        channels: ["130.025", "131.125", "131.550", "131.725"],
      },
      {
        id: "na",
        label: "North America",
        channels: ["130.025", "130.425", "130.450", "131.125", "131.550"],
      },
      {
        id: "eu",
        label: "Europe",
        channels: ["131.525", "131.550", "131.725", "131.825", "131.850"],
      },
    ],
  },
  {
    id: "vdl2",
    label: "VDL Mode 2",
    short: "VDL2",
    band: "136.6 to 137 MHz",
    description: "The faster digital successor to ACARS, busy near airports and along airways.",
    destination: "airframes",
    span: 1.9,
    custom: true,
    presets: [
      { ...AUTO_PRESET, hint: "All seven common VDL2 channels; one radio hears them all." },
      {
        id: "eu",
        label: "Europe",
        channels: ["136.725", "136.775", "136.875", "136.975"],
      },
      {
        id: "na",
        label: "North America",
        channels: ["136.650", "136.700", "136.800", "136.975"],
      },
    ],
  },
  {
    id: "hfdl",
    label: "HFDL",
    short: "HFDL",
    band: "3 to 22 MHz",
    description: "Long-range HF data link, heard over oceans and far beyond line of sight. Needs an HF antenna.",
    destination: "airframes",
    span: 0.6,
    custom: true,
    presets: [
      { ...AUTO_PRESET, hint: "xng picks a band from its plan." },
      { id: "5", label: "5.5 MHz", hint: "Best at night.", channels: ["5.502", "5.508", "5.514", "5.529", "5.538", "5.544", "5.547", "5.583", "5.589", "5.622", "5.652", "5.655", "5.720"] },
      { id: "6", label: "6.6 MHz", hint: "Best at night.", channels: ["6.529", "6.532", "6.535", "6.559", "6.565", "6.589", "6.596", "6.619", "6.646", "6.652", "6.661", "6.712"] },
      { id: "8", label: "8.9 MHz", hint: "Busy around the clock.", channels: ["8.825", "8.834", "8.843", "8.885", "8.886", "8.894", "8.912", "8.921", "8.927", "8.936", "8.939", "8.942", "8.948", "8.957", "8.977"] },
      { id: "10", label: "10 MHz", hint: "Busy around the clock.", channels: ["10.027", "10.030", "10.060", "10.063", "10.066", "10.075", "10.081", "10.084", "10.087", "10.093"] },
      { id: "11", label: "11.3 MHz", hint: "Best by day.", channels: ["11.184", "11.306", "11.312", "11.318", "11.321", "11.327", "11.348", "11.354", "11.384", "11.387"] },
      { id: "13", label: "13.3 MHz", hint: "Best by day.", channels: ["13.264", "13.270", "13.276", "13.303", "13.312", "13.315", "13.321", "13.324", "13.342", "13.351", "13.354"] },
      { id: "17", label: "17.9 MHz", hint: "Best by day.", channels: ["17.901", "17.912", "17.916", "17.919", "17.922", "17.928", "17.934", "17.958", "17.967", "17.985"] },
      { id: "21", label: "21.9 MHz", hint: "Daytime, high in the solar cycle.", channels: ["21.928", "21.931", "21.934", "21.937", "21.949", "21.955", "21.982", "21.990", "21.997"] },
    ],
  },
  {
    id: "adsb",
    label: "ADS-B",
    short: "ADS-B",
    band: "1090 MHz",
    description: "Aircraft positions for the map on this device. Not shared with Airframes; add an ADS-B network under Feeds.",
    destination: "local",
    wideband: true,
    gainHint: "ADS-B usually decodes best between 35 and 45 dB. Automatic is a safe start.",
  },
  {
    id: "uat",
    label: "UAT",
    short: "UAT",
    band: "978 MHz",
    description: "US general aviation positions and FIS-B weather, on this device's map.",
    destination: "local",
    wideband: true,
    gainHint: "Like ADS-B, UAT likes a fairly high gain. Automatic is a safe start.",
  },
  {
    id: "ais",
    label: "AIS",
    short: "AIS",
    band: "162 MHz",
    description: "Ship positions and voyages, on the map and shared with Airframes.",
    destination: "airframes",
    presets: [{ ...AUTO_PRESET, hint: "Channels A and B, 161.975 and 162.025 MHz." }],
  },
  {
    id: "iridium",
    label: "Iridium",
    short: "Iridium",
    band: "1626 MHz",
    description: "Satellite ACARS and messages from the Iridium network. Needs an L-band antenna with a clear sky view.",
    destination: "airframes",
  },
  {
    id: "std-c",
    label: "Inmarsat STD-C",
    short: "STD-C",
    band: "1537 to 1542 MHz",
    description: "Maritime safety broadcasts from Inmarsat. Needs an L-band antenna pointed at the satellite.",
    destination: "local",
  },
  {
    id: "sonde",
    label: "Radiosondes",
    short: "Sondes",
    band: "400 to 406 MHz",
    description: "Weather balloon telemetry, on the map and shared with Airframes.",
    destination: "airframes",
    span: 1.9,
    custom: true,
    presets: [{ ...AUTO_PRESET, hint: "402.7 to 405 MHz, where most launches transmit." }],
  },
  {
    id: "airband",
    label: "Airband voice",
    short: "ATC",
    band: "118 to 137 MHz",
    description: "Listen to tower, approach and other ATC channels near you, and optionally stream them.",
    destination: "atc",
  },
];

export const modeInfo = (id: string | null | undefined): ModeInfo | undefined =>
  MODES.find((m) => m.id === id);

/** What the user chose for one radio. */
export interface RadioPlan {
  use: boolean;
  mode: ModeId;
  /** "auto", a preset id, or "custom". */
  preset: string;
  channels: string[];
  /** dB, or null for automatic gain. */
  gain: number | null;
}

export const SDR_TYPE_LABELS: Record<string, string> = {
  rtl_sdr: "RTL-SDR",
  airspy: "Airspy",
  airspy_hf: "Airspy HF+",
  hack_rf: "HackRF",
  sdr_play: "SDRplay",
  funcube_dongle: "FUNcube Dongle",
  unknown: "Unknown radio",
};

/** Highest gain the slider offers per radio type (dB). */
export const maxGain = (deviceType: string) =>
  deviceType === "airspy" ? 21 : deviceType === "hack_rf" ? 62 : 49.6;

/** Radios xng can take now (free, already xng's, or reclaimable). */
export const isUsable = (r: XngRadio) =>
  r.usage.state === "free" || r.usage.state === "xng" || r.usage.state === "reclaimable";

/** The preset whose channels match `channels`, else "custom". */
export function presetFor(mode: ModeId, channels: string[]): string {
  if (channels.length === 0) return "auto";
  const key = [...channels].sort().join(",");
  const match = modeInfo(mode)?.presets?.find((p) => p.channels.length && [...p.channels].sort().join(",") === key);
  return match?.id ?? "custom";
}

/** The starting plan for a radio: what xng runs now, else the suggestion. */
export function initialPlan(r: XngRadio): RadioPlan {
  const current = r.current;
  const mode = (current?.mode && current.mode !== "off" ? current.mode : r.suggested_mode ?? r.modes[0] ?? "acars") as ModeId;
  const channels = current?.channels ?? [];
  return {
    // Free radios and xng's own start selected; others wait for the user.
    use: r.usage.state === "xng" ? current?.mode !== "off" : r.usage.state === "free" && r.modes.length > 0,
    mode,
    preset: presetFor(mode, channels),
    channels,
    gain: current?.gain ?? null,
  };
}

/** Why a channel list doesn't fit its mode, or null. */
export function channelProblem(mode: ModeId, channels: string[]): string | null {
  const info = modeInfo(mode);
  if (!info || channels.length === 0) return null;
  const mhz = channels.map(Number);
  if (mhz.some((f) => !Number.isFinite(f))) return "Frequencies are in MHz, like 131.550.";
  const span = Math.max(...mhz) - Math.min(...mhz);
  const limit = info.span ?? 1.9;
  if (span > limit + 1e-9)
    return `These channels span ${span.toFixed(3)} MHz; one radio hears channels within ${limit} MHz of each other.`;
  return null;
}

export const normalizeMhz = (raw: string): string | null => {
  const n = Number(raw.trim().replace(/mhz$/i, ""));
  return Number.isFinite(n) && n > 0 ? n.toFixed(3) : null;
};

/**
 * The xng settings for the plans. Radios not in `plans` (unplugged ones) keep
 * their saved entries from `previous` so unplugging doesn't lose them.
 */
export function buildRadioEnv(
  radios: XngRadio[],
  plans: Record<string, RadioPlan>,
  previous: { modes?: string; channels?: string } = {},
  forgotten: string[] = [],
): { XNG_MODES: string; XNG_CHANNELS: string } {
  const modes: string[] = [];
  const lists: string[] = [];
  const present = new Set(radios.flatMap((r) => [r.key, r.id]));
  for (const r of radios) {
    if (r.modes.length === 0) continue;
    const p = plans[r.id];
    if (!p) continue;
    // Radios another app keeps are left out, so xng skips them anyway.
    if (!isUsable(r)) continue;
    if (!p.use) {
      // A radio left with its app isn't xng's to turn off.
      if (r.usage.state !== "reclaimable") modes.push(`${r.key}=off`);
      continue;
    }
    modes.push(`${r.key}=${p.mode}${p.gain != null ? `@${Number(p.gain.toFixed(1))}` : ""}`);
    if (p.channels.length && p.mode !== "airband" && !modeInfo(p.mode)?.wideband) {
      lists.push(`${r.key}=${p.channels.join("/")}`);
    }
  }
  const keep = (raw: string | undefined) =>
    (raw ?? "")
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter((s) => {
        const key = s.split("=")[0].trim();
        return s && !present.has(key) && !forgotten.includes(key);
      });
  return {
    XNG_MODES: [...modes, ...keep(previous.modes)].join(", "),
    XNG_CHANNELS: [...lists, ...keep(previous.channels)].join(", "),
  };
}

const MODE_SUFFIXES = ["ACARS", "VDL2", "VDLM2", "HFDL", "AIS", "IRIDIUM", "AERO", "SONDE", "ATC", "SATCOM", "IRDM", "ADSB"];

/**
 * Base station idents from the account's stations: xng adds the mode
 * (XX-KSEA-ACARS), so the suffix comes off. Most used first.
 */
export function baseStationIds(idents: (string | null | undefined)[]): string[] {
  const counts = new Map<string, number>();
  for (const raw of idents) {
    const ident = (raw ?? "").trim().toUpperCase();
    if (!ident) continue;
    const parts = ident.split("-");
    const base = parts.length > 1 && MODE_SUFFIXES.includes(parts[parts.length - 1]) ? parts.slice(0, -1).join("-") : ident;
    if (/^[A-Z0-9_-]{1,40}$/.test(base)) counts.set(base, (counts.get(base) ?? 0) + 1);
  }
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
}

export const STATION_ID_RE = /^[A-Z0-9_-]{1,40}$/;

export const isTrue = (v: string | undefined, dflt: boolean) =>
  v === undefined || v.trim() === "" ? dflt : !["false", "0", "no", "off"].includes(v.trim().toLowerCase());

/** xng's saved settings from config.apps. */
export function recordedXngEnv(apps: unknown): Record<string, string> {
  const list = Array.isArray(apps) ? apps : [];
  const entry = list.find(
    (a): a is { id: string; env?: Record<string, string> } =>
      typeof a === "object" && a !== null && (a as { id?: unknown }).id === "xng",
  );
  return entry?.env ?? {};
}
