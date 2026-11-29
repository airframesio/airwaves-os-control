import type { MessageStats } from "./api";

/**
 * Message stats for demo mode only (VITE_AIRWAVES_DEMO): a plausible day of
 * traffic for the demo apps, shaped like GET /messages/stats.
 */
export function demoMessageStats(now = Date.now()): MessageStats {
  const hour = 3_600_000;
  const start = Math.floor(now / hour) * hour - 23 * hour;
  const decoders: Record<string, number> = { xng: 60, acarsdec: 14, dumpvdl2: 22, "ais-catcher": 9 };
  const series = Array.from({ length: 24 }, (_, i) => {
    const t = start + i * hour;
    const h = new Date(t).getHours();
    // Quiet overnight, busiest in the afternoon.
    const shape = 0.25 + 0.75 * Math.max(0, Math.sin(((h - 5) / 24) * Math.PI * 2 - Math.PI / 6) * 0.5 + 0.5);
    const by_decoder = Object.fromEntries(
      Object.entries(decoders).map(([d, perMin]) => [d, Math.round(perMin * 60 * shape * (0.9 + ((i * 7 + d.length) % 5) / 25))]),
    );
    return { t: new Date(t).toISOString(), total: Object.values(by_decoder).reduce((a, b) => a + b, 0), by_decoder };
  });
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  const window_by_decoder: Record<string, number> = {};
  for (const p of series) for (const [d, n] of Object.entries(p.by_decoder)) window_by_decoder[d] = (window_by_decoder[d] ?? 0) + n;
  const by_type = { acars: 31, vdl2: 38, adsb: 24, ais: 9, hfdl: 3 };
  return {
    since: new Date(start).toISOString(),
    bucket_minutes: 60,
    series,
    per_minute: { total: sum(decoders), by_decoder: decoders, by_type },
    this_minute: { total: 0, by_decoder: {}, by_type: {} },
    window: { total: sum(window_by_decoder), by_decoder: window_by_decoder, by_type: {} },
  };
}
