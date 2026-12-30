import test from "node:test";
import assert from "node:assert/strict";
import type { CatalogApp, XngRadio } from "@/lib/api";
import {
  decoderFor,
  decoderOptions,
  driverSerial,
  jobEnv,
  jobReclaims,
  keptRadios,
  planApps,
  sdrFieldValue,
  type DecoderContext,
} from "./decoderPlan.ts";

const VHF = ["acars", "vdl2", "adsb", "uat", "ais", "sonde"];
const radio = (id: string, over: Partial<XngRadio> = {}): XngRadio => ({
  id,
  name: `Radio ${id}`,
  device_type: "rtl_sdr",
  vendor_id: 0,
  product_id: 0,
  serial: id,
  key: id,
  modes: VHF,
  usage: { state: "free" },
  ...over,
});
const app = (id: string, decodes: string[], over: Partial<CatalogApp> = {}): CatalogApp => ({
  id,
  name: id,
  description: "",
  version: "1",
  category: "decoder",
  image: "x:1",
  icon: null,
  ports: [],
  requires_sdr: true,
  sdr_types: ["rtl_sdr"],
  decodes,
  config_fields: [{ key: "SDR", label: "SDR", kind: "sdr", format: "serial", default: "", options: [], required: true }],
  ...over,
});
const port = (p: number) => ({ container_port: p, host_port: p, protocol: "tcp" });
const CATALOG = [
  app("xng", []),
  app("readsb", ["adsb"], { ports: [port(30005)] }),
  app("ultrafeeder", ["adsb"], { ports: [port(30005)] }),
  app("airspy-adsb", ["adsb"], { sdr_types: ["airspy"] }),
  app("acarsdec", ["acars"], { sdr_types: ["rtl_sdr", "airspy"] }),
  app("dump978", ["uat"]),
];
const ctx = (radios: XngRadio[], over: Partial<DecoderContext> = {}): DecoderContext => ({
  radios,
  candidates: radios.filter((r) => ["free", "xng", "reclaimable"].includes(r.usage.state)),
  catalog: CATALOG,
  containers: [],
  installed: new Set(),
  anyAppReclaims: true,
  ...over,
});
const usable = (c: DecoderContext, mode: "adsb" | "acars" = "adsb") =>
  decoderOptions(mode, c).filter((o) => !o.problem).map((o) => o.id);

test("every decoder the radios suit is offered, by name, and none is preselected", () => {
  const c = ctx([radio("1")]);
  assert.deepEqual(usable(c), ["readsb", "ultrafeeder", "xng"]);
  const options = decoderOptions("adsb", c);
  assert.match(options.find((o) => o.id === "airspy-adsb")!.problem!, /Airspy R2 or Mini/);
  assert.equal(decoderFor(options, undefined), null);
  assert.equal(decoderFor(options, "readsb"), "readsb");
  // A pick that can't work any more doesn't stand.
  assert.equal(decoderFor(options, "airspy-adsb"), null);
});

test("the decoder already doing the job is filled in, and left alone", () => {
  const c = ctx([radio("1", { usage: { state: "in_use", app_id: "readsb" } }), radio("2")], { installed: new Set(["readsb"]) });
  const options = decoderOptions("adsb", c);
  assert.equal(options[0].id, "readsb");
  assert.equal(decoderFor(options, undefined), "readsb");
  const plan = planApps([{ mode: "adsb", decoder: "readsb" }], c);
  assert.equal(plan.jobs.length, 0);
  assert.equal(plan.running[0].radioId, "1");
  // The same for xng's own mode, and for an app the manager calls idle.
  const x = ctx([radio("1", { usage: { state: "xng", app_id: "xng" }, current: { mode: "acars", channels: [], extra: [{ mode: "adsb", channels: [] }] } })]);
  assert.equal(decoderFor(decoderOptions("adsb", x), undefined), "xng");
  const idle = ctx([radio("1", { usage: { state: "reclaimable", app_id: "acarsdec", reason: "idle" } })]);
  assert.equal(planApps([{ mode: "acars", decoder: "acarsdec" }], idle).running.length, 1);
});

test("a radio of an app left running goes to no other app", () => {
  const idle = { usage: { state: "reclaimable" as const, app_id: "acarsdec", reason: "idle" } };
  const choices = [{ mode: "acars" as const, decoder: "acarsdec" }, { mode: "uat" as const, decoder: "dump978" }];
  const one = [radio("1", idle)];
  const plan = planApps(choices, ctx(one), { dump978: "1" });
  assert.equal(plan.jobs.length, 0);
  assert.deepEqual(plan.unplaced.map((u) => u.mode), ["uat"]);
  assert.deepEqual(Array.from(keptRadios(plan.running, one)), ["1"]);
  assert.equal(planApps(choices, ctx([...one, radio("2")])).jobs[0].radioId, "2");
  // Once its app isn't part of the plan, the idle radio can be taken.
  assert.equal(planApps(choices.slice(1), ctx(one)).jobs[0].radioId, "1");
});

