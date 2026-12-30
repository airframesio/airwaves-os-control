import test from "node:test";
import assert from "node:assert/strict";
import {
  IDS_KEY,
  PORTS_KEY,
  REDACTED,
  feederIdProblem,
  filterNetworks,
  formatDuration,
  formatPercent,
  formatRate,
  relayEnv,
  relaySelection,
  privateRelayField,
  savedStationPort,
  selectionProblems,
  statusTone,
  toggle,
  validStationReply,
} from "./adsbNetworks.ts";
import { defaultSourcePort, optionalChoice, optionalSourceEnv, optionalSourceProblem } from "../components/planewatch/planeWatchModel.ts";
import type { AdsbNetwork } from "./api.ts";

const net = (id: string, extra: Partial<AdsbNetwork> = {}): AdsbNetwork => ({
  id,
  name: id.toUpperCase(),
  website: `https://${id}.example`,
  summary: "",
  feed: "relay",
  operator: "community",
  account: "none",
  region: "Worldwide",
  data_use: "",
  enabled: false,
  app_installed: false,
  status: "off",
  status_text: "Not fed",
  mlat_enabled: false,
  details: [],
  identity: [],
  links: [],
  history: [],
  problems: [],
  ...extra,
});

test("first setup shares with nobody until the owner chooses a relay", () => {
  const networks = [net("adsb-lol"), net("adsb-fi"), net("arksignal")];
  const empty = relaySelection({});
  assert.deepEqual(empty.networks, []);
  assert.deepEqual(empty.mlat, []);
  assert.deepEqual(selectionProblems(empty, networks), ["Pick at least one network."]);
  assert.equal(relayEnv(empty).AIRWAVES_NETWORKS, "");
  assert.deepEqual(relaySelection({}, net("flightaware", { feed: "app" })), empty);
  const add = relaySelection({ AIRWAVES_MLAT_NETWORKS: "arksignal" }, networks[2]);
  assert.equal(relayEnv(add).AIRWAVES_NETWORKS, "arksignal");
  assert.equal(relayEnv(add).AIRWAVES_MLAT_NETWORKS, "");
});

test("adding one relay preserves saved destinations, MLAT, feeder IDs and name", () => {
  const saved = {
    AIRWAVES_NETWORKS: "adsb-fi",
    AIRWAVES_MLAT_NETWORKS: "adsb-fi,arksignal",
    AIRWAVES_FEEDER_IDS: "adsb-fi=identifier-one;arksignal=identifier-two",
    AIRWAVES_FEED_PORTS: "",
    MLAT_USER: "Roof",
  };
  assert.deepEqual(relaySelection(saved, net("adsb-fi")), relaySelection(saved));
  assert.deepEqual(relayEnv(relaySelection(saved, net("arksignal"))), {
    ...saved, AIRWAVES_NETWORKS: "adsb-fi,arksignal", AIRWAVES_MLAT_NETWORKS: "adsb-fi",
  });
});

test("rates and percentages read like people write them", () => {
  assert.equal(formatRate(undefined), "—");
  assert.equal(formatRate(820), "820 B/s");
  assert.equal(formatRate(4210), "4.2 kB/s");
  assert.equal(formatRate(42_100), "42 kB/s");
  assert.equal(formatRate(1_100_000), "1.1 MB/s");
  assert.equal(formatDuration(93_600), "26 h");
  assert.equal(formatDuration(600), "10 min");
  assert.equal(formatPercent(1), "100%");
  assert.equal(formatPercent(0.9871), "98.7%");
  assert.equal(formatPercent(null), "—");
  assert.equal(statusTone("connected"), "good");
  assert.equal(statusTone("disconnected"), "bad");
  assert.equal(statusTone("off"), "off");
});

