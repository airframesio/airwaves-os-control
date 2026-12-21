import { test } from "node:test";
import assert from "node:assert/strict";
import { applyChoices, choiceFor, sourceLabels } from "../client/src/lib/feedRoutes.ts";

const route = {
  id: "session", node: "device", sources: ["radio"], source_app: "xng",
  data_class: "ais", destination: "airframes", account_ref: "station",
  adapter: "native", enabled: true, saved_only: false, issues: [],
};
const dedicated = { ...route, adapter: "dedicated", destination: "plane-watch",
  secret_ref: "key-reference", id: "client", source_app: "readsb", data_class: "adsb" };

test("dedicated clients follow runtime state and disclose MLAT", () => {
  assert.equal(choiceFor(dedicated, "exited").enabled, false);
  assert.match(choiceFor(dedicated, "running").impact, /MLAT/);
  assert.equal(choiceFor(dedicated, "missing"), undefined);
  assert.equal(choiceFor({ ...route, saved_only: true }), undefined);
  assert.equal(choiceFor({ ...route, destination: "endpoint:hash" }), undefined);
  assert.equal(choiceFor({ ...route, destination: "ultrafeeder" }), undefined);
});

const choices = [choiceFor(route), choiceFor(dedicated, "exited"),
  choiceFor({ ...route, id: "output", source_app: "acarsdec", data_class: "acars" })];

function clientFor(events) {
  return {
    async preview(id, action) {
      const choice = choices.find(c => c.route.id === id);
      events.push("preview " + id);
      return { current: { route: { ...choice.route }, owner_app: choice.owner },
        effect: choice.effect, revision: String(events.length), action };
    },
    async apply(id, action, revision) {
      events.push([id, action, revision].join(" "));
      if (id === "client") throw Error("conflict");
    },
  };
}

test("each revision is obtained just in time and one failure stays local", async () => {
  const events = [], results = [];
  await applyChoices(choices, clientFor(events), new AbortController().signal, (_, result) => results.push(result));
  assert.deepEqual(events, ["preview session", "session pause 1", "preview client", "client resume 3",
    "preview output", "output pause 5"]);
  assert.match(results[1], /unconfirmed/);
  assert.match(results[2], /applied/);
});

test("changed targets, undisclosed effects, missing revisions, conflicts and unmount prevent writes", async () => {
  for (const change of [
    p => p.current.route.account_ref = "other",
    p => p.current.route.sources = ["other"],
    p => p.current.route.destination = "airplanes-live",
    p => p.current.route.issues = ["duplicate"],
    p => p.effect = "requires_app_settings",
    p => p.revision = null,
    p => p.action = "pause",
    (_, controller) => controller.abort(),
  ]) {
    const events = [], controller = new AbortController();
    const client = clientFor(events);
    const preview = client.preview;
    client.preview = async (...args) => {
      const plan = await preview(...args);
      change(plan, controller);
      return plan;
    };
    await applyChoices([choices[1]], client, controller.signal, () => {});
    assert.deepEqual(events, ["preview client"]);
  }
});

test("source labels expand to separate receivers with matching prefixes", () => {
  const labels = sourceLabels([choiceFor({ ...route, sources: ["abcdef12a", "abcdef12b", "123456789"] })]);
  assert.deepEqual([...labels.values()], ["abcdef12a", "abcdef12b", "123456"]);
});

test("dedicated preview owner is the destination even when readsb supplies both feeds", async () => {
  for (const destination of ["plane-watch", "airplanes-live"]) {
    const target = { ...dedicated, destination };
    let applied = false;
    await applyChoices([choiceFor(target, "running")], {
      preview: async () => ({
        action: "pause", revision: "checked", effect: "pause_client_including_mlat",
        current: { route: target, owner_app: destination, container_state: "running" },
      }),
      apply: async () => { applied = true; },
    }, new AbortController().signal, () => {});
    assert.equal(applied, true);
  }
});