test("a running app on the same network ports blocks a decoder", () => {
  const c = ctx([radio("1", { usage: { state: "in_use", app_id: "ultrafeeder" } }), radio("2")], {
    containers: [{ id: "u", name: "airwaves-ultrafeeder", image: "", status: "Up", state: "running", created: 0, ports: [port(30005)] }],
  });
  assert.match(decoderOptions("adsb", c).find((o) => o.id === "readsb")!.problem!, /^ultrafeeder is running/);
  // The same number over UDP is another port.
  c.containers[0].ports[0].protocol = "udp";
  assert.equal(decoderOptions("adsb", c).find((o) => o.id === "readsb")!.problem, null);
});

test("each app gets its own radio, and leaves a mode its only one", () => {
  const airspy = radio("a", { device_type: "airspy", capture: { model: "", model_name: "", max_rate_msps: 6, usable_mhz: 4.8, usb_mbps: 0 } });
  const c = ctx([radio("1"), airspy]);
  // dump978 only runs on the RTL-SDR, so acarsdec takes the wider Airspy.
  const plan = planApps([{ mode: "acars", decoder: "acarsdec" }, { mode: "uat", decoder: "dump978" }], c);
  assert.deepEqual(Object.fromEntries(plan.jobs.map((j) => [j.app.id, j.radioId])), { dump978: "1", acarsdec: "a" });
  // So does an xng mode that only one radio tunes.
  const only = ctx([radio("1", { modes: ["acars", "hfdl"] }), radio("2", { modes: ["acars"], capture: airspy.capture })]);
  const x = planApps([{ mode: "acars", decoder: "acarsdec" }, { mode: "hfdl", decoder: "xng" }], only);
  assert.equal(x.jobs[0].radioId, "2");
});

test("an app takes over the radio xng had on the same signal", () => {
  const on = (mode: string) => ({ usage: { state: "xng" as const, app_id: "xng" }, current: { mode, channels: [] } });
  const c = ctx([radio("1", on("acars")), radio("2", on("adsb"))]);
  const plan = planApps([{ mode: "adsb", decoder: "readsb" }, { mode: "acars", decoder: "xng" }], c);
  assert.equal(plan.jobs[0].radioId, "2");
});

test("the user's radio wins, and an app without one is reported", () => {
  const c = ctx([radio("1"), radio("2")]);
  const choices = [{ mode: "adsb" as const, decoder: "readsb" }, { mode: "uat" as const, decoder: "dump978" }];
  const plan = planApps(choices, c, { readsb: "2" });
  assert.deepEqual(Object.fromEntries(plan.jobs.map((j) => [j.app.id, j.radioId])), { readsb: "2", dump978: "1" });
  const short = planApps(choices, ctx([radio("1")]));
  assert.equal(short.jobs.length, 1);
  assert.equal(short.unplaced.length, 1);
});

test("older managers only give other apps free radios", () => {
  const radios = [radio("1", { usage: { state: "xng", app_id: "xng" } }), radio("2", { usage: { state: "reclaimable", app_id: "acarsdec", reason: "stopped" } })];
  assert.deepEqual(usable(ctx(radios, { anyAppReclaims: false })), ["xng"]);
  assert.deepEqual(usable(ctx(radios)), ["readsb", "ultrafeeder", "xng"]);
});

test("radios come from idle apps, and from xng only when it stops", () => {
  const radios = [
    radio("1", { usage: { state: "xng", app_id: "xng" } }),
    radio("2", { usage: { state: "xng", app_id: "xng" } }),
    radio("3", { usage: { state: "reclaimable", app_id: "acarsdec", reason: "stopped" } }),
  ];
  const job = (id: string, radioId: string) => ({ app: CATALOG.find((a) => a.id === id)!, modes: ["adsb" as const], radioId });
  const jobs = [job("readsb", "1"), job("dump978", "3")];
  assert.deepEqual(jobReclaims(jobs, radios, true), { readsb: ["1", "2"], dump978: ["3"] });
  assert.deepEqual(jobReclaims(jobs, radios, false), { readsb: [], dump978: ["3"] });
  // Its own stopped radio needs no taking.
  assert.deepEqual(jobReclaims([job("acarsdec", "3")], radios, false), { acarsdec: [] });
});

test("the radio is written the way the app opens it", () => {
  assert.equal(driverSerial("AIRSPY SN:26A464DC28874393"), "26A464DC28874393");
  assert.equal(driverSerial("ADSB-01"), "ADSB-01");
  assert.equal(sdrFieldValue("soapy", { device_type: "airspy_hf", serial: "AIRSPYHF SN:3B52" }), "driver=airspyhf,serial=3B52");
  assert.equal(sdrFieldValue("soapy", { device_type: "rtl_sdr", serial: "" }), "driver=rtlsdr");
  const a = app("acarsdec", ["acars"], {
    config_fields: [
      { key: "SOAPYSDR", label: "SDR", kind: "sdr", format: "soapy", default: "", options: [], required: true },
      { key: "FREQUENCIES", label: "Frequencies", kind: "text", default: "131.550", options: [], required: true },
      { key: "GAIN", label: "Gain", kind: "text", default: "-10", options: [], required: false },
    ],
  });
  assert.deepEqual(jobEnv(a, radio("7"), { FREQUENCIES: " 131.725 " }), {
    FREQUENCIES: "131.725",
    SOAPYSDR: "driver=rtlsdr,serial=7",
    AIRWAVES_SDR_ID__SOAPYSDR: "7",
  });
});