test("relay settings round trip and keep IDs of networks turned off", () => {
  const sel = relaySelection({
    AIRWAVES_NETWORKS: "adsb-lol, adsb-fi,adsb-lol",
    AIRWAVES_MLAT_NETWORKS: "adsb-fi,skydex",
    AIRWAVES_FEEDER_IDS: "skydex=abcd-1234-efgh;adsb-lol=0123-4567",
    MLAT_USER: "hangar",
  });
  assert.deepEqual(sel.networks, ["adsb-lol", "adsb-fi"]);
  assert.deepEqual(sel.mlat, ["adsb-fi"], "MLAT only for networks that are fed");
  assert.equal(sel.ids.skydex, "abcd-1234-efgh");
  const env = relayEnv({ ...sel, networks: toggle(sel.networks, "adsb-fi", false) });
  assert.equal(env.AIRWAVES_NETWORKS, "adsb-lol");
  assert.equal(env.AIRWAVES_MLAT_NETWORKS, "");
  assert.equal(env.AIRWAVES_FEEDER_IDS, "adsb-lol=0123-4567;skydex=abcd-1234-efgh");
  assert.equal(env.MLAT_USER, "hangar");
  assert.equal(relayEnv({ ...sel, name: "  " }).MLAT_USER, "");
});

test("selection problems mirror what the manager refuses", () => {
  const networks = [net("adsb-lol"), net("skydex", { feeder_id: "from_site" }), net("flightradar24", { feed: "app" })];
  assert.deepEqual(selectionProblems({ networks: [], mlat: [], ids: {}, ports: {}, name: "" }, networks), ["Pick at least one network."]);
  const p = selectionProblems({ networks: ["skydex", "flightradar24"], mlat: [], ids: {}, ports: {}, name: "bad name!" }, networks);
  assert.equal(p.length, 3);
  assert.match(p[0], /SKYDEX: Paste the feeder ID/);
  assert.match(p[1], /has its own app/);
  assert.equal(feederIdProblem("short"), "Feeder IDs are 8 to 64 letters, digits and dashes.");
  assert.equal(feederIdProblem("0123abcd-ef"), null);
});

test("an optional site feeder ID is checked only when filled in", () => {
  const networks = [net("flightdeck", { feeder_id: "site_optional" })];
  const sel = { networks: ["flightdeck"], mlat: [], ids: {} as Record<string, string>, ports: {}, name: "" };
  assert.deepEqual(selectionProblems(sel, networks), []);
  assert.deepEqual(selectionProblems({ ...sel, ids: { flightdeck: "   " } }, networks), []);
  assert.deepEqual(selectionProblems({ ...sel, ids: { flightdeck: "fd 123" } }, networks), [
    "FLIGHTDECK: Feeder IDs are 8 to 64 letters, digits and dashes.",
  ]);
  assert.deepEqual(selectionProblems({ ...sel, ids: { flightdeck: "fd-7Q2K9X4M" } }, networks), []);
  assert.equal(relayEnv({ ...sel, ids: { flightdeck: " fd-7Q2K9X4M " } })[IDS_KEY], "flightdeck=fd-7Q2K9X4M");
});

test("registered receiver UUIDs are required and persistent, optional UUIDs can be generated", () => {
  const networks = [
    net("skytrack", { feeder_id: "from_site", feeder_id_format: "uuid" }),
    net("yonder", { feeder_id: "from_site", feeder_id_format: "uuid" }),
    net("arksignal", { feeder_id: "site_optional", feeder_id_format: "uuid" }),
  ];
  const sel = { networks: networks.map((n) => n.id), mlat: [], ids: {} as Record<string, string>, ports: {}, name: "" };
  assert.deepEqual(selectionProblems(sel, networks), [
    "SKYTRACK: Paste your registered receiver UUID.",
    "YONDER: Paste your registered receiver UUID.",
  ]);
  sel.ids.skytrack = "83bdb608-a862-4502-b2c1-c573a5b7baf1";
  sel.ids.yonder = "C6C6FD89-BAFB-43B7-9DBB-C5A688BDFAEC";
  assert.deepEqual(selectionProblems(sel, networks), []);
  assert.deepEqual(relaySelection(relayEnv(sel)), sel);
  for (const id of ["not-a-uuid", "00000000-0000-0000-0000-000000000000", "a".repeat(32)]) {
    sel.ids.arksignal = id;
    assert.match(selectionProblems(sel, networks)[0], /ARKSIGNAL: Use a valid receiver UUID/);
  }
});

