import type { DatalinkMode, DatalinkModeStatus, DatalinkNetwork, DatalinkNetworksOverview } from "./api.ts";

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

/** Sending, not sending, or partly: for the card's chip. */
export function networkState(n: DatalinkNetwork): { text: string; tone: ModeTone } {
  if (!n.chosen) return { text: "Off", tone: "off" };
  const running = n.modes.filter((m) => m.decoding);
  const sending = running.filter((m) => m.sending);
  if (!running.length) return { text: "On, no radio for it", tone: "warn" };
  if (sending.length === running.length) return { text: "Sending", tone: "good" };
  return { text: sending.length ? "Partly sending" : "Not sending yet", tone: "warn" };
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
