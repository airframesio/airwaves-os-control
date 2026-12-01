/**
 * How airband channels are shared out across the radios set to airband.
 * Mirrors airwaves-manager `xng::allocate_airband` and `airband_span_mhz`,
 * so the page shows the split the manager writes to xng's station file.
 */
import { usableMhz } from "@/lib/sdrCapabilities";
import type { XngRadioCapture } from "@/lib/api";

/** What an RTL-SDR (or a radio we know nothing about) hears at once, MHz. */
export const MAX_SPAN_MHZ = 2.0;
/** Widest span any radio is given; twelve channels never need more. */
export const WIDEST_SPAN_MHZ = 8.0;
/** Most channels one radio is given. */
export const MAX_CHANNELS_PER_RADIO = 12;

/**
 * Widest spread of airband channels a radio hears at once (MHz): its
 * capture width from the SDR catalog, since xng picks the sample rate from
 * the channels (Airspy Mini 6 MS/s, R2 10 MS/s). RTL-SDRs keep 2 MHz.
 */
export function airbandSpanMhz(radio: { device_type: string; capture?: XngRadioCapture }): number {
  if (radio.device_type === "rtl_sdr" || radio.device_type === "unknown") return MAX_SPAN_MHZ;
  const mhz = Math.round(usableMhz(radio) * 10) / 10;
  return Math.min(WIDEST_SPAN_MHZ, Math.max(0.1, mhz));
}

export interface Allocation<T> {
  /** One share per radio, in the order of the spans given. */
  groups: T[][];
  /** Why the channels don't fit the radios, or null. */
  problem: string | null;
  /** Radios the channels need at least. */
  needed: number;
}

const fmt = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/**
 * Room for airband channels on one radio: a span in MHz, or (a radio that
 * also runs other modes) its span plus a test that channels from `lo` to
 * `hi` MHz still fit one capture beside those modes (manager
 * `xng::AirbandRoom`).
 */
export type AirbandRoom = number | { span: number; fits: (lo: number, hi: number) => boolean };

export const roomSpan = (r: AirbandRoom) => (typeof r === "number" ? r : r.span);

export function roomFits(r: AirbandRoom, lo: number, hi: number): boolean {
  if (hi - lo > roomSpan(r) + 1e-9) return false;
  return typeof r === "number" || r.fits(lo, hi);
}

/** End (exclusive) of the run a radio with `room` takes from index `i`; `i` when channel `i` doesn't fit it. */
function run(f: number[], i: number, room: AirbandRoom): number {
  let j = i;
  while (j < f.length && j - i < MAX_CHANNELS_PER_RADIO && roomFits(room, f[i], f[j])) j++;
  return j;
}

/** Fewest radios covering `f` (sorted MHz); per radio its [start, end) or null. */
function cover(f: number[], spans: AirbandRoom[]): ([number, number] | null)[] | null {
  const n = Math.min(spans.length, 20);
  const memo = new Map<string, [number, number] | null>();
  const best = (i: number, used: number): [number, number] | null => {
    if (i >= f.length) return [0, -1];
    const key = `${i}:${used}`;
    const had = memo.get(key);
    if (had !== undefined) return had;
    let out: [number, number] | null = null;
    for (let r = 0; r < n; r++) {
      if (used & (1 << r)) continue;
      const j = run(f, i, spans[r]);
      if (j === i) continue;
      const rest = best(j, used | (1 << r));
      if (rest && (!out || rest[0] + 1 < out[0])) out = [rest[0] + 1, r];
    }
    memo.set(key, out);
    return out;
  };
  const ranges: ([number, number] | null)[] = Array.from({ length: n }, () => null);
  let i = 0;
  let used = 0;
  while (i < f.length) {
    const b = best(i, used);
    if (!b) return null;
    const r = b[1];
    const j = run(f, i, spans[r]);
    ranges[r] = [i, j];
    used |= 1 << r;
    i = j;
  }
  return ranges;
}

