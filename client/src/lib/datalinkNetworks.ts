import type {
  DatalinkDecoder,
  DatalinkMode,
  DatalinkModeStatus,
  DatalinkNetwork,
  DatalinkNetworksOverview,
  DatalinkSupply,
} from "./api.ts";

export const MODE_LABEL: Record<DatalinkMode, string> = { acars: "ACARS", vdl2: "VDL2", hfdl: "HFDL" };

export type ModeTone = "good" | "warn" | "off";

/**
 * Picks for `XNG_DATALINK_NETWORKS` with one network turned on or off, in list
 * order, or null when a network to turn on is no longer in the list.
 */
export function nextNetworks(networks: Pick<DatalinkNetwork, "id" | "chosen">[], id: string, on: boolean): string | null {
  if (on && !networks.some((n) => n.id === id)) return null;
  return networks
    .filter((n) => (n.id === id ? on : n.chosen))
    .map((n) => n.id)
    .join(",");
}

/** Why the switch can't be used yet, with where to fix it, or null. */
export function blocker(o: DatalinkNetworksOverview): { text: string; href: string; link: string } | null {
  if (!o.xng.installed)
    return { text: "Install XNG to send ACARS, VDL2 and HFDL to other networks.", href: "/store/xng", link: "Set up XNG" };
  if (!o.xng.supported)
    return { text: "Update XNG to 0.37 or newer to send to other networks.", href: "/apps", link: "My apps" };
  if (!o.xng.station_id)
    return { text: "Set a station ID first. Networks tell your feed apart by it.", href: "/airframes", link: "Station settings" };
  return null;
}

function names(list: string[]): string {
  return list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}` : (list[0] ?? "");
}

function messages(n: number): string {
  return `${n.toLocaleString("en-US")} message${n === 1 ? "" : "s"} in the last hour`;
}

/** One line per mode: whether it is sent, and what XNG decoded on it. */
export function modeLine(m: DatalinkModeStatus, chosen: boolean, supported: boolean): { text: string; tone: ModeTone } {
  if (!m.decoding) return { text: `No radio on ${MODE_LABEL[m.mode]}`, tone: "off" };
  if (!chosen) return { text: messages(m.messages_last_hour), tone: "off" };
  if (m.sending) return { text: `Sending, ${messages(m.messages_last_hour)}`, tone: "good" };
  return {
    text: supported ? "Not sent yet. XNG picks this up when it restarts." : "Not sent: update XNG.",
    tone: "warn",
  };
}

/** One line per mode another decoder sends. */
export function supplyLine(
  m: DatalinkSupply["modes"][number],
  chosen: boolean,
  running: boolean,
): { text: string; tone: ModeTone } {
  if (!chosen) return { text: "Not sent", tone: "off" };
  if (!running) return { text: "Not sent: the decoder isn't running", tone: "warn" };
  if (m.error) return { text: m.error, tone: "warn" };
  if (!m.sent_last_hour) return { text: "On, nothing sent in the last hour", tone: "off" };
  return { text: `Sending, ${messages(m.sent_last_hour)}`, tone: "good" };
}

/** The decoders (not xng) of one network after turning one on or off. */
export function nextDecoders(n: DatalinkNetwork, app: string, on: boolean): string[] {
  const rest = (n.decoders ?? []).filter((d) => d.chosen && d.app_id !== app).map((d) => d.app_id);
  return on ? [...rest, app] : rest;
}

export interface Sender {
  app_id: string;
  name: string;
  chosen: boolean;
  /** Why it can't be turned on yet. */
  blocked: { text: string; href: string; link: string } | null;
  lines: { mode: DatalinkMode; text: string; tone: ModeTone }[];
}

/** The installed decoders that can supply a network, by name. */
export function senders(n: DatalinkNetwork, o: DatalinkNetworksOverview): Sender[] {
  const list: Sender[] = (n.decoders ?? []).flatMap((s) => {
    const d = o.decoders?.find((x) => x.app_id === s.app_id);
    if (!d?.installed) return [];
    return [
      {
        app_id: s.app_id,
        name: d.name,
        chosen: s.chosen,
        blocked: d.ready ? null : { text: d.note ?? `${d.name} isn't ready.`, href: "/apps", link: "My apps" },
        lines: s.modes.map((m) => ({ mode: m.mode, ...supplyLine(m, s.chosen, d.running) })),
      },
    ];
  });
  if (o.xng.installed || n.chosen)
    list.push({
      app_id: "xng",
      name: "xng",
      chosen: n.chosen,
      blocked: blocker(o),
      lines: n.modes.map((m) => ({ mode: m.mode, ...modeLine(m, n.chosen, o.xng.supported) })),
    });
  return list.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