test("a registered station needs its key and assigned port", () => {
  const networks = [net("aussieadsb", { feeder_id: "registered" })];
  const sel = { networks: ["aussieadsb"], mlat: [], ids: {} as Record<string, string>, ports: {} as Record<string, string>, name: "" };
  const missing = ["AUSSIEADSB: Register the station, or look up the key it gave you."];
  assert.deepEqual(selectionProblems(sel, networks), missing);
  assert.deepEqual(selectionProblems({ ...sel, ids: { aussieadsb: "3f2a9c1e-77b0" } }, networks), missing);
  const done = { ...sel, ids: { aussieadsb: "3f2a9c1e-77b0" }, ports: { aussieadsb: "41234" } };
  assert.deepEqual(selectionProblems(done, networks), []);
  const env = relayEnv(done);
  assert.equal(env[PORTS_KEY], "aussieadsb=41234");
  assert.equal(env[IDS_KEY], "");
  assert.equal(env.AUSSIEADSB_KEY, "3f2a9c1e-77b0");
  assert.deepEqual(relaySelection(env).ports, { aussieadsb: "41234" });
});

test("registered ports and masked keys survive disable, unrelated edits and explicit re-enable without MLAT", () => {
  const aussie = net("aussieadsb", { feeder_id: "registered" });
  const saved = {
    AIRWAVES_NETWORKS: "adsb-fi",
    AIRWAVES_MLAT_NETWORKS: "adsb-fi,aussieadsb",
    AIRWAVES_FEEDER_IDS: "adsb-fi=identifier-one",
    AUSSIEADSB_KEY: REDACTED,
    AIRWAVES_FEED_PORTS: "aussieadsb=41234",
    MLAT_USER: "Roof",
  };
  const active = relaySelection(saved, aussie, ["aussieadsb"]);
  assert.deepEqual(selectionProblems(active, [aussie, net("adsb-fi")]), []);
  assert.deepEqual(relayEnv(active), { ...saved, AIRWAVES_NETWORKS: "adsb-fi,aussieadsb", AIRWAVES_MLAT_NETWORKS: "adsb-fi" });
  assert.deepEqual(relayEnv(relaySelection(saved)), { ...saved, AIRWAVES_MLAT_NETWORKS: "adsb-fi" });
  const fresh = relaySelection({}, aussie, ["aussieadsb"]);
  assert.deepEqual(fresh.networks, ["aussieadsb"]);
  assert.deepEqual(fresh.mlat, []);
  assert.equal(selectionProblems(fresh, [aussie]).length, 1);
});

test("a network reply cannot replace a station with a placeholder, different key, invalid port or extra settings", () => {
  const key = "test-station-key";
  const station = { key, port: 41234, name: "Test" };
  assert.equal(validStationReply(station), true);
  assert.equal(validStationReply(station, "other-station"), false);
  assert.equal(savedStationPort("__REDACTED__", "41234"), "41234");
  for (const value of ["__REDACTED__", "tiny", "a;b=cdefg", "12345678,override", "x".repeat(65)])
    assert.equal(validStationReply({ ...station, key: value }), false);
  for (const port of [0, -1, 1.2, 65536, NaN]) {
    assert.equal(validStationReply({ ...station, port }), false);
    assert.equal(savedStationPort(key, String(port)), undefined);
  }
  for (const field of [IDS_KEY, "ULTRAFEEDER_CONFIG", "AUSSIEADSB_KEY"]) {
    assert.equal(privateRelayField("adsb-networks", field), true);
    assert.equal(privateRelayField("ultrafeeder", field), false);
  }
});

