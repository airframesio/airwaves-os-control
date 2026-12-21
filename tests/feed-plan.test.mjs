import { test } from "node:test";
import assert from "node:assert/strict";
import { readFeedPlan, reviewFeedPlan, planSizeLimit } from "../client/src/lib/feedPlan.ts";
import { applyChoices, choiceFor } from "../client/src/lib/feedRoutes.ts";

const format = "adsb.world/airwaves/v1";
const ids = ["airplanes-live", "plane-watch"];
const file = (networks, extra) => JSON.stringify({ format, networks, ...extra }, null, 2);

test("only the bounded, ID-only ADSB.world export is accepted", () => {
  assert.deepEqual(readFeedPlan(file(ids)), ids);
  for (const id of ids) assert.deepEqual(readFeedPlan(file([id])), [id]);
  for (const text of [
    "", "null", "[]", file([]), file("plane-watch"), file([ids[0], ids[0]]),
    file(["airframes"]), file(["__proto__"]), file([["plane-watch"]]), file(["PLANE-WATCH"]),
    file(ids, { format: "adsb.world/station/v1" }), file(ids, { format: "adsb.world/airwaves/v2" }),
    file(ids, { key: "private" }), file(ids, { enabled: true }), file(ids, { url: "https://example.org" }),
    file(ids, { sources: ["radio"] }), file(ids, { mlat: false }), file(ids) + " ".repeat(planSizeLimit),
    file(ids).replace("{", '{"networks":["other"],'),
  ]) assert.throws(() => readFeedPlan(text));
});

const apps = new Set(ids);
const [live, watch] = ids.map(destination => ({
  id: "route-" + destination, node: "device", sources: ["radio"], source_app: "readsb",
  data_class: "adsb", destination, adapter: "dedicated", enabled: false, saved_only: false,
  account_ref: null, secret_ref: destination === "plane-watch" ? "key-ref" : null,
  consent_revision: null, issues: [],
}));

test("an uninstalled receiver points to setup and a running receiver is left alone", () => {
  const result = reviewFeedPlan(ids, new Set([live.destination]), [live], [choiceFor(live, "running")]);
  assert.match(result[0].detail, /Already enabled/);
  assert.equal(result[1].setup, true);
  assert.match(result[1].detail, /ATC key/);
  assert.ok(result.every(row => !row.resume));
});

test("a missing key, ambiguous target, unavailable app or duplicate never stages changes", () => {
  const duplicate = { ...watch, destination: "airframes" };
  const variants = [
    [], [{ ...watch, secret_ref: null }], [{ ...watch, issues: ["loop"] }],
    [watch, { ...watch, id: "second" }], [watch, duplicate], [{ ...watch, sources: [] }],
    [{ ...watch, saved_only: true }], [{ ...watch, data_class: "ais" }],
  ];
  for (const routes of variants) {
    const choices = routes.map(route => choiceFor(route, "exited")).filter(Boolean);
    const [row] = reviewFeedPlan(["plane-watch"], apps, routes, choices);
    assert.ok(!row.setup && !row.resume);
  }
  const [row] = reviewFeedPlan(["plane-watch"], new Set(), [watch], [choiceFor(watch, "exited")]);
  assert.ok(!row.setup && !row.resume);
});

test("a configured Ultrafeeder output avoids a duplicate installation", () => {
  const route = { ...live, source_app: "ultrafeeder", adapter: "native" };
  const [row] = reviewFeedPlan(["airplanes-live"], new Set(["ultrafeeder"]), [route], [choiceFor(route)]);
  assert.equal(row.resume.owner, "ultrafeeder");
  assert.equal(row.setup, undefined);
  assert.match(row.detail, /Restarts Ultrafeeder/);
});

test("only the requested paused client goes through a fresh preview and revision on Apply", async () => {
  const selections = reviewFeedPlan(readFeedPlan(file(["plane-watch"])), apps, [live, watch],
    [choiceFor(live, "exited"), choiceFor(watch, "exited")]);
  assert.equal(selections.length, 1);
  assert.match(selections[0].detail, /MLAT/);
  assert.equal(selections[0].resume.route.id, watch.id);
  const calls = [];
  await applyChoices([selections[0].resume], {
    async preview(id, action) {
      calls.push(["preview", id, action]);
      return { current: { route: watch, owner_app: watch.destination, container_state: "exited" },
        action, revision: "current", effect: "resume_client_including_configured_mlat" };
    },
    async apply(id, action, revision) { calls.push(["apply", id, action, revision]); },
  }, new AbortController().signal, () => {});
  assert.deepEqual(calls, [["preview", watch.id, "resume"], ["apply", watch.id, "resume", "current"]]);
});
