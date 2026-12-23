import { test } from "node:test";
import assert from "node:assert/strict";
import { readFeedPlan, reviewFeedPlan, reviewCatalogPlan, planSizeLimit, catalogPlanSizeLimit, stationSummary } from "../client/src/lib/feedPlan.ts";
import { applyChoices, choiceFor } from "../client/src/lib/feedRoutes.ts";

const format = "adsb.world/airwaves/v1";
const ids = ["airplanes-live", "plane-watch"];
const file = (networks, extra) => JSON.stringify({ format, networks, ...extra }, null, 2);

test("only the bounded, ID-only ADSB.world export is accepted", () => {
  assert.deepEqual(readFeedPlan(file(ids)), { version: 1, networks: ids });
  for (const id of ids) assert.deepEqual(readFeedPlan(file([id])), { version: 1, networks: [id] });
  for (const text of [
    "", "null", "[]", file([]), file("plane-watch"), file([ids[0], ids[0]]),
    file(["airframes"]), file(["__proto__"]), file([["plane-watch"]]), file(["PLANE-WATCH"]),
    file(ids, { format: "adsb.world/station/v1" }), file(ids, { format: "adsb.world/airwaves/v3" }),
    file(["adsbexchange"]), file(["adsbexchange", ...ids]),
    file(ids, { key: "private" }), file(ids, { enabled: true }), file(ids, { url: "https://example.org" }),
    file(ids, { sources: ["radio"] }), file(ids, { mlat: false }), file(ids) + " ".repeat(planSizeLimit),
    file(ids).replace("{", '{"networks":["other"],'),
  ]) assert.throws(() => readFeedPlan(text));
});

const catalogFile = (networks, extra) => file(networks, { format: "adsb.world/airwaves/v2", ...extra });

test("v2 only accepts bounded unique catalog IDs without extra data, escaped values or duplicate keys", () => {
  const networks = Array.from({ length: 64 }, (_, i) => "test-network-" + i);
  const max = catalogFile(networks).padEnd(catalogPlanSizeLimit);
  assert.deepEqual(readFeedPlan(max), { version: 2, networks });
  for (const text of [
    max + " ", catalogFile([...networks, "extra"]), catalogFile([]), catalogFile([1]),
    catalogFile([["x"]]), catalogFile(["x", "x"]), catalogFile(["x"], { url: "https://example.com" }),
    catalogFile(["x"], { mlat: true }), catalogFile(["x"], { key: "private" }),
    catalogFile(["x"]).replace("{", '{"networks":["other"],'),
    catalogFile(["x"]).replace('"x"', '"\\u0078"'),
    ...["", "a".repeat(65), "UPPER", "a--b", "a-", "-a", "a b", "../x", "a.b", "a#b", "á", "__proto__"]
      .map(id => catalogFile([id])),
  ]) assert.throws(() => readFeedPlan(text));
});

const relay = { id: "adsbexchange", feed: "relay", enabled: false, name: "ADS-B Exchange" };
const dedicated = { id: "planefinder", feed: "app", app_id: "planefinder", enabled: true, name: "Plane Finder" };
const output = { destination: "planefinder", adapter: "dedicated", data_class: "adsb", issues: [] };

test("v2 resolves only unambiguous local catalog IDs and never stages changes, even for v1 clients", () => {
  const plan = readFeedPlan(catalogFile(["adsbexchange", "planefinder", "plane-watch", "adsb-exchange", "adsb-networks", "new-id"]));
  const client = { ...dedicated, id: "plane-watch", app_id: "plane-watch", name: "Plane.Watch" };
  const rows = reviewCatalogPlan(plan.networks, [dedicated, client, relay], [output, { ...output, destination: "plane-watch" }]);
  assert.deepEqual(rows.filter(r => r.setup).map(r => r.name), [relay.name, dedicated.name, client.name]);
  assert.match(rows[0].detail, /ADS-B Networks Feeder/);
  assert.match(rows[1].detail, /Already configured/);
  assert.ok(rows.slice(3).every(r => /Unavailable/.test(r.detail)));
  assert.ok(rows.every(r => !r.resume));
});

