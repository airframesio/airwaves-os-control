import type { AppSources, SourceCandidate, StationLocation } from "@/lib/api";

export const PLANE_WATCH_ID = "plane-watch";
export const ATC_URL = "https://atc.plane.watch";

/** The ADS-B source picked for a feeder: an app on this device, or a host. */
export type SourceChoice =
  | { kind: "app"; appId: string }
  | { kind: "custom"; host: string; port: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Why a Plane.Watch API key won't be accepted, or null when it will. */
export function apiKeyProblem(raw: string): string | null {
  const key = raw.trim();
  if (!key) return "Paste your Plane.Watch API key.";
  if (!UUID_RE.test(key) || /^[0-]+$/.test(key))
    return "That doesn't look like a Plane.Watch API key. It looks like 0a1b2c3d-1234-5678-9abc-0123456789ab.";
  return null;
}

const HOST_RE = /^[A-Za-z0-9._:[\]-]{1,253}$/;

export function candidateFor(req: AppSources | undefined, choice: SourceChoice | null): SourceCandidate | undefined {
  if (!req || choice?.kind !== "app") return undefined;
  return req.candidates.find((c) => c.app_id === choice.appId);
}

/** Why the chosen source can't be used, or null when it can. */
export function sourceProblem(req: AppSources | undefined, choice: SourceChoice | null): string | null {
  if (!req) return "Checking the ADS-B sources on this device…";
  if (!choice) return `Pick an ${req.label}.`;
  if (choice.kind === "app") {
    const c = candidateFor(req, choice);
    if (!c) return `Pick an ${req.label}.`;
    if (!c.ready) return c.note ?? `${c.name} can't be used yet.`;
    return null;
  }
  if (!HOST_RE.test(choice.host.trim())) return "Type the receiver's address, such as 192.168.1.20 or pi.local.";
  if (!req.port_key) return null;
  const port = Number(choice.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    return `Type the receiver's ${sourcePortLabel(req)} (usually ${defaultSourcePort(req)}).`;
  return null;
}

/** 978 MHz in dump978's formats: raw messages, or the same decoded to JSON. */
export function isUat(req: Pick<AppSources, "kind">): boolean {
  return req.kind === "uat" || req.kind === "uat_json";
}

/**
 * The source an optional input starts with: what the app's settings name, or
 * none. Never a suggestion, so nothing extra is shared unless it is picked.
 */
export function optionalChoice(req: AppSources, env: Record<string, string>): SourceChoice | null {
  const host = env[req.host_key]?.trim();
  if (!host) return null;
  const name = host.toLowerCase().replace(/\.+$/, "");
  const port = (req.port_key && env[req.port_key]?.trim()) || defaultSourcePort(req);
  // An app on a port of the user's own stays as typed.
  const app = req.candidates.find((c) => c.host === name && (!req.port_key || String(c.port) === port));
  if (app) return { kind: "app", appId: app.app_id };
  return { kind: "custom", host, port };
}

/** Env values for an optional input. A blank host turns a saved source off. */
export function optionalSourceEnv(req: AppSources, choice: SourceChoice | null): Record<string, string> {
  return choice ? sourceEnv(req, choice) : { [req.host_key]: "" };
}

/** Why an optional input can't be saved, or null (also when it is off). */
export function optionalSourceProblem(req: AppSources, choice: SourceChoice | null): string | null {
  return choice ? sourceProblem(req, choice) : null;
}

/** "Beast port", "SBS port" or "NMEA port". */
export function sourcePortLabel(req: Pick<AppSources, "kind">): string {
  if (isUat(req)) return "UAT port";
  return req.kind === "sbs" ? "SBS port" : req.kind === "nmea" ? "NMEA port" : "Beast port";
}

export function defaultSourcePort(req: Pick<AppSources, "kind">): string {
  if (isUat(req)) return req.kind === "uat_json" ? "30979" : "30978";
  return req.kind === "sbs" ? "30003" : req.kind === "nmea" ? "10110" : "30005";
}

/** What the installed app uses now, as a choice; else the first ready app. */
export function initialChoice(req: AppSources | undefined): SourceChoice | null {
  if (!req) return null;
  const cur = req.current;
  if (cur?.app_id) return { kind: "app", appId: cur.app_id };
  // A saved host no catalog app matches is the user's own receiver, whatever its name.
  if (cur?.host)
    return { kind: "custom", host: cur.host, port: cur.port || defaultSourcePort(req) };
  const ready = req.candidates.find((c) => c.ready);
  return ready ? { kind: "app", appId: ready.app_id } : null;
}

/** Env values for the chosen source. */
export function sourceEnv(req: AppSources, choice: SourceChoice): Record<string, string> {
  const env: Record<string, string> = {};
  if (choice.kind === "app") {
    const c = candidateFor(req, choice);
    env[req.host_key] = c?.host ?? `airwaves-${choice.appId}`;
    if (req.port_key && c) env[req.port_key] = String(c.port);
  } else {
    env[req.host_key] = choice.host.trim();
    if (req.port_key) env[req.port_key] = choice.port.trim() || defaultSourcePort(req);
  }
  return env;
}

export function describeChoice(req: AppSources | undefined, choice: SourceChoice | null): string {
  if (!choice) return "Not chosen";
  if (choice.kind === "custom")
    return `${choice.host.trim()}:${choice.port.trim() || (req ? defaultSourcePort(req) : "30005")}`;
  const c = candidateFor(req, choice);
  return c ? `${c.name} (${c.host}:${c.port})` : choice.appId;
}

/** The recorded env of an installed app (config.apps). */
export function recordedEnv(apps: unknown, id: string): Record<string, string> {
  type Entry = { id?: unknown; env?: Record<string, string> };
  if (apps === null || typeof apps !== "object") return {};
  const entry: Entry | undefined = Array.isArray(apps)
    ? apps.find((a): a is Entry => typeof a === "object" && a !== null && (a as Entry).id === id)
    : ((apps as Record<string, unknown>)[id] as Entry | undefined);
  const env = entry && typeof entry === "object" ? entry.env : undefined;
  return env && typeof env === "object" ? env : {};
}

export function isTrue(v: string | undefined, fallback: boolean): boolean {
  if (v == null || v.trim() === "") return fallback;
  return ["true", "1", "yes", "on"].includes(v.trim().toLowerCase());
}

/** "3 min ago" style age of an RFC 3339 time; null for missing/zero times. */
export function ago(iso: string | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t) || t < Date.UTC(2000, 0, 1)) return null;
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export function isXngSource(choice: SourceChoice | null) {
  return choice?.kind === "app" ? choice.appId === "xng" :
    choice?.host.trim().toLowerCase().replace(/\.+$/, "") === "airwaves-xng";
}

/** Only Plane.Watch takes a user-supplied key. Leave feeder ID generation to the manager. */
export function receiverEnv(appId: string, req: AppSources, choice: SourceChoice, key: string, mlat: boolean) {
  if (req.host_key !== "BEASTHOST" || req.port_key !== "BEASTPORT" || sourceProblem(req, choice)) return null;
  if (appId !== PLANE_WATCH_ID && appId !== "airplanes-live") return null;
  if (appId === PLANE_WATCH_ID && apiKeyProblem(key)) return null;
  const source = sourceEnv(req, choice);
  if (mlat && (isXngSource(choice) || source.BEASTHOST.toLowerCase().replace(/\.+$/, "") === "airwaves-xng")) return null;
  return {
    ...source,
    ...(appId === PLANE_WATCH_ID ? { API_KEY: key.trim() } : {}),
    ENABLE_MLAT: String(mlat),
  };
}

type ReceiverCheck = { installed: boolean; state?: string; receiver_revision?: string };
export type ReceiverReview = { revision: string; location: StationLocation } | { error: string };

export function validReceiverLocation(loc: StationLocation | undefined): loc is StationLocation {
  if (!loc || typeof loc.set !== "boolean" ||
      (loc.sharing?.feeders !== "approximate" && loc.sharing?.feeders !== "precise") ||
      !Array.isArray(loc.mlat?.problems) || !loc.mlat.problems.every(p => typeof p === "string")) return false;
  if (!loc.set) return loc.latitude == null && loc.longitude == null;
  return typeof loc.latitude === "number" && Math.abs(loc.latitude) <= 90 &&
    typeof loc.longitude === "number" && Math.abs(loc.longitude) <= 180 &&
    (loc.latitude !== 0 || loc.longitude !== 0) && Number.isFinite(loc.altitude_m);
}

// A revision covers station settings. Read the disclosure between identical
// revisions so a cached location can never authorize a different sharing level.
export async function reviewReceiver(
  status: () => Promise<ReceiverCheck>,
  readLocation: () => Promise<StationLocation>,
): Promise<ReceiverReview> {
  try {
    const before = await status();
    if (before.installed !== false || before.state != null) {
      return { error: "Receiver already present. Check My apps before continuing." };
    }
    const revision = before.receiver_revision;
    if (typeof revision !== "string" || !revision.trim()) {
      return { error: "Update the manager to set up this receiver here, or open the catalog." };
    }
    const location = await readLocation();
    if (!validReceiverLocation(location)) {
      return { error: "Could not verify location sharing. Go back and try again." };
    }
    const after = await status();
    if (after.installed !== false || after.state != null || after.receiver_revision !== revision) {
      return { error: "Receiver or station settings changed. Go back and review them again." };
    }
    return { revision, location };
  } catch {
    return { error: "Could not check the receiver and location. Go back and try again." };
  }
}
