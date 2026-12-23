import { needsKey, type Choice, type FeedRoute } from "./feedRoutes.ts";
import type { AdsbNetwork } from "./api";

const clients = { "airplanes-live": "Airplanes.live", "plane-watch": "Plane.Watch" };
export type PlanNetwork = keyof typeof clients;
export const planSizeLimit = 1024;
export const catalogPlanSizeLimit = 4096;
export type FeedPlan =
  | { version: 1; networks: PlanNetwork[] }
  | { version: 2; networks: string[] };

// Only accept the dedicated offline export. A full station checklist may
// contain configuration, URLs and prices. Never use any of it here.
export function readFeedPlan(text: string): FeedPlan {
  if (text.length > catalogPlanSizeLimit) throw Error("Plan too large");
  const data = JSON.parse(text);
  const ids = data?.networks;
  if (!Array.isArray(ids) || !ids.length || ids.length > 64 || Object.keys(data).length !== 2 ||
      !ids.every(id => typeof id === "string" && id.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) ||
      new Set(ids).size !== ids.length ||
      // The only allowed strings are ASCII identifiers without spaces.
      // Reject duplicate object keys that JSON.parse would silently overwrite.
      JSON.stringify(data) !== text.replace(/[\t\n\r ]/g, "")) {
    throw Error("Unknown feed plan");
  }
  // Every accepted character is ASCII, so the length is also the UTF-8 size.
  if (data.format === "adsb.world/airwaves/v1" && text.length <= planSizeLimit &&
      ids.every(id => Object.hasOwn(clients, id))) {
    return { version: 1, networks: ids };
  }
  if (data.format === "adsb.world/airwaves/v2") return { version: 2, networks: ids };
  throw Error("Unknown feed plan");
}

interface CatalogReview {
  id: string;
  name: string;
  detail: string;
  setup?: boolean;
  resume?: never;
}

// V2 requests navigation only. Resolve exact network IDs against this device,
// never URLs, app IDs, display names or site slugs supplied by a file.
export function reviewCatalogPlan(ids: string[], networks: AdsbNetwork[], routes: FeedRoute[]): CatalogReview[] {
  return ids.map(id => {
    const matches = networks.filter(n => n.id === id);
    const n = matches[0];
    if (matches.length !== 1 || !n.name || typeof n.enabled !== "boolean" ||
        !(n.feed === "app" ? n.app_id === id : n.feed === "relay" && !n.app_id)) {
      return { id, name: id, detail: "Unavailable in this station’s ADS-B catalog. Check for an Airwaves OS update." };
    }
    const destination = { id: n.id, name: n.name };
    const outputs = routes.filter(r => !r.saved_only && r.destination === id);
    const expected = n.feed === "app" ? "dedicated" : "relay";
    if (outputs.length > 1 || outputs.some(r => !n.enabled || r.data_class !== "adsb" ||
        r.adapter !== expected || r.issues.length > 0)) {
      return { ...destination, detail: "Review existing outputs in My apps before adding another feed." };
    }
    const detail = n.enabled ? "Already configured. Check this station’s activity with the network."
      : n.feed === "app" ? "Review the feeder app and its source on this station."
      : "Review this destination in the ADS-B Networks Feeder.";
    return { ...destination, setup: true, detail };
  });
}

export interface FeedReview {
  id: PlanNetwork;
  name: string;
  detail: string;
  state: "absent" | "enabled" | "paused" | "unknown";
  setup?: boolean;
  resume?: Choice;
}

