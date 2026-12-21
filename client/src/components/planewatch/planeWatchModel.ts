import type { AppSources, SourceCandidate } from "@/lib/api";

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
  const port = Number(choice.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return "Type the receiver's Beast port (usually 30005).";
  return null;
}

/** What the installed app uses now, as a choice; else the best ready app. */
export function initialChoice(req: AppSources | undefined): SourceChoice | null {
  if (!req) return null;
  const cur = req.current;
  if (cur?.app_id) return { kind: "app", appId: cur.app_id };
  // A saved host no catalog app matches is the user's own receiver, whatever its name.
  if (cur?.host)
    return { kind: "custom", host: cur.host, port: cur.port || "30005" };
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
    if (req.port_key) env[req.port_key] = choice.port.trim() || "30005";
  }
  return env;
}

export function describeChoice(req: AppSources | undefined, choice: SourceChoice | null): string {
  if (!choice) return "Not chosen";
  if (choice.kind === "custom") return `${choice.host.trim()}:${choice.port.trim() || "30005"}`;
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

/** Only Plane.Watch takes a user-supplied key. Leave feeder ID generation to the manager. */
export function receiverEnv(appId: string, req: AppSources, choice: SourceChoice, key: string, mlat: boolean) {
  if (req.host_key !== "BEASTHOST" || req.port_key !== "BEASTPORT" || sourceProblem(req, choice)) return null;
  if (appId !== PLANE_WATCH_ID && appId !== "airplanes-live") return null;
  if (appId === PLANE_WATCH_ID && apiKeyProblem(key)) return null;
  const source = sourceEnv(req, choice);
  if (mlat && source.BEASTHOST.toLowerCase().replace(/\.+$/, "") === "airwaves-xng") return null;
  return {
    ...source,
    ...(appId === PLANE_WATCH_ID ? { API_KEY: key.trim() } : {}),
    ENABLE_MLAT: String(mlat),
  };
}
