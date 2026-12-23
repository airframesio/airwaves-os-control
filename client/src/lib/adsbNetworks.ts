import type { AdsbNetwork, AdsbNetworksOverview } from "./api";

/** The app that feeds every network without a client of its own. */
export const RELAY_APP = "adsb-networks";
export const NETWORKS_KEY = "AIRWAVES_NETWORKS";
export const MLAT_KEY = "AIRWAVES_MLAT_NETWORKS";
export const IDS_KEY = "AIRWAVES_FEEDER_IDS";
/** Ports networks gave this station when it registered: `aussieadsb=41234`. */
export const PORTS_KEY = "AIRWAVES_FEED_PORTS";
export const NAME_KEY = "MLAT_USER";
/** What the manager shows in place of a saved key, and keeps it for when sent back. */
export const REDACTED = "__REDACTED__";

/**
 * The secret setting a registered station's key is kept in (`AUSSIEADSB_KEY`),
 * so the manager masks it like other networks' keys.
 */
export function stationKeySetting(id: string): string {
  return `${id.toUpperCase().replace(/-/g, "_")}_KEY`;
}

export type Tone = "good" | "warn" | "bad" | "off" | "busy";

/** Every status a network card shows. AIS adds "waiting": no ships heard, so nothing to send. */
export type FeedStatus = AdsbNetwork["status"] | "waiting";

export function statusTone(status: FeedStatus): Tone {
  switch (status) {
    case "connected":
    case "sending":
      return "good";
    case "starting":
      return "busy";
    case "disconnected":
    case "stopped":
      return "bad";
    case "unknown":
    case "waiting":
      return "warn";
    default:
      return "off";
  }
}

/** "820 B/s", "4.2 kB/s", "1.1 MB/s". */
export function formatRate(bps: number | null | undefined): string {
  if (bps == null || !Number.isFinite(bps)) return "—";
  if (bps < 1000) return `${Math.round(bps)} B/s`;
  if (bps < 1_000_000) return `${(bps / 1000).toFixed(bps < 10_000 ? 1 : 0)} kB/s`;
  return `${(bps / 1_000_000).toFixed(1)} MB/s`;
}

/** "45 s", "12 min", "5 h", "3 days". */
export function formatDuration(secs: number): string {
  if (secs < 120) return `${Math.round(secs)} s`;
  if (secs < 7200) return `${Math.floor(secs / 60)} min`;
  if (secs < 172_800) return `${Math.floor(secs / 3600)} h`;
  return `${Math.floor(secs / 86_400)} days`;
}

export function formatPercent(share: number | null | undefined): string {
  if (share == null || !Number.isFinite(share)) return "—";
  const p = share * 100;
  return `${p >= 99.95 || p === 0 ? p.toFixed(0) : p.toFixed(1)}%`;
}

/** Comma list of network ids, as the manager keeps them. */
export function parseIdList(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(/[;,\n]/)
    .map((s) => s.trim().toLowerCase())
    .filter((s, i, all) => s && all.indexOf(s) === i);
}

/** `id=FEEDERID;id=FEEDERID`. */
export function parseFeederIds(raw: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (raw ?? "").split(/[;\n]/)) {
    const [id, value] = part.split("=");
    if (id?.trim() && value?.trim()) out[id.trim().toLowerCase()] = value.trim();
  }
  return out;
}

const FEEDER_ID_RE = /^[A-Za-z0-9-]{8,64}$/;

/** Why a feeder ID a network handed out won't be accepted, or null. */
export function feederIdProblem(raw: string, format?: string): string | null {
  const id = raw.trim();
  if (format === "uuid") {
    if (!id) return "Paste your registered receiver UUID.";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ||
        id === "00000000-0000-0000-0000-000000000000") return "Use a valid receiver UUID (8-4-4-4-12).";
    return null;
  }
  if (!id) return "Paste the feeder ID the network gave you.";
  if (!FEEDER_ID_RE.test(id)) return "Feeder IDs are 8 to 64 letters, digits and dashes.";
  return null;
}

export interface RelaySelection {
  networks: string[];
  mlat: string[];
  /** Feeder IDs, by network. Kept for networks that are turned off. */
  ids: Record<string, string>;
  /** Beast ports assigned at registration, by network. Kept like the IDs. */
  ports: Record<string, string>;
  name: string;
}

/**
 * Start with the owner's saved feeds plus only the relay card they chose.
 * `registered`: networks whose keys are kept in their own setting (shown masked).
 */
