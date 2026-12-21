import type { AirplanesLiveStatus, PlaneWatchStatus, FeedConfig } from "./api";

export type ReceiverStatus = AirplanesLiveStatus | PlaneWatchStatus;

// Both manager adapters cache network checks for one minute.
export function receiverEvidence(status: ReceiverStatus | undefined, failed: boolean, age: number) {
  if (failed || !status) return "Status unavailable";
  if (!status.installed) return "Setup incomplete";
  if (status.state !== "running") return status.state ? "App " + status.state : "App state unknown";
  if ("api_key_set" in status && !status.api_key_set) return "Key required";
  if (status.source?.reachable === false) return "Source unreachable";
  if (!status.source) return "Source unknown";
  if (status.network_error || !status.network) return "Network check unavailable";
  // Measure time since the browser received the cached check on its own clock.
  if (!Number.isFinite(Date.parse(status.checked_at ?? ""))) return "Stale network check";
  if (!Number.isFinite(age) || age > 120_000 || age < 0) return "Stale network check";
  const network = status.network;
  if ("adsb" in network) {
    return network.adsb.connected ? "Feeder connected" : "Feeder disconnected";
  }
  return network.adsb_connected ? "Seen from your network" : "No connection seen from your network";
}

export function decodedRate(rate: number | undefined, failed: boolean) {
  if (failed || rate === undefined || !Number.isFinite(rate)) return "—";
  if (rate === 0) return "0";
  return rate < 1 ? "<1" : Math.round(rate).toLocaleString("en-US");
}

// Older managers can return arbitrary user-entered endpoints. Never display
// a full URL, credentials, or the synthetic host:0 used for dedicated apps.
export function savedEndpoint(feed: Pick<FeedConfig, "protocol" | "host" | "port">) {
  if (!feed.port) return "App-managed destination";
  if (!feed.protocol || !feed.host || !/^[a-z0-9.:[\]_-]+$/i.test(feed.host)) return "Destination hidden";
  return [feed.protocol.toUpperCase(), feed.host + ":" + feed.port].join(" ");
}

// Record identity is the saved ID, never the app name. Do not merge, delete
// or enable anything when an older station is opened in Control.
export function reviewSavedRoutes(feeds: FeedConfig[], installed: Set<string>) {
  const routes = new Map<string, number>();
  const route = (f: FeedConfig) => JSON.stringify([
    f.app_id ?? "", f.feed_type, (f.protocol ?? "").toLowerCase(), (f.host ?? "").trim().toLowerCase(), f.port,
  ]);
  for (const f of feeds) routes.set(route(f), (routes.get(route(f)) ?? 0) + 1);
  return feeds.map((feed) => {
    let reason = "";
    if ((routes.get(route(feed)) ?? 0) > 1) reason = "Another record lists the same source and destination.";
    else if (!feed.app_id || !installed.has(feed.app_id)) reason = "No matching app was found.";
    else if (feed.feed_type === "dedicated_app" || !feed.port) reason = "Check the connection in the app before changing this record.";
    else if (!feed.host?.trim() || savedEndpoint(feed) === "Destination hidden") reason = "Check the destination in the source app.";
    return { feed, reason };
  });
}
