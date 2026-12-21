import { needsKey, type Choice, type FeedRoute } from "./feedRoutes.ts";

const clients = { "airplanes-live": "Airplanes.live", "plane-watch": "Plane.Watch" };
export type PlanNetwork = keyof typeof clients;
export const planSizeLimit = 1024;

// Only accept the dedicated offline export. A full station checklist may
// contain configuration, URLs and prices. Never use any of it here.
export function readFeedPlan(text: string): PlanNetwork[] {
  if (text.length > planSizeLimit) throw Error("Plan too large");
  const data = JSON.parse(text);
  const ids = data?.networks;
  if (data?.format !== "adsb.world/airwaves/v1" || Object.keys(data).length !== 2 ||
      !Array.isArray(ids) || !ids.length || ids.length > Object.keys(clients).length ||
      !ids.every(id => typeof id === "string" && Object.hasOwn(clients, id)) ||
      new Set(ids).size !== ids.length ||
      // The only allowed strings are ASCII identifiers without spaces.
      // Reject duplicate object keys that JSON.parse would silently overwrite.
      JSON.stringify(data) !== text.replace(/[\t\n\r ]/g, "")) {
    throw Error("Unknown feed plan");
  }
  return ids;
}

export interface FeedReview {
  id: PlanNetwork;
  name: string;
  detail: string;
  setup?: boolean;
  resume?: Choice;
}

// Match only current manager routes. Do not infer which radio to use,
// install a second client, pause other feeds or choose MLAT settings.
export function reviewFeedPlan(ids: PlanNetwork[], installed: ReadonlySet<string>,
  routes: FeedRoute[], choices: Choice[]): FeedReview[] {
  return ids.map(id => {
    const network = { id, name: clients[id] };
    const matches = routes.filter(r => r.destination === id && !r.saved_only);
    if (!matches.length && !installed.has(id)) {
      return { ...network, setup: true, detail: id === "plane-watch"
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
        choice.route.data_class !== "adsb" || choice.route.saved_only || choice.route.issues.length) {
      return { ...network, detail: "Check for duplicate feeds or unavailable sources in My apps." };
    }
    if (needsKey(choice)) return { ...network, detail: "Enter this receiver’s key in Plane.Watch first." };
    if (choice.enabled) return { ...network, detail: "Already enabled. Verify receipt with the network." };
    return { ...network, detail: "Paused. " + choice.impact, resume: choice };
  });
}
