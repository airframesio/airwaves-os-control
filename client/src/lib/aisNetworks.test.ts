import test from "node:test";
import assert from "node:assert/strict";
import {
  aisEnv,
  aisSelection,
  envKey,
  fieldProblem,
  filterNetworks,
  formatPerMinute,
  selectionProblems,
  summary,
} from "./aisNetworks.ts";
import { statusTone } from "./adsbNetworks.ts";
import type { AisNetwork, AisNetworksOverview } from "./api.ts";

const net = (id: string, extra: Partial<AisNetwork> = {}): AisNetwork => ({
  id,
  name: id.toUpperCase(),
  website: `https://${id}.example`,
  summary: "",
  output: { type: "udp", host: `${id}.example`, gzip: false },
  fields: [],
  operator: "community",
  account: "required",
  region: "Worldwide",
  data_use: "",
  enabled: false,
  app_installed: true,
  status: "off",
  status_text: "Not fed",
  saved: [],
  details: [],
  identity: [],
  links: [],
  history: [],
  problems: [],
  ...extra,
});

const port = { name: "port", label: "Port", required: true, help: "" };
const host = { name: "host", label: "Address", required: false, help: "" };
const key = { name: "key", label: "Key", required: true, help: "" };
const station = { name: "station", label: "Station ID", required: true, help: "" };

const marinetraffic = net("marinetraffic", { fields: [port, host] });
const aistrail = net("aistrail", { output: { type: "http", gzip: true }, fields: [station, key] });
const hub = net("aiscatcher", { output: { type: "hub", gzip: false }, account: "optional", fields: [{ ...key, required: false }] });
const airframes = net("airframes", { output: { type: "http", gzip: true }, account: "optional", fields: [station] });

test("env keys match the manager's AIS_<ID>_<FIELD>", () => {
  assert.equal(envKey("marinetraffic", "port"), "AIS_MARINETRAFFIC_PORT");
  assert.equal(envKey("mlat-uk", "port"), "AIS_MLAT_UK_PORT");
  assert.equal(envKey("chaos-consulting", "key"), "AIS_CHAOS_CONSULTING_KEY");
});

test("fields are checked like the manager checks them", () => {
  assert.equal(fieldProblem(marinetraffic, port, ""), "MARINETRAFFIC needs its port.");
  assert.equal(fieldProblem(marinetraffic, port, "12345"), null);
  assert.match(fieldProblem(marinetraffic, port, "70000") ?? "", /port number/);
  assert.equal(fieldProblem(marinetraffic, host, ""), null, "optional fields may stay empty");
  assert.equal(fieldProblem(marinetraffic, host, "Feed.Example.COM."), null);
  assert.match(fieldProblem(marinetraffic, host, "not a host!") ?? "", /host name/);
  assert.equal(fieldProblem(hub, hub.fields[0], "12345678-ABCD-4ef0-9876-0123456789ab"), null);
  assert.match(fieldProblem(hub, hub.fields[0], "not-a-uuid") ?? "", /looks like/);
  assert.match(fieldProblem(aistrail, key, "has space") ?? "", /spaces/);
  assert.equal(fieldProblem(aistrail, key, "", true), null, "a saved key may stay blank");
  assert.equal(fieldProblem(airframes, station, "xx-ksea"), null);
  assert.match(fieldProblem(airframes, station, "XX KSEA") ?? "", /letters, digits, - and _/);
  const aprs = net("aprsfi", { fields: [{ name: "callsign", label: "Callsign", required: true, help: "" }] });
  assert.equal(fieldProblem(aprs, aprs.fields[0], "n0call-10"), null);
  assert.match(fieldProblem(aprs, aprs.fields[0], "NOCALL") ?? "", /callsign/, "a callsign has a digit");
});

