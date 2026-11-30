import { compareUsbPorts, isFactorySerial } from "@/lib/radioOrder";

/** A radio as the serial wizard sees it (from /hardware/sdr or the xng list). */
export interface SerialRadio {
  id: string;
  name: string;
  device_type: string;
  serial: string | null;
  usb_port?: string | null;
  /** USB bus/device label, when there is no port. */
  usb?: string;
}

export type Scheme = "numbered" | "function";
/** `ACARS-01` or `101`. */
export type FunctionStyle = "prefix" | "range";

export interface SerialFunction {
  id: string;
  label: string;
  prefix: string;
  /** First number of the function's range (101, 201, ...). */
  base: number;
}

export const FUNCTIONS: SerialFunction[] = [
  { id: "acars", label: "ACARS", prefix: "ACARS", base: 100 },
  { id: "vdl2", label: "VDL Mode 2", prefix: "VDL2", base: 200 },
  { id: "hfdl", label: "HFDL", prefix: "HFDL", base: 300 },
  { id: "adsb", label: "ADS-B", prefix: "ADSB", base: 400 },
  { id: "uat", label: "UAT", prefix: "UAT", base: 500 },
  { id: "ais", label: "AIS", prefix: "AIS", base: 600 },
  { id: "airband", label: "ATC audio", prefix: "ATC", base: 700 },
  { id: "sonde", label: "Sondes", prefix: "SONDE", base: 800 },
  { id: "satellite", label: "Satellite", prefix: "SAT", base: 900 },
  { id: "other", label: "Other", prefix: "SDR", base: 0 },
];

export function functionInfo(id: string): SerialFunction {
  return FUNCTIONS.find((f) => f.id === id) ?? FUNCTIONS[FUNCTIONS.length - 1];
}

/** The wizard's function for an xng mode. */
export function functionForMode(mode?: string | null): string {
  if (!mode) return "other";
  if (mode === "iridium" || mode === "std-c") return "satellite";
  return FUNCTIONS.some((f) => f.id === mode) ? mode : "other";
}

export const MAX_SERIAL_LENGTH = 16;
const SERIAL_RE = /^[A-Za-z0-9_-]+$/;

export function serialProblem(serial: string): string | null {
  const s = serial.trim();
  if (!s) return "Enter a serial.";
  if (s.length > MAX_SERIAL_LENGTH) return `At most ${MAX_SERIAL_LENGTH} characters.`;
  if (!SERIAL_RE.test(s)) return "Letters, digits, - and _ only.";
  return null;
}

/** Only RTL-SDRs keep their serial in an EEPROM the wizard can write. */
export function isWritable(r: SerialRadio): boolean {
  return r.device_type === "rtl_sdr";
}

export interface SchemeOptions {
  scheme: Scheme;
  /** Numbered: text before the number. */
  prefix: string;
  start: number;
  digits: number;
  style: FunctionStyle;
}

export const DEFAULT_OPTIONS: SchemeOptions = {
  scheme: "numbered",
  prefix: "",
  start: 1,
  digits: 3,
  style: "prefix",
};

const pad = (n: number, digits: number) => String(n).padStart(digits, "0");

/** Writable radios in USB port order, the order serials are handed out in. */
export function inPortOrder(radios: SerialRadio[]): SerialRadio[] {
  return radios
    .filter(isWritable)
    .sort((a, b) => compareUsbPorts(a.usb_port, b.usb_port) || a.id.localeCompare(b.id));
}

/**
 * Generated serials for the included radios, by id. Numbered: prefix +
 * start, start + 1, ... in USB port order. By function: each function
 * counts up on its own (ACARS-01, ACARS-02, VDL2-01 or 101, 102, 201).
 */
export function generateSerials(
  radios: SerialRadio[],
  included: Set<string>,
  functions: Record<string, string>,
  o: SchemeOptions,
): Record<string, string> {
  const out: Record<string, string> = {};
  const counters: Record<string, number> = {};
  let n = Math.max(0, Math.floor(o.start));
  for (const r of inPortOrder(radios)) {
    if (!included.has(r.id)) continue;
    if (o.scheme === "numbered") {
      out[r.id] = `${o.prefix.trim()}${pad(n, o.digits)}`;
      n += 1;
    } else {
      const f = functionInfo(functions[r.id] ?? "other");
      const i = (counters[f.id] = (counters[f.id] ?? 0) + 1);
      out[r.id] = o.style === "prefix" ? `${f.prefix}-${pad(i, 2)}` : pad(f.base + i, 3);
    }
  }
  return out;
}

export interface Row {
  radio: SerialRadio;
  included: boolean;
  generated: string;
  /** What will be written (the override when there is one). */
  serial: string;
  edited: boolean;
  changed: boolean;
  problem: string | null;
}

/** Each radio's final serial, with problems (bad characters, duplicates). */
export function buildRows(
  radios: SerialRadio[],
  included: Set<string>,
  generated: Record<string, string>,
  overrides: Record<string, string>,
): Row[] {
  const finalSerial = (r: SerialRadio) =>
    isWritable(r) && included.has(r.id) ? (overrides[r.id] ?? generated[r.id] ?? r.serial ?? "").trim() : r.serial ?? "";
  const counts = new Map<string, number>();
  for (const r of radios) {
    const key = finalSerial(r).toLowerCase();
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return inPortOrder(radios).map((r) => {
    const on = included.has(r.id);
    const serial = finalSerial(r);
    const duplicate = (counts.get(serial.toLowerCase()) ?? 0) > 1;
    return {
      radio: r,
      included: on,
      generated: generated[r.id] ?? "",
      serial,
      edited: on && overrides[r.id] !== undefined && overrides[r.id] !== generated[r.id],
      changed: on && serial !== (r.serial ?? ""),
      problem: on
        ? serialProblem(serial) ?? (duplicate ? "Another radio has this serial." : null)
        : duplicate
          ? "Shares its serial with another radio."
          : null,
    };
  });
}

/** Radios that start in the wizard: the ones with a factory or shared serial, or all when none do. */
export function initiallyIncluded(radios: SerialRadio[]): Set<string> {
  const writable = inPortOrder(radios);
  const counts = new Map<string, number>();
  for (const r of radios) {
    const k = (r.serial ?? "").toLowerCase();
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const needs = writable.filter(
    (r) => isFactorySerial(r.serial) || (counts.get((r.serial ?? "").toLowerCase()) ?? 0) > 1,
  );
  return new Set((needs.length ? needs : writable).map((r) => r.id));
}

export function portLabel(r: SerialRadio): string | null {
  if (r.usb_port) return `USB port ${r.usb_port}`;
  return r.usb ?? null;
}
