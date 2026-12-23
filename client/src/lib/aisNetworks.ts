import type { AisField, AisNetwork, AisNetworksOverview } from "./api";
import { formatRate } from "./adsbNetworks.ts";

/** The app that sends AIS to every network picked on the AIS networks page. */
export const RELAY_APP = "ais-networks";
export const NETWORKS_KEY = "AIRWAVES_AIS_NETWORKS";
/** The network that xng feeds itself, so the feeder never sends it a second copy. */
export const XNG_FED = "airframes";

/** `AIS_<ID>_<FIELD>`, the env key the manager keeps a network's setting under. */
export function envKey(networkId: string, field: string): string {
  return `AIS_${networkId.toUpperCase().replace(/-/g, "_")}_${field.toUpperCase()}`;
}

/** Keys are never read back from the device: a blank key field keeps the saved one. */
export function isSecret(f: Pick<AisField, "name">): boolean {
  return f.name === "key";
}

export function hasSavedSecret(n: AisNetwork, f: AisField): boolean {
  return n.saved.some((s) => s.name === f.name && s.secret);
}

export interface AisSelection {
  networks: string[];
  /** Typed values by env key. Keys hold only what was typed this time. */
  values: Record<string, string>;
  /** Saved keys to remove (optional keys only). */
  forget: string[];
}

/** What the feeder runs with now, from the overview (saved settings of networks turned off included). */
export function aisSelection(networks: AisNetwork[]): AisSelection {
  const values: Record<string, string> = {};
  for (const n of networks)
    for (const s of n.saved) if (!s.secret && s.value != null) values[envKey(n.id, s.name)] = s.value;
  return { networks: networks.filter((n) => n.enabled).map((n) => n.id), values, forget: [] };
}

const HOST_RE = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const IPV6_RE = /^[0-9a-f:]{2,39}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Why a value won't be accepted, in the manager's words, or null when it will. */
export function fieldProblem(n: AisNetwork, f: AisField, raw: string, saved = false): string | null {
  const v = raw.trim();
  if (!v) return f.required && !saved ? `${n.name} needs its ${f.label.toLowerCase()}.` : null;
  const bad = (what: string) => `The ${f.label.toLowerCase()} for ${n.name} ${what}.`;
  switch (f.name) {
    case "port": {
      const p = Number(v);
      return /^\d{1,5}$/.test(v) && p >= 1 && p <= 65535 ? null : bad("must be a port number (1-65535)");
    }
    case "host": {
      const h = v.replace(/\.+$/, "").toLowerCase();
      return HOST_RE.test(h) || IPV6_RE.test(h) ? null : bad("must be a host name or IP address");
    }
    case "key":
      if (n.output.type === "hub")
        return UUID_RE.test(v.toLowerCase()) ? null : bad("looks like 12345678-abcd-4ef0-9876-0123456789ab");
      return v.length <= 200 && /^[\x21-\x7e]+$/.test(v) ? null : bad("can't hold spaces or characters outside plain ASCII");
    case "callsign": {
      const [call, ssid = "", ...rest] = v.toUpperCase().split("-");
      const callOk = /^[A-Z0-9]{3,7}$/.test(call) && /\d/.test(call);
      const ssidOk = rest.length === 0 && /^[A-Z0-9]{0,2}$/.test(ssid);
      return callOk && ssidOk ? null : bad("must be an amateur radio callsign, like N0CALL or N0CALL-10");
    }
    case "station": {
      if (n.id === XNG_FED) {
        const s = v.toUpperCase().endsWith("-AIS") ? v : `${v}-AIS`;
        return s.length <= 64 && /^[A-Za-z0-9_-]+$/.test(s) ? null : bad("can only hold letters, digits, - and _");
      }
      return v.length <= 64 && /^[A-Za-z0-9_.-]+$/.test(v) ? null : bad("can only hold letters, digits, -, _ and .");
    }
    default:
      return v.length <= 64 && /^[A-Za-z0-9_.-]+$/.test(v) ? null : bad("can only hold letters, digits, -, _ and .");
  }
}

