import type { DecodedMessage } from "./api";

export function fleetPoints(events: DecodedMessage[], sources: Set<string>) {
  const seen = new Set<string>();
  return events.flatMap(event => {
    if (!sources.has(event.source_node) || !event.metadata || typeof event.metadata !== "object") return [];
    const m = event.metadata as Record<string, unknown>;
    const lat = m.lat ?? m.latitude;
    const lon = m.lon ?? m.lng ?? m.longitude;
    if (typeof lat !== "number" || typeof lon !== "number" ||
        !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return [];
    const key = JSON.stringify([event.source_node, event.id]);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ key, source: event.source_node, decoder: event.decoder, lat, lon, time: event.timestamp }];
  });
}