/** Radios needed: the given ones first (widest run each time), then RTL-SDR-wide ones. */
function neededRadios(f: number[], spans: AirbandRoom[]): number {
  const left = [...spans];
  const extra = Math.min(MAX_SPAN_MHZ, ...spans.map(roomSpan));
  let i = 0;
  let n = 0;
  while (i < f.length) {
    let k = -1;
    let j = Math.max(i + 1, run(f, i, extra));
    left.forEach((s, idx) => {
      const e = run(f, i, s);
      if (e > i && (k < 0 || e > j)) {
        k = idx;
        j = e;
      }
    });
    if (k >= 0) left.splice(k, 1);
    i = j;
    n++;
  }
  return n;
}

/**
 * Share `channels` out across airband radios with room `spans[i]` each
 * (in the manager's radio order): each radio a run of neighbouring channels
 * within its span, at most MAX_CHANNELS_PER_RADIO, on as few radios as
 * possible; spare radios then take the upper part of the largest share that
 * fits them. When they don't fit, `groups` holds the radios' shares plus
 * extra groups for the radios still needed.
 */
export function allocateAirband<T>(channels: T[], spans: AirbandRoom[], mhzOf: (c: T) => number): Allocation<T> {
  const sorted = [...channels].sort((a, b) => mhzOf(a) - mhzOf(b));
  const f = sorted.map(mhzOf);
  const radios = spans.length;
  if (radios === 0) return { groups: [], problem: null, needed: neededRadios(f, [MAX_SPAN_MHZ]) };
  const ranges = cover(f, spans);
  if (!ranges) {
    // The radios can't cover them, so at least one more (a radio whose
    // other modes leave no room counts for nothing).
    const needed = Math.max(radios + 1, neededRadios(f, spans));
    // Show the radios' best effort, then what is left in RTL-SDR-sized groups.
    const groups: T[][] = [];
    let i = 0;
    const left = spans.map((s, idx) => ({ s, idx }));
    const shares: T[][] = spans.map(() => []);
    while (i < f.length && left.length) {
      let k = 0;
      let j = run(f, i, left[0].s);
      left.forEach((r, idx) => {
        const e = run(f, i, r.s);
        if (e > j) {
          k = idx;
          j = e;
        }
      });
      if (j === i) break;
      shares[left[k].idx] = sorted.slice(i, j);
      left.splice(k, 1);
      i = j;
    }
    groups.push(...shares);
    while (i < f.length) {
      const j = run(f, i, MAX_SPAN_MHZ);
      groups.push(sorted.slice(i, j));
      i = j;
    }
    return {
      groups,
      needed,
      problem:
        radios === 1
          ? `These channels need ${needed} radios. This radio hears channels within ${fmt(roomSpan(spans[0]))} MHz of each other${typeof spans[0] === "number" ? "" : ", beside its other modes"}, up to ${MAX_CHANNELS_PER_RADIO}.`
          : `These channels need ${needed} radios and ${radios} are set to airband.`,
    };
  }
  const groups: T[][] = spans.map((_, r) => {
    const rg = ranges[r];
    return rg ? sorted.slice(rg[0], rg[1]) : [];
  });
  const needed = groups.filter((g) => g.length).length;
  for (let i = 0; i < radios; i++) {
    if (groups[i].length) continue;
    const order = groups
      .map((g, j) => ({ g, j }))
      .filter(({ g }) => g.length > 1)
      .sort((a, b) => b.g.length - a.g.length || a.j - b.j);
    for (const { g, j } of order) {
      const top = mhzOf(g[g.length - 1]);
      let k = Math.floor(g.length / 2);
      while (k > 1 && !roomFits(spans[i], mhzOf(g[g.length - k]), top)) k--;
      if (k >= 1 && roomFits(spans[i], mhzOf(g[g.length - k]), top)) {
        groups[i] = groups[j].splice(groups[j].length - k);
        break;
      }
    }
  }
  const problem =
    channels.length > 0 && channels.length < radios
      ? `${radios} radios are set to airband but there ${channels.length === 1 ? "is 1 channel" : `are ${channels.length} channels`}. Add channels or use a radio for another mode.`
      : null;
  return { groups, problem, needed };
}

export const spanOf = (mhz: number[]) => (mhz.length ? Math.max(...mhz) - Math.min(...mhz) : 0);
