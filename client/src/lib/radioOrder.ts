/**
 * Radio ordering. Radios are listed by the USB port they are plugged into,
 * so the list matches the hardware, until every RTL-SDR has a serial of its
 * own: then they are listed by serial (ACARS-01, ACARS-02, VDL2-01, ...).
 */

export interface OrderableRadio {
  id: string;
  device_type: string;
  serial: string | null;
  usb_port?: string | null;
}

/** Serials RTL-SDRs leave the factory with (or get from a blank EEPROM). */
const FACTORY_SERIALS = new Set(["", "0", "1", "00000000", "00000001", "unknown"]);

export function isFactorySerial(serial: string | null | undefined): boolean {
  return FACTORY_SERIALS.has((serial ?? "").trim().toLowerCase());
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** `1-1.10` after `1-1.9`; radios without a port last. */
export function compareUsbPorts(a?: string | null, b?: string | null): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const pa = a.split(/[-.]/).map(Number);
  const pb = b.split(/[-.]/).map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? -1;
    const y = pb[i] ?? -1;
    if (x !== y) return x - y;
  }
  return 0;
}

/** Natural order: `ACARS-2` before `ACARS-10`. */
export function compareSerials(a?: string | null, b?: string | null): number {
  return collator.compare(a ?? "", b ?? "");
}

/**
 * True when every RTL-SDR has a serial that isn't a factory default and no
 * two radios share one. Radios with factory serials of their own (Airspy,
 * SDRplay, ...) don't count either way.
 */
export function serialsAreSet(radios: OrderableRadio[]): boolean {
  const rtl = radios.filter((r) => r.device_type === "rtl_sdr");
  if (rtl.length === 0) return false;
  if (rtl.some((r) => isFactorySerial(r.serial))) return false;
  const seen = new Set<string>();
  for (const r of radios) {
    const key = (r.serial ?? "").trim().toLowerCase();
    if (!key) continue;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

/** Serials that more than one radio has (lowercase). */
export function sharedSerials(radios: OrderableRadio[]): Set<string> {
  const counts = new Map<string, number>();
  for (const r of radios) {
    const key = (r.serial ?? "").trim().toLowerCase();
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Set(Array.from(counts).filter(([, n]) => n > 1).map(([k]) => k));
}

export type RadioOrder = "usb" | "serial";

export function radioOrder(radios: OrderableRadio[]): RadioOrder {
  return serialsAreSet(radios) ? "serial" : "usb";
}

/** A sorted copy: by serial once serials are set, else by USB port. */
export function sortRadios<T extends OrderableRadio>(radios: T[]): T[] {
  const order = radioOrder(radios);
  return [...radios].sort((a, b) => {
    const primary =
      order === "serial"
        ? compareSerials(a.serial, b.serial) || compareUsbPorts(a.usb_port, b.usb_port)
        : compareUsbPorts(a.usb_port, b.usb_port) || compareSerials(a.serial, b.serial);
    return primary || a.id.localeCompare(b.id);
  });
}
