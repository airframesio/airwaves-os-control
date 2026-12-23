import type { AdsbNetwork, AdsbNetworksOverview, RegisteredStation } from "./api";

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

/** A masked key can only stand for an existing credential, never a new registration. */
export function savedStationPort(key?: string, port?: string): string | undefined {
  if (!key || (key !== REDACTED && !FEEDER_ID_RE.test(key))) return;
  if (port && /^[0-9]{1,5}$/.test(port) && Number(port) > 0 && Number(port) <= 65535) return port;
}

export function validStationReply(st: RegisteredStation, lookupKey?: string): boolean {
  return typeof st?.key === "string" && FEEDER_ID_RE.test(st.key) &&
    (lookupKey === undefined || lookupKey === st.key) &&
    Number.isInteger(st.port) && st.port > 0 && st.port <= 65535;
}

// Older managers may also include the credential in the rendered feeder config.
export function privateRelayField(appId: string, key: string): boolean {
  return appId === RELAY_APP && (key === IDS_KEY || key === "ULTRAFEEDER_CONFIG" || key.endsWith("_KEY"));
}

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

/** Start with the owner's saved feeds plus only the relay card they chose. */
export function relaySelection(env: Record<string, string>, add?: AdsbNetwork, registered: string[] = []): RelaySelection {
  const networks = parseIdList(env[NETWORKS_KEY]);
  // A stale MLAT setting must not opt a newly selected destination into location sharing.
  const mlat = parseIdList(env[MLAT_KEY]).filter((id) => networks.includes(id));
  if (add?.feed === "relay" && !networks.includes(add.id)) networks.push(add.id);
  const ids = parseFeederIds(env[IDS_KEY]);
  // A prior version stored AussieADSB in the shared ID list. The manager
  // restores the saved key when sent its marker. Never copy a saved token
  // into the dialog, even if the device supplies the old unmasked format.
  for (const id of Array.from(new Set(["aussieadsb", ...registered]))) {
    const key = env[stationKeySetting(id)]?.trim() || ids[id];
    if (key && (key === REDACTED || FEEDER_ID_RE.test(key))) ids[id] = REDACTED;
    else delete ids[id];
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
      if (!savedStationPort(sel.ids[id], sel.ports[id]))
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
 * stations' keys go in their own settings. The manager preserves a masked
 * value. Omit absent keys because an empty value would request removal.
 */
export function relayEnv(sel: RelaySelection, registered: string[] = []): Record<string, string> {
  const pairs = (m: Record<string, string>) =>
    Object.entries(m)
      .filter(([, v]) => v.trim())
      .map(([k, v]) => `${k}=${v.trim()}`)
      .sort()
      .join(";");
  // Keep AussieADSB private even if a registry refresh omits its card.
  const secrets = new Set(["aussieadsb", ...registered]);
  const keys = Object.fromEntries(Object.entries(sel.ids)
    .filter(([id, key]) => secrets.has(id) && key.trim())
    .map(([id, key]) => [stationKeySetting(id), key.trim()]));
  const ids = Object.fromEntries(Object.entries(sel.ids).filter(([id]) => !secrets.has(id)));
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