test("selection reads what the device has, and keys never come back", () => {
  const networks = [
    net("marinetraffic", { fields: [port, host], enabled: true, saved: [{ name: "port", value: "10412", secret: false }] }),
    net("aistrail", {
      output: { type: "http", gzip: true },
      fields: [station, key],
      saved: [
        { name: "station", value: "harbor", secret: false },
        { name: "key", secret: true },
      ],
    }),
  ];
  const sel = aisSelection(networks);
  assert.deepEqual(sel.networks, ["marinetraffic"]);
  assert.equal(sel.values.AIS_MARINETRAFFIC_PORT, "10412");
  assert.equal(sel.values.AIS_AISTRAIL_STATION, "harbor", "settings of networks turned off are kept");
  assert.equal(sel.values.AIS_AISTRAIL_KEY, undefined);

  // Turning aistrail back on needs no key: the saved one is used.
  sel.networks.push("aistrail");
  assert.deepEqual(selectionProblems(sel, networks, false), []);
  const env = aisEnv(sel, networks);
  assert.equal(env.AIRWAVES_AIS_NETWORKS, "marinetraffic,aistrail");
  assert.equal(env.AIS_MARINETRAFFIC_PORT, "10412");
  assert.equal(env.AIS_MARINETRAFFIC_HOST, "", "a cleared optional field is sent empty");
  assert.ok(!("AIS_AISTRAIL_KEY" in env), "a blank key keeps the saved one");

  // A new key replaces it; forgetting sends it empty.
  assert.equal(aisEnv({ ...sel, values: { ...sel.values, AIS_AISTRAIL_KEY: " new-key " } }, networks).AIS_AISTRAIL_KEY, "new-key");
  assert.equal(aisEnv({ ...sel, forget: ["AIS_AISTRAIL_KEY"] }, networks).AIS_AISTRAIL_KEY, "");
  assert.deepEqual(selectionProblems({ ...sel, forget: ["AIS_AISTRAIL_KEY"] }, networks, false), ["AISTRAIL needs its key."]);
});

test("networks turned off send nothing but their typed keys", () => {
  const networks = [marinetraffic, aistrail];
  const env = aisEnv({ networks: ["marinetraffic"], values: { AIS_MARINETRAFFIC_PORT: "1", AIS_AISTRAIL_STATION: "x" }, forget: [] }, networks);
  assert.deepEqual(env, { AIRWAVES_AIS_NETWORKS: "marinetraffic", AIS_MARINETRAFFIC_PORT: "1", AIS_MARINETRAFFIC_HOST: "" });
});

test("Airframes can't be fed when the source is xng", () => {
  const sel = { networks: ["airframes"], values: { AIS_AIRFRAMES_STATION: "XX-KSEA" }, forget: [] };
  assert.deepEqual(selectionProblems(sel, [airframes], false), []);
  assert.match(selectionProblems(sel, [airframes], true)[0], /xng sends AIS to AIRFRAMES itself/);
  assert.deepEqual(selectionProblems({ networks: [], values: {}, forget: [] }, [airframes], false), ["Pick at least one network."]);
});

test("lists put fed networks first and filter by sign-up", () => {
  const list = [
    net("b"),
    net("a", { account: "none" }),
    net("c", { enabled: true }),
    net("airframes", { account: "optional", fed_by: "xng" }),
  ];
  assert.deepEqual(filterNetworks(list, "all").map((n) => n.id), ["airframes", "c", "a", "b"]);
  assert.deepEqual(filterNetworks(list, "fed").map((n) => n.id), ["airframes", "c"]);
  assert.deepEqual(filterNetworks(list, "open").map((n) => n.id), ["airframes", "a"]);
  assert.deepEqual(filterNetworks(list, "account").map((n) => n.id), ["c", "b"]);
  assert.deepEqual(filterNetworks(list, "all", "AIRF").map((n) => n.id), ["airframes"]);
});

test("summary and formats", () => {
  assert.equal(formatPerMinute(1240.4), "1,240/min");
  assert.equal(formatPerMinute(undefined), "—");
  assert.equal(statusTone("waiting"), "warn");
  const o: AisNetworksOverview = {
    totals: { available: 21, enabled: 2, connected: 2, sent_bytes_per_s: 1500 },
    relay: { installed: true, vessels: 40, networks: [], problems: [] },
    networks: [net("airframes", { fed_by: "xng" })],
  };
  const s = summary(o);
  assert.equal(s.fed, "2");
  assert.equal(s.of, "of 21");
  assert.equal(s.viaXng, 1);
  assert.equal(s.ships, "40");
  assert.equal(s.sent, "1.5 kB/s");
  assert.equal(s.allUp, true);
  assert.equal(summary(undefined).fed, "—");
});