test("a registered station's key is kept in its own secret setting", () => {
  const registered = ["aussieadsb"];
  const sel = {
    networks: ["aussieadsb", "adsb-lol"],
    mlat: [],
    ids: { aussieadsb: "3f2a9c1e-77b0", "adsb-lol": "0a1b2c3d-1234" } as Record<string, string>,
    ports: { aussieadsb: "41234" } as Record<string, string>,
    name: "",
  };
  const env = relayEnv(sel, registered);
  assert.equal(env.AUSSIEADSB_KEY, "3f2a9c1e-77b0");
  assert.equal(env[IDS_KEY], "adsb-lol=0a1b2c3d-1234");
  assert.deepEqual(relaySelection(env, undefined, registered), {
    ...sel, ids: { ...sel.ids, aussieadsb: REDACTED },
  });
  // The manager shows a saved key masked; sent back, it keeps the key.
  const shown = relaySelection({ ...env, AUSSIEADSB_KEY: REDACTED }, undefined, registered);
  assert.equal(shown.ids.aussieadsb, REDACTED);
  assert.equal(relayEnv(shown, registered).AUSSIEADSB_KEY, REDACTED);
  // Absence is not a request to clear an existing station.
  assert.equal(relayEnv({ ...sel, ids: { "adsb-lol": "0a1b2c3d-1234" } }, registered).AUSSIEADSB_KEY, undefined);
  const legacy = { [IDS_KEY]: "aussieadsb=privatekey123;adsb-lol=another-id", [PORTS_KEY]: "aussieadsb=41234" };
  const migrated = relayEnv(relaySelection(legacy));
  assert.equal(migrated.AUSSIEADSB_KEY, REDACTED);
  assert.equal(migrated[IDS_KEY], "adsb-lol=another-id");
  assert.equal(migrated[PORTS_KEY], legacy[PORTS_KEY]);
  assert.ok(!JSON.stringify(migrated).includes("privatekey123"));
});

test("filters put fed networks first", () => {
  const list = [net("b"), net("a", { enabled: true }), net("c", { account: "required", feed: "app" })];
  assert.deepEqual(filterNetworks(list, "all").map((n) => n.id), ["a", "b", "c"]);
  assert.deepEqual(filterNetworks(list, "fed").map((n) => n.id), ["a"]);
  assert.deepEqual(filterNetworks(list, "account").map((n) => n.id), ["c"]);
  assert.deepEqual(filterNetworks(list, "all", "C").map((n) => n.id), ["c"]);
});

test("a UAT source is off until picked, and picking None clears a saved one", () => {
  const req = {
    kind: "uat", label: "UAT source", host_key: "AIRWAVES_UAT_HOST", port_key: "AIRWAVES_UAT_PORT",
    providers: ["dump978", "xng"], allow_custom: true,
    candidates: [
      { app_id: "dump978", name: "dump978", host: "airwaves-dump978", port: 30978, installed: true, running: true, ready: true },
      { app_id: "xng", name: "xng", host: "airwaves-xng", port: 30978, installed: true, running: true, ready: true },
    ],
  };
  // Ready, but never suggested: nothing extra is shared unasked.
  assert.equal(optionalChoice(req, {}), null);
  assert.deepEqual(optionalSourceEnv(req, null), { AIRWAVES_UAT_HOST: "" });
  assert.equal(optionalSourceProblem(req, null), null);

  const app = optionalChoice(req, { AIRWAVES_UAT_HOST: "Airwaves-dump978.", AIRWAVES_UAT_PORT: "30978" });
  assert.deepEqual(app, { kind: "app", appId: "dump978" });
  assert.deepEqual(optionalSourceEnv(req, app), { AIRWAVES_UAT_HOST: "airwaves-dump978", AIRWAVES_UAT_PORT: "30978" });
  assert.deepEqual(optionalChoice(req, { AIRWAVES_UAT_HOST: "airwaves-xng" }), { kind: "app", appId: "xng" });
  assert.deepEqual(optionalChoice(req, { AIRWAVES_UAT_HOST: "airwaves-dump978", AIRWAVES_UAT_PORT: "31000" }),
    { kind: "custom", host: "airwaves-dump978", port: "31000" });

  assert.deepEqual(optionalChoice(req, { AIRWAVES_UAT_HOST: "pi.local" }), { kind: "custom", host: "pi.local", port: "30978" });
  assert.match(optionalSourceProblem(req, { kind: "custom", host: "a,b", port: "1" }) ?? "", /address/);
  // AirNav Radar reads dump978's decoded output on the next port.
  assert.equal(defaultSourcePort({ kind: "uat_json" }), "30979");
});