/** The decoders that could supply networks once installed, by name. */
export function installable(o: DatalinkNetworksOverview): Pick<DatalinkDecoder, "app_id" | "name">[] {
  const list = (o.decoders ?? []).filter((d) => !d.installed).map(({ app_id, name }) => ({ app_id, name }));
  if (!o.xng.installed) list.push({ app_id: "xng", name: "xng" });
  return list.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

/** Sending, not sending, or partly: for the card's chip, over every decoder. */
export function networkState(n: DatalinkNetwork): { text: string; tone: ModeTone } {
  const others = (n.decoders ?? []).filter((d) => d.chosen).flatMap((d) => d.modes);
  if (others.length) {
    const failing = others.some((m) => m.error);
    const xng = n.chosen ? xngState(n) : null;
    const sending = others.some((m) => !m.error && m.sent_last_hour) || (n.chosen && n.modes.some((m) => m.decoding && m.sending));
    if (failing || xng?.tone === "warn") return { text: sending ? "Partly sending" : "Not sending yet", tone: "warn" };
    return sending ? { text: "Sending", tone: "good" } : { text: "On, waiting for messages", tone: "off" };
  }
  return xngState(n);
}

function xngState(n: DatalinkNetwork): { text: string; tone: ModeTone } {
  if (!n.chosen) return { text: "Off", tone: "off" };
  const running = n.modes.filter((m) => m.decoding);
  const sending = running.filter((m) => m.sending);
  if (!running.length) return { text: "On, no radio for it", tone: "warn" };
  if (sending.length === running.length) return { text: "Sending", tone: "good" };
  return { text: sending.length ? "Partly sending" : "Not sending yet", tone: "warn" };
}

/** What the confirmation says before another decoder is turned on or off. */
export function confirmDecoderText(n: DatalinkNetwork, d: Pick<DatalinkDecoder, "name" | "modes">, on: boolean): string {
  if (!on) return `Airwaves OS stops sending ${d.name}'s messages to ${n.name}. ${d.name} keeps decoding.`;
  const modes = d.modes.filter((m) => n.feeds[m]).map((m) => MODE_LABEL[m]);
  return [
    `Airwaves OS sends every ${names(modes)} message ${d.name} decodes to ${n.name}. ${d.name} doesn't restart.`,
    n.data_use,
    n.identified_by,
  ].join(" ");
}

/** A station ID as it is stored, or null when it can't be one. */
export function stationId(raw: string): string | null {
  const id = raw.trim().toUpperCase();
  return /^[A-Z0-9_-]{1,40}$/.test(id) ? id : null;
}

/** What the confirmation says before XNG is changed. */
export function confirmText(n: DatalinkNetwork, o: DatalinkNetworksOverview, on: boolean): string {
  if (!on) return `XNG restarts and stops sending to ${n.name}. Airframes and the other networks keep their settings.`;
  const running = n.modes.filter((m) => m.decoding).map((m) => m.mode);
  const modes = (running.length ? running : n.modes.map((m) => m.mode)).map((m) => MODE_LABEL[m]);
  const id = o.xng.station_id ?? "your station ID";
  const others = o.networks.filter((x) => x.chosen && x.id !== n.id).map((x) => x.name);
  const keep = [...(o.xng.feeds_airframes ? ["Airframes"] : []), ...others];
  const rest = keep.length
    ? `${o.xng.feeds_airframes ? "" : "Feed Airframes is off. "}${names(keep)} ${keep.length > 1 ? "keep" : "keeps"} getting them too.`
    : `Feed Airframes is off, so only ${n.name} gets them.`;
  return [
    `XNG restarts, then sends every ${names(modes)} message this station decodes to ${n.name}, as ${id}-${modes[0]} and so on.`,
    n.data_use,
    n.identified_by,
    rest,
  ].join(" ");
}
