/**
 * How airband channels are shared out across the radios set to airband.
 * Mirrors airwaves-manager `xng::allocate_airband`, so the page shows the
 * split the manager writes to xng's station file.
 */

/** One radio hears channels within this many MHz of each other. */
export const MAX_SPAN_MHZ = 2.0;
/** Most channels one radio is given. */
export const MAX_CHANNELS_PER_RADIO = 12;

export interface Allocation<T> {
  /** One group per radio, lowest frequencies first. */
  groups: T[][];
  /** Why the channels don't fit the radios, or null. */
  problem: string | null;
  /** Radios the channels need at least. */
  needed: number;
}

/**
 * Pack the channels into the fewest groups that each fit one radio, then
 * give spare radios half of the largest group so every radio has work.
 */
export function allocateAirband<T>(channels: T[], radios: number, mhzOf: (c: T) => number): Allocation<T> {
  const sorted = [...channels].sort((a, b) => mhzOf(a) - mhzOf(b));
  const groups: T[][] = [];
  for (const c of sorted) {
    const g = groups[groups.length - 1];
    if (g && g.length < MAX_CHANNELS_PER_RADIO && mhzOf(c) - mhzOf(g[0]) <= MAX_SPAN_MHZ + 1e-9) g.push(c);
    else groups.push([c]);
  }
  const needed = groups.length;
  if (radios <= 0) return { groups, problem: null, needed };
  if (groups.length > radios) {
    return {
      groups,
      needed,
      problem:
        radios === 1
          ? `These channels need ${needed} radios. One radio hears channels within ${MAX_SPAN_MHZ} MHz of each other, up to ${MAX_CHANNELS_PER_RADIO}.`
          : `These channels need ${needed} radios and ${radios} are set to airband.`,
    };
  }
  while (groups.length < radios) {
    let pick = -1;
    groups.forEach((g, i) => {
      if (g.length > 1 && (pick < 0 || g.length > groups[pick].length)) pick = i;
    });
    if (pick < 0) break;
    const g = groups[pick];
    groups.splice(pick + 1, 0, g.splice(Math.ceil(g.length / 2)));
  }
  const problem =
    channels.length > 0 && groups.length < radios
      ? `${radios} radios are set to airband but there ${channels.length === 1 ? "is 1 channel" : `are ${channels.length} channels`}. Add channels or use a radio for another mode.`
      : null;
  return { groups, problem, needed };
}

export const spanOf = (mhz: number[]) => (mhz.length ? Math.max(...mhz) - Math.min(...mhz) : 0);