/** What keeps the selection from being saved, in words (empty when it can be). */
export function selectionProblems(sel: AisSelection, networks: AisNetwork[], fromXng: boolean): string[] {
  const problems: string[] = [];
  if (sel.networks.length === 0) problems.push("Pick at least one network.");
  for (const id of sel.networks) {
    const n = networks.find((x) => x.id === id);
    if (!n) {
      problems.push(`${id} isn't a network this version knows.`);
      continue;
    }
    if (n.id === XNG_FED && fromXng) {
      problems.push(`xng sends AIS to ${n.name} itself. Turn ${n.name} off here, or pick another AIS source.`);
      continue;
    }
    for (const f of n.fields) {
      const key = envKey(n.id, f.name);
      const saved = isSecret(f) && hasSavedSecret(n, f) && !sel.forget.includes(key);
      const p = fieldProblem(n, f, sel.values[key] ?? "", saved);
      if (p) problems.push(p);
    }
  }
  return problems;
}

/**
 * The env the manager turns into one output per network. Keys go only when
 * typed (or forgotten); a key left blank keeps the one the device has.
 */
export function aisEnv(sel: AisSelection, networks: AisNetwork[]): Record<string, string> {
  const env: Record<string, string> = { [NETWORKS_KEY]: sel.networks.join(",") };
  for (const n of networks) {
    const on = sel.networks.includes(n.id);
    for (const f of n.fields) {
      const key = envKey(n.id, f.name);
      const v = (sel.values[key] ?? "").trim();
      if (isSecret(f)) {
        if (v) env[key] = v;
        else if (sel.forget.includes(key)) env[key] = "";
      } else if (on) {
        env[key] = v;
      }
    }
  }
  return env;
}

export function toggle(list: string[], id: string, on: boolean): string[] {
  return on ? (list.includes(id) ? list : [...list, id]) : list.filter((x) => x !== id);
}

/** How a network takes its copy, in words. */
export function transportLabel(n: Pick<AisNetwork, "output">): string {
  switch (n.output.type) {
    case "udp":
      return "NMEA over UDP";
    case "http":
      return "HTTP upload";
    case "hub":
      return "Community hub";
    default:
      return n.output.type;
  }
}

export type Filter = "fed" | "all" | "open" | "account";

export function filterNetworks(networks: AisNetwork[], filter: Filter, query = ""): AisNetwork[] {
  const q = query.trim().toLowerCase();
  return networks
    .filter((n) => {
      if (filter === "fed" && !n.enabled && !n.fed_by) return false;
      if (filter === "open" && n.account === "required") return false;
      if (filter === "account" && n.account !== "required") return false;
      if (!q) return true;
      return [n.name, n.region, n.summary, n.id].some((s) => s.toLowerCase().includes(q));
    })
    .sort(
      (a, b) =>
        Number(b.enabled || !!b.fed_by) - Number(a.enabled || !!a.fed_by) || a.name.localeCompare(b.name),
    );
}

/** "1,240/min". */
export function formatPerMinute(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${Math.round(v).toLocaleString("en-US")}/min`;
}

/** Tile values for the summary row. */
export function summary(o: AisNetworksOverview | undefined) {
  const t = o?.totals;
  const viaXng = o?.networks.filter((n) => !n.enabled && n.fed_by).length ?? 0;
  return {
    fed: t ? `${t.enabled}` : "—",
    of: t ? `of ${t.available}` : "",
    viaXng,
    connected: t ? `${t.connected}` : "—",
    ships: o?.relay.vessels != null ? `${o.relay.vessels}` : "—",
    sent: formatRate(t?.sent_bytes_per_s),
    allUp: !!t && t.enabled > 0 && t.connected === t.enabled,
  };
}