export function relaySelection(env: Record<string, string>, add?: AdsbNetwork, registered: string[] = []): RelaySelection {
  const networks = parseIdList(env[NETWORKS_KEY]);
  // A stale MLAT setting must not opt a newly selected destination into location sharing.
  const mlat = parseIdList(env[MLAT_KEY]).filter((id) => networks.includes(id));
  if (add?.feed === "relay" && !networks.includes(add.id)) networks.push(add.id);
  const ids = parseFeederIds(env[IDS_KEY]);
  for (const id of registered) {
    const key = env[stationKeySetting(id)]?.trim();
    if (key) ids[id] = key;
  }
  return {
    networks,
    mlat,
    ids,
    ports: parseFeederIds(env[PORTS_KEY]),
    name: env[NAME_KEY] ?? "",
  };
}

const NAME_RE = /^[A-Za-z0-9_-]{0,40}$/;

/** What keeps the selection from being saved, in words (empty when it can be). */
export function selectionProblems(sel: RelaySelection, networks: AdsbNetwork[]): string[] {
  const problems: string[] = [];
  if (sel.networks.length === 0) problems.push("Pick at least one network.");
  for (const id of sel.networks) {
    const n = networks.find((x) => x.id === id);
    if (!n) problems.push(`${id} isn't a network this version knows.`);
    else if (n.feed !== "relay") problems.push(`${n.name} has its own app. Set it up from its card.`);
    else if (n.feeder_id === "registered") {
      if (!sel.ids[id]?.trim() || !/^\d{1,5}$/.test(sel.ports[id]?.trim() ?? ""))
        problems.push(`${n.name}: Register the station, or look up the key it gave you.`);
    } else if (n.feeder_id === "from_site" || (n.feeder_id === "site_optional" && sel.ids[id]?.trim())) {
      // An optional ID left empty is made by the manager.
      const p = feederIdProblem(sel.ids[id] ?? "", n.feeder_id_format);
      if (p) problems.push(`${n.name}: ${p}`);
    }
  }
  if (!NAME_RE.test(sel.name.trim())) problems.push("The feeder name can use letters, digits, dashes and underscores (up to 40).");
  return problems;
}

/**
 * The env the manager turns into one connection per network. Registered
 * stations' keys go in their own settings (empty clears one; a masked one is
 * kept by the manager).
 */
export function relayEnv(sel: RelaySelection, registered: string[] = []): Record<string, string> {
  const pairs = (m: Record<string, string>) =>
    Object.entries(m)
      .filter(([, v]) => v.trim())
      .map(([k, v]) => `${k}=${v.trim()}`)
      .sort()
      .join(";");
  const keys = Object.fromEntries(registered.map((id) => [stationKeySetting(id), sel.ids[id]?.trim() ?? ""]));
  const ids = Object.fromEntries(Object.entries(sel.ids).filter(([id]) => !registered.includes(id)));
  return {
    ...keys,
    [NETWORKS_KEY]: sel.networks.join(","),
    [MLAT_KEY]: sel.mlat.filter((id) => sel.networks.includes(id)).join(","),
    [IDS_KEY]: pairs(ids),
    [PORTS_KEY]: pairs(sel.ports),
    // Always sent: saved settings are merged, and a blank name asks the
    // manager for a new anonymous one.
    [NAME_KEY]: sel.name.trim(),
  };
}

export function toggle(list: string[], id: string, on: boolean): string[] {
  return on ? (list.includes(id) ? list : [...list, id]) : list.filter((x) => x !== id);
}

/** Where to manage a network's own app. */
export function appPath(n: AdsbNetwork): string {
  const id = n.app_id ?? n.id;
  return id === "plane-watch" ? "/plane-watch" : `/store/${id}`;
}

export type Filter = "fed" | "all" | "open" | "account";

export function filterNetworks(networks: AdsbNetwork[], filter: Filter, query = ""): AdsbNetwork[] {
  const q = query.trim().toLowerCase();
  return networks
    .filter((n) => {
      if (filter === "fed" && !n.enabled) return false;
      if (filter === "open" && n.account === "required") return false;
      if (filter === "account" && n.account !== "required") return false;
      if (!q) return true;
      return [n.name, n.region, n.summary, n.id].some((s) => s.toLowerCase().includes(q));
    })
    .sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name));
}

/** Tile values for the summary row. */
export function summary(o: AdsbNetworksOverview | undefined) {
  const t = o?.totals;
  return {
    fed: t ? `${t.enabled}` : "—",
    of: t ? `of ${t.available}` : "",
    connected: t ? `${t.connected}` : "—",
    mlat: t ? `${t.mlat_in_sync}` : "—",
    sent: formatRate(t?.sent_bytes_per_s),
    allUp: !!t && t.enabled > 0 && t.connected === t.enabled,
  };
}
