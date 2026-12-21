import { test } from "node:test";
import assert from "node:assert/strict";
import { choiceFor, mlatUpdate } from "../client/src/lib/feedRoutes.ts";
import { isXngSource, receiverEnv, reviewReceiver } from "../client/src/components/planewatch/planeWatchModel.ts";

const req = {
  host_key: "BEASTHOST", port_key: "BEASTPORT", candidates: [
    { app_id: "readsb", host: "airwaves-readsb", port: 30005, ready: true },
  ],
};
const source = { kind: "app", appId: "readsb" };
const key = "01234567-1234-5678-9abc-0123456789ab";

test("Airplanes.live gets no key or UUID and Plane.Watch requires a valid key", () => {
  const env = { BEASTHOST: "airwaves-readsb", BEASTPORT: "30005", ENABLE_MLAT: "false" };
  assert.deepEqual(receiverEnv("airplanes-live", req, source, key, false), env);
  assert.equal(receiverEnv("plane-watch", req, source, "", false), null);
  assert.deepEqual(receiverEnv("plane-watch", req, source, key, true), {
    ...env, API_KEY: key, ENABLE_MLAT: "true",
  });
  assert.equal(receiverEnv("airplanes-live", req, {kind:"custom", host:"Airwaves-XNG.", port:"30005"}, "", true), null);
  assert.equal(isXngSource({ kind: "custom", host: " Airwaves-XNG. " }), true);
  assert.equal(isXngSource({ kind: "app", appId: "xng" }), true);
  assert.equal(receiverEnv("airplanes-live", {...req, candidates:[]}, source, "", false), null);
});

const absent = { installed: false, receiver_revision: "r1" };
const precise = {
  set: true, sharing: { feeders: "precise" }, latitude: 40, longitude: -110,
  altitude_m: 1200, mlat: { problems: [] },
};

test("each visit to Review reads the current sharing level between matching revisions", async () => {
  const reads = [];
  for (const loc of [precise, { ...precise, sharing: { feeders: "approximate" } },
    { set: false, sharing: { feeders: "approximate" }, mlat: { problems: ["Location missing"] } }]) {
    const result = await reviewReceiver(
      async () => { reads.push("status"); return absent; },
      async () => { reads.push("location"); return loc; },
    );
    assert.deepEqual(reads.splice(0), ["status", "location", "status"]);
    assert.deepEqual(result, { revision: "r1", location: loc });
  }
});

test("no installation revision survives a station or receiver change during Review", async () => {
  for (const change of [{ receiver_revision: "r2" }, { installed: true }, { state: "created" }]) {
    const responses = [absent, { ...absent, ...change }];
    const result = await reviewReceiver(async () => responses.shift(), async () => precise);
    assert.match(result.error, /changed/);
    assert.equal(result.revision, undefined);
  }
});

test("unknown location sharing or an older manager cannot authorize guarded installation", async () => {
  for (const loc of [undefined, {}, { ...precise, sharing: { feeders: "unknown" } },
    { ...precise, latitude: "bad" }, { ...precise, longitude: 200 }, { ...precise, mlat: null }]) {
    const result = await reviewReceiver(async () => absent, async () => loc);
    assert.match(result.error, /location/);
    assert.equal(result.revision, undefined);
  }
  const failure = await reviewReceiver(async () => absent, async () => { throw Error("offline"); });
  assert.match(failure.error, /location/);
  assert.equal(failure.revision, undefined);
  const legacy = await reviewReceiver(async () => ({ installed: false }), async () => precise);
  assert.match(legacy.error, /catalog/);
  assert.equal(legacy.revision, undefined);
});

for (const destination of ["airplanes-live", "plane-watch"]) {
  const route = {
    adapter: "dedicated", id: "one", node: "d", destination, data_class: "adsb",
    sources: ["a"], source_app: "readsb", secret_ref: "ref", issues: [],
  };
  const record = { id: destination, pinned: true, image: "ghcr.io/org/feed:1.2.3",
    env: { BEASTHOST: "airwaves-readsb", API_KEY: "redacted" } };
  test(destination + " MLAT updates only the requested flag and preserves the image pin", () => {
    for (const state of ["running", "created", "exited"]) {
      const choice = choiceFor(route, state);
      const current = {route, owner_app: destination, container_state: state};
      const plan = { current, action: "pause", effect: state === "running" ? "pause_client_including_mlat" : "unchanged" };
      for (const enabled of [true, false]) {
        assert.deepEqual(mlatUpdate(choice, plan, [record], enabled), {
          appId: destination, env: { ENABLE_MLAT: String(enabled) }, imageTag: "1.2.3",
        });
      }
      assert.equal(mlatUpdate(choice, {...plan, effect:"requires_app_settings"}, [record], true), undefined);
      assert.equal(mlatUpdate(choice, plan, [{...record, env:{BEASTHOST:"airwaves-xng"}}], true), undefined);
      assert.equal(mlatUpdate(choice, plan, [{...record, image:"missing-tag"}], true), undefined);
      assert.equal(mlatUpdate(choice, plan, [record, record], true), undefined);
      assert.equal(mlatUpdate(choice, {...plan, current:{...current, route:{...route, sources:["b"]}}}, [record], true), undefined);
    }
  });
}