test("duplicate, inconsistent or manually routed destinations never offer another setup", () => {
  for (const catalog of [[], [dedicated, dedicated], [{ ...dedicated, app_id: "other" }], [{ ...dedicated, feed: "unknown" }]]) {
    assert.equal(reviewCatalogPlan([dedicated.id], catalog, [output])[0].setup, undefined);
  }
  for (const routes of [[output, output], [{ ...output, adapter: "native" }], [{ ...output, issues: ["loop"] }],
    [{ ...output, data_class: "ais" }]]) {
    assert.equal(reviewCatalogPlan([dedicated.id], [dedicated], routes)[0].setup, undefined);
  }
  const native = { ...output, destination: relay.id, adapter: "native", source_app: "ultrafeeder" };
  assert.equal(reviewCatalogPlan([relay.id], [relay], [native])[0].setup, undefined);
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
  const selections = reviewFeedPlan(readFeedPlan(file(["plane-watch"])).networks, apps, [live, watch],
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

test("station summary includes only fixed labels and no private fields or observations", () => {
  const installed = new Set([...ids, "xng", "ultrafeeder", "readsb", "dump1090", "private-serial", "airframes", "acarsdec"]);
  const privateRoute = { ...watch, id: "internal-station", node: "192.168.1.5", account_ref: "private",
    secret_ref: "private-key", sources: ["location"], checked_at: "2026-01-01T00:00:00Z" };
  const summary = stationSummary(installed, [live, privateRoute],
    [choiceFor(live, "running"), choiceFor(privateRoute, "exited")], 24808, 4000);
  assert.deepEqual(summary, {
    format: "airwaves/adsb.world/v1",
    decoders: ["readsb", "ultrafeeder", "xng", "dump1090"],
    feeds: { "airplanes-live": "enabled", "plane-watch": "paused" },
    activity: "receiving",
  });
  const serialized = JSON.stringify(summary, null, 2);
  assert.ok(Buffer.byteLength(serialized) <= 1024);
  assert.throws(() => readFeedPlan(serialized));
});

test("recent activity requires a fresh positive current-minute ADS-B count", () => {
  const summary = (count, age) => stationSummary(new Set(), [], [], count, age);
  assert.deepEqual(summary(1, 30_000), {
    format: "airwaves/adsb.world/v1", decoders: [],
    feeds: { "airplanes-live": "absent", "plane-watch": "absent" }, activity: "receiving",
  });
  for (const count of [undefined, null, 0, -1, 0.1, NaN, Infinity, "45", {}]) {
    assert.equal(summary(count, 0).activity, "unknown");
  }
  for (const age of [undefined, -1, 30001, Infinity, NaN]) {
    assert.equal(summary(1, age).activity, "unknown");
  }
});

test("unproven and ambiguous routes stay unknown even with an installed app", () => {
  const noKey = { ...watch, secret_ref: null };
  const inconsistent = { ...live, issues: ["loop"] };
  const summary = (routes, choices) => stationSummary(apps, routes, choices, 0, 0);
  const unknown = { "airplanes-live": "unknown", "plane-watch": "unknown" };
  assert.deepEqual(summary([], []).feeds, unknown);
  assert.deepEqual(summary([inconsistent, noKey],
    [choiceFor(inconsistent, "running"), choiceFor(noKey, "running")]).feeds, unknown);
  assert.deepEqual(summary([live, live, watch], [choiceFor(live, "running")]).feeds, unknown);
  const native = { ...live, source_app: "ultrafeeder", adapter: "native", enabled: true };
  assert.equal(stationSummary(new Set(["ultrafeeder"]), [native], [choiceFor(native)], undefined, 0)
    .feeds["airplanes-live"], "enabled");
});
import { telemetrySnapshot } from "../client/src/lib/feedPlan.ts";

test("monitor export keeps shared IP and feeder evidence distinct and excludes identifiers", () => {
  const at = Date.now(), summary = stationSummary(apps, [live,watch], [choiceFor(live, "running"),choiceFor(watch,"running")], 10, 0);
  const base = { installed:true, state:"running", source:{reachable:true, host:"private.invalid"},
    checked_at:new Date(at-6000).toISOString(), receiver_revision:"SECRET" };
  const ip = {...base,network:{adsb_connected:true}};
  const key = {...base,api_key_set:true,network:{adsb:{connected:false,last_seen:"private"}}};
  const snap = telemetrySnapshot(summary, 10, at-1, at, ip, key);
  assert.equal(snap.samples[0].manager,10);
  assert.equal(snap.feeds["airplanes-live"].via,"airwaves-ip");
  assert.equal(snap.feeds["plane-watch"].via,"airwaves-key");
  assert.equal(snap.feeds["plane-watch"].status,"unseen");
  assert.doesNotMatch(JSON.stringify(snap),/private|SECRET|host|address/);
  assert.deepEqual(telemetrySnapshot(summary,10,at-31000,at,ip,key).samples,[]);
  const skew = { ...ip, checked_at:new Date(at+10000).toISOString() };
  const bounded = telemetrySnapshot(summary,10,at,at,skew).feeds["airplanes-live"];
  assert.equal(bounded.status, "connected");
  assert.equal(bounded.checked, Math.floor(at/1000)-60);
  for (const delta of [{checked_at:new Date(at+35000).toISOString()},{checked_at:new Date(at-125000).toISOString()},{network_error:"fail"},{source:null},{state:"stopped"}]) {
    assert.equal(telemetrySnapshot(summary,10,at,at,{...ip,...delta}).feeds["airplanes-live"].status,undefined);
  }
});
