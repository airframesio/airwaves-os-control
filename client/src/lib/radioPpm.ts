/** A radio's frequency correction (`ppm`) on the Radios page. */

/**
 * Read a typed frequency correction: "1.5", "-0.34", "52 ppm". Empty is no
 * correction (undefined); null is something that can't be used.
 */
export function parsePpm(text: string, max = 200): number | undefined | null {
  if (!text.trim()) return undefined;
  const t = text.trim().replace(/ppm$/i, "").trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(t)) return null;
  // The manager hands xng three decimals, so that is what is kept.
  const n = Math.round(Number(t) * 1000) / 1000;
  if (!Number.isFinite(n) || Math.abs(n) > max) return null;
  return n === 0 ? undefined : n;
}

/**
 * How a kind of radio takes a frequency correction: not at all (the Airspy
 * HF+), from some xng release on, or always (RTL-SDR, SDRplay).
 */
export function ppmSupport(
  deviceType: string | undefined,
  minXng?: { airspy: string; hackrf: string },
): { supported: boolean; minXng?: string } {
  if (deviceType === "airspy_hf") return { supported: false };
  if (deviceType === "airspy") return { supported: true, minXng: minXng?.airspy ?? "0.44.0" };
  if (deviceType === "hack_rf") return { supported: true, minXng: minXng?.hackrf ?? "0.43.0" };
  return { supported: true };
}
