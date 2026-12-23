import test from "node:test";
import assert from "node:assert/strict";
import {
  IDS_KEY,
  feederIdProblem,
  filterNetworks,
  formatDuration,
  formatPercent,
  formatRate,
  relayEnv,
  relaySelection,
  selectionProblems,
  statusTone,
  toggle,
} from "./adsbNetworks.ts";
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
  assert.deepEqual(selectionProblems({ networks: [], mlat: [], ids: {}, name: "" }, networks), ["Pick at least one network."]);
  const p = selectionProblems({ networks: ["skydex", "flightradar24"], mlat: [], ids: {}, name: "bad name!" }, networks);
  assert.equal(p.length, 3);
  assert.match(p[0], /SKYDEX: Paste the feeder ID/);
  assert.match(p[1], /has its own app/);
  assert.equal(feederIdProblem("short"), "Feeder IDs are 8 to 64 letters, digits and dashes.");
  assert.equal(feederIdProblem("0123abcd-ef"), null);
});

test("an optional site feeder ID is checked only when filled in", () => {
  const networks = [net("flightdeck", { feeder_id: "site_optional" })];
  const sel = { networks: ["flightdeck"], mlat: [], ids: {} as Record<string, string>, name: "" };
  assert.deepEqual(selectionProblems(sel, networks), []);
  assert.deepEqual(selectionProblems({ ...sel, ids: { flightdeck: "   " } }, networks), []);
  assert.deepEqual(selectionProblems({ ...sel, ids: { flightdeck: "fd 123" } }, networks), [
    "FLIGHTDECK: Feeder IDs are 8 to 64 letters, digits and dashes.",
  ]);
  assert.deepEqual(selectionProblems({ ...sel, ids: { flightdeck: "fd-7Q2K9X4M" } }, networks), []);
  assert.equal(relayEnv({ ...sel, ids: { flightdeck: " fd-7Q2K9X4M " } })[IDS_KEY], "flightdeck=fd-7Q2K9X4M");
});

test("filters put fed networks first", () => {
  const list = [net("b"), net("a", { enabled: true }), net("c", { account: "required", feed: "app" })];
  assert.deepEqual(filterNetworks(list, "all").map((n) => n.id), ["a", "b", "c"]);
  assert.deepEqual(filterNetworks(list, "fed").map((n) => n.id), ["a"]);
  assert.deepEqual(filterNetworks(list, "account").map((n) => n.id), ["c"]);
  assert.deepEqual(filterNetworks(list, "all", "C").map((n) => n.id), ["c"]);
});
