export interface FeedRoute {
  id: string;
  node: string;
  sources: string[];
  source_app: string | null;
  data_class: string;
  destination: string;
  adapter: string;
  enabled: boolean;
  saved_only: boolean;
  issues: string[];
  account_ref: string | null;
  secret_ref: string | null;
  consent_revision: number | null;
}

export interface RouteDetail {
  route: FeedRoute;
  container_state: string | null;
  owner_app: string | null;
}

export type RouteAction = "pause" | "resume";
export interface RoutePreview {
  current: RouteDetail;
  action: RouteAction;
  effect: string;
  revision: string | null;
}

export interface Choice {
  route: FeedRoute;
  network: string;
  enabled: boolean;
  impact: string;
  effect: string;
  owner: string;
}

const xngModes = new Set([
  "acars", "vdl2", "hfdl", "aero", "ais", "sonde", "iridium", "std-c",
  "rid-wifi", "dji-droneid", "drone-link", "fpv", "analog-video",
]);

export function needsKey(choice: Choice) {
  return choice.owner === "plane-watch" && !choice.route.secret_ref;
}

export function choiceFor(route: FeedRoute, state?: string | null): Choice | undefined {
  const network = new Map([
    ["airframes", "Airframes"], ["plane-watch", "Plane.Watch"], ["airplanes-live", "Airplanes.live"],
  ]).get(route.destination);
  if (!network || route.saved_only || !route.sources.length) return;
  const owner = route.source_app;
  const enabled = route.enabled;
  if (route.adapter === "dedicated" && network !== "Airframes" && route.data_class === "adsb") {
    if (state !== "running" && state !== "created" && state !== "exited") return;
    return {
      route, network, owner: route.destination, enabled: state === "running",
      impact: "Starts or stops the entire client, including configured MLAT and its receiver location.",
      effect: state === "running" ? "pause_client_including_mlat" : "resume_client_including_configured_mlat",
    };
  }
  if (route.adapter !== "native") return;
  if (owner === "xng" && network === "Airframes" && xngModes.has(route.data_class)) {
    return { route, network, owner, enabled, effect: "restart_xng_keep_other_sessions",
      impact: "Restarts XNG. Other sessions and audio sharing settings stay unchanged." };
  }
  if (owner === "acarsdec" && route.data_class === "acars") {
    return { route, network, owner, enabled, effect: "restart_acarsdec_keep_other_outputs",
      impact: "Restarts acarsdec. Other outputs keep their settings." };
  }
  if (owner === "ultrafeeder" && route.data_class === "adsb") {
    return { route, network, owner, enabled, effect: "restart_ultrafeeder_keep_mlat_settings",
      impact: "Restarts Ultrafeeder. Only Beast output changes. MLAT can continue separately." };
  }
}

// Keep receiver labels short unless two source hashes share a prefix.
export function sourceLabels(choices: Choice[]) {
  const ids = Array.from(new Set(choices.flatMap(c => c.route.sources)));
  return new Map(ids.map(id => {
    let length = 6;
    while (length < id.length && ids.some(other => other !== id && other.startsWith(id.slice(0, length)))) {
      length++;
    }
    return [id, id.slice(0, length)] as const;
  }));
}

interface RouteClient {
  preview(id: string, action: RouteAction, signal: AbortSignal): Promise<RoutePreview>;
  apply(id: string, action: RouteAction, revision: string, signal: AbortSignal): Promise<unknown>;
}

export function sameRoute(a: FeedRoute, b: FeedRoute) {
  const identity = (r: FeedRoute) => [r.id, r.node, r.sources, r.source_app, r.destination,
    r.data_class, r.adapter, r.saved_only, r.account_ref, r.secret_ref, r.consent_revision];
  return JSON.stringify(identity(a)) === JSON.stringify(identity(b));
}

// Each write can invalidate every other revision, even across apps.
export async function applyChoices(
  choices: Choice[], client: RouteClient, signal: AbortSignal,
  report: (choice: Choice, message: string) => void,
) {
  for (const choice of choices) {
    if (signal.aborted) return;
    const { route, enabled } = choice;
    if (!enabled && needsKey(choice)) {
      report(choice, "Enter a Plane.Watch key before resuming.");
      continue;
    }
    const action = enabled ? "pause" : "resume";
    try {
      const plan = await client.preview(route.id, action, signal);
      if (signal.aborted) return;
      const { current, effect, revision } = plan;
      if (action !== plan.action || !sameRoute(route, current.route) || current.owner_app !== choice.owner) {
        report(choice, "Route changed. Review it again.");
      } else if (effect === "unchanged") {
        report(choice, "Already in the requested state.");
      } else if (!revision || effect !== choice.effect || (!enabled && current.route.issues.length)) {
        report(choice, "Unavailable. Check app settings and manager version.");
      } else {
        await client.apply(route.id, action, revision, signal);
        if (!signal.aborted) report(choice, enabled ? "Pause applied." : "Resume applied.");
      }
    } catch {
      if (!signal.aborted) report(choice, "Change unconfirmed. Check the app before retrying.");
    }
  }
}

// Probe the read-only pause preview to identify managers with dedicated
// client lifecycle support. A settings update on older versions may start
// a paused receiver. Never apply the pause preview to change MLAT.
export function mlatUpdate(choice: Choice, plan: RoutePreview, apps: unknown, enabled: boolean) {
  const { current, effect } = plan;
  const { route, owner } = choice;
  if (route.adapter !== "dedicated" || plan.action !== "pause" ||
      current.owner_app !== owner || !sameRoute(route, current.route) ||
      choiceFor(current.route, current.container_state)?.enabled !== choice.enabled ||
      effect !== (choice.enabled ? "pause_client_including_mlat" : "unchanged")) return;
  const records = Array.isArray(apps) ? apps.filter(a => a?.id === owner) : [];
  if (records.length !== 1) return;
  const { env, image, pinned } = records[0];
  if (!env?.BEASTHOST || (enabled && (needsKey(choice) ||
      String(env.BEASTHOST).trim().toLowerCase().replace(/\.+$/, "") === "airwaves-xng"))) return;
  const imageTag = pinned && typeof image === "string" && !image.includes("@")
    ? image.match(/:([^/:]+)$/)?.[1] : undefined;
  if (pinned && !imageTag) return;
  return { appId: owner, env: { ENABLE_MLAT: String(enabled) }, imageTag };
}