// Match only current manager routes. Do not infer which radio to use,
// install a second client, pause other feeds or choose MLAT settings.
export function reviewFeedPlan(ids: PlanNetwork[], installed: ReadonlySet<string>,
  routes: FeedRoute[], choices: Choice[]): FeedReview[] {
  return ids.map((id): FeedReview => {
    const network = { id, name: clients[id] };
    const matches = routes.filter(r => r.destination === id && !r.saved_only);
    if (!matches.length && !installed.has(id)) {
      return { ...network, state: "absent", setup: true, detail: id === "plane-watch"
        ? "Choose a Beast source and enter this receiver’s ATC key during setup."
        : "Choose a Beast source during setup. The station generates a feeder ID." };
    }
    const matchesUI = choices.filter(c => c.route.destination === id);
    const choice = matchesUI[0];
    const managed = choice && (choice.route.adapter === "dedicated" ? installed.has(id) && choice.owner === id :
      choice.route.adapter === "native" && choice.owner === "ultrafeeder" && installed.has("ultrafeeder") &&
        !installed.has(id) && id === "airplanes-live");
    if (!managed || matches.length !== 1 || matchesUI.length !== 1 || choice.route.id !== matches[0].id ||
        routes.filter(r => r.id === choice.route.id).length !== 1 ||
        typeof choice.enabled !== "boolean" || choice.route.data_class !== "adsb" || choice.route.saved_only || choice.route.issues.length) {
      return { ...network, state: "unknown", detail: "Check for duplicate feeds or unavailable sources in My apps." };
    }
    if (needsKey(choice)) return { ...network, state: "unknown", detail: "Enter this receiver’s key in Plane.Watch first." };
    if (choice.enabled) return { ...network, state: "enabled", detail: "Already enabled. Verify receipt with the network." };
    return { ...network, state: "paused", detail: "Paused. " + choice.impact, resume: choice };
  });
}

// Generate the entire file from fixed labels. Route IDs, endpoint strings,
// credentials and other manager data must never cross the file boundary.
export function stationSummary(installed: ReadonlySet<string>, routes: FeedRoute[], choices: Choice[],
  adsbThisMinute: number | undefined, ageMs: number) {
  const [live, watch] = reviewFeedPlan(["airplanes-live", "plane-watch"], installed, routes, choices);
  const fresh = Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= 30_000;
  return {
    format: "airwaves/adsb.world/v1",
    decoders: ["readsb", "ultrafeeder", "xng", "dump1090"].filter(id => installed.has(id)),
    feeds: { "airplanes-live": live.state, "plane-watch": watch.state },
    // Unlike a running route or an IP-based network check, this bucket
    // records actual messages. They may have come from another receiver.
    activity: fresh && typeof adsbThisMinute === "number" && Number.isSafeInteger(adsbThisMinute) &&
      adsbThisMinute > 0 ? "receiving" : "unknown",
  };
}

import type { AirplanesLiveStatus, PlaneWatchStatus } from "./api";

// This separate export is explicitly requested, previewed and downloaded locally.
// No raw network response, token, endpoint, coordinates or station identifier.
export function telemetrySnapshot(summary: ReturnType<typeof stationSummary>,
  count: number | undefined, started: number, now: number,
  live?: AirplanesLiveStatus, watch?: PlaneWatchStatus) {
  const at = Math.floor(now / 1000);
  const fresh = now >= started && now - started <= 30_000;
  function evidence(id: PlanNetwork, info?: AirplanesLiveStatus | PlaneWatchStatus) {
    const state = fresh ? summary.feeds[id] : "unknown";
    const settings = { setting: state };
    // The gateway and the exporting browser use independent clocks. Allow
    // modest positive skew, but never move expiry into the future. If the
    // gateway is ahead, age the observation by its full 60s cache lifetime.
    const observed = Math.floor(Date.parse(info?.checked_at ?? "") / 1000);
    const checked = observed > at ? Math.floor(started / 1000) - 60 : observed;
    if (state !== "enabled" || !info?.installed || info.state !== "running" || info.network_error ||
        !info.network || !Number.isFinite(checked) || checked < at - 120 || observed > at + 30 ||
        info.source?.reachable !== true) return settings;
    if ("api_key_set" in info && !info.api_key_set) return settings;
    const scoped = "adsb" in info.network;
    if (scoped !== (id === "plane-watch")) return settings;
    const connected = "adsb" in info.network ? info.network.adsb?.connected : info.network.adsb_connected;
    if (typeof connected !== "boolean") return settings;
    return { ...settings, via: scoped ? "airwaves-key" : "airwaves-ip", checked,
      status: connected ? "connected" : "unseen" };
  }
  const valid = fresh && typeof count === "number" && Number.isSafeInteger(count) && count >= 0 && count <= 1e9;
  return {
    format: "adsb.world/telemetry/v1", source: "airwaves", at,
    samples: valid ? [{ at, manager: count }] : [],
    feeds: {
      "airplanes-live": evidence("airplanes-live", live),
      "plane-watch": evidence("plane-watch", watch),
    },
  };
}
