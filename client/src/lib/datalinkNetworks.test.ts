import test from "node:test";
import assert from "node:assert/strict";
import {
  blocker,
  confirmDecoderText,
  confirmText,
  installable,
  modeLine,
  networkState,
  nextDecoders,
  nextNetworks,
  senders,
  stationId,
} from "./datalinkNetworks.ts";
import type { DatalinkNetwork, DatalinkNetworksOverview } from "./api.ts";

const italia = (extra: Partial<DatalinkNetwork> = {}): DatalinkNetwork => ({
  id: "adsbitalia",
  name: "ADSB Italia",
  website: "https://www.adsbitalia.it",
  summary: "",
  feeds: {},
  check_url: "https://adsbitalia.it/status.html",
  identified_by: "By station ID.",
  data_use: "Shown on its site.",
  chosen: false,
  modes: [
    { mode: "acars", decoding: true, sending: false, messages_last_hour: 120 },
    { mode: "vdl2", decoding: true, sending: false, messages_last_hour: 1 },
    { mode: "hfdl", decoding: false, sending: false, messages_last_hour: 0 },
  ],
  ...extra,
});

const overview = (xng: Partial<DatalinkNetworksOverview["xng"]> = {}): DatalinkNetworksOverview => ({
  xng: { installed: true, supported: true, feeds_airframes: true, station_id: "XX-TEST", ...xng },
  networks: [italia()],
});

test("nextNetworks keeps the other picks in list order", () => {
  const nets = [{ id: "a", chosen: true }, { id: "b", chosen: false }, { id: "c", chosen: true }];
  assert.equal(nextNetworks(nets, "b", true), "a,b,c");
  assert.equal(nextNetworks(nets, "a", false), "c");
  assert.equal(nextNetworks([{ id: "a", chosen: true }], "a", false), "");
  // A network the manager no longer lists can't be turned on.
  assert.equal(nextNetworks(nets, "gone", true), null);
  assert.equal(nextNetworks(nets, "gone", false), "a,c");
});

test("blocker names what to do first, and where", () => {
  assert.match(blocker(overview({ installed: false }))!.text, /Install XNG/);
  assert.equal(blocker(overview({ installed: false }))!.href, "/store/xng");
  // An old XNG with no station ID is updated first, from My apps.
  const old = blocker(overview({ supported: false, station_id: null }))!;
  assert.match(old.text, /0\.37/);
  assert.equal(old.href, "/apps");
  assert.equal(blocker(overview({ station_id: null }))!.href, "/airframes");
  assert.equal(blocker(overview()), null);
});

test("modeLine says what each mode does", () => {
  const [acars, vdl2, hfdl] = italia().modes;
  assert.deepEqual(modeLine(hfdl, true, true), { text: "No radio on HFDL", tone: "off" });
  assert.deepEqual(modeLine(acars, false, true), { text: "120 messages in the last hour", tone: "off" });
  assert.deepEqual(modeLine({ ...vdl2, sending: true }, true, true), { text: "Sending, 1 message in the last hour", tone: "good" });
  assert.equal(modeLine(acars, true, true).tone, "warn");
  assert.match(modeLine(acars, true, false).text, /update XNG/);
});

test("networkState sums the modes that run", () => {
  assert.equal(networkState(italia()).text, "Off");
  const sending = italia({ chosen: true, modes: italia().modes.map((m) => ({ ...m, sending: m.decoding })) });
  assert.deepEqual(networkState(sending), { text: "Sending", tone: "good" });
  const partly = italia({ chosen: true, modes: italia().modes.map((m) => ({ ...m, sending: m.mode === "acars" })) });
  assert.equal(networkState(partly).text, "Partly sending");
  const none = italia({ chosen: true, modes: italia().modes.map((m) => ({ ...m, decoding: false })) });
  assert.equal(networkState(none).text, "On, no radio for it");
});

test("confirmText lists the modes and who else gets them", () => {
  const on = confirmText(italia(), overview(), true);
  assert.match(on, /every ACARS and VDL2 message/);
  assert.match(on, /as XX-TEST-ACARS/);
  assert.match(on, /Airframes keeps getting them too/);
  assert.match(confirmText(italia(), overview({ feeds_airframes: false }), true), /only ADSB Italia gets them/);
  // Other networks already on keep getting them, Airframes on or off.
  const two = (xng: Partial<DatalinkNetworksOverview["xng"]>) => ({
    ...overview(xng),
    networks: [italia(), italia({ id: "other", name: "Other Net", chosen: true })],
  });
  assert.match(confirmText(italia(), two({}), true), /Airframes and Other Net keep getting them too/);
  const off = confirmText(italia(), two({ feeds_airframes: false }), true);
  assert.match(off, /Feed Airframes is off\. Other Net keeps getting them too/);
  assert.doesNotMatch(off, /only/);
  assert.match(confirmText(italia(), overview(), false), /stops sending to ADSB Italia/);
});

const supply = (chosen: boolean, sent: number, error?: string) => ({
  app_id: "acarsdec",
  chosen,
  modes: [{ mode: "acars" as const, sent_last_hour: sent, error }],
});
const acarsdec = { app_id: "acarsdec", name: "acarsdec", modes: ["acars" as const], installed: true, running: true, ready: true };
const router = { app_id: "acars-router", name: "ACARS Router", modes: ["acars" as const], installed: false, running: false, ready: false };

test("senders lists installed decoders by name, xng among them", () => {
  const n = italia({ decoders: [supply(true, 5), { ...supply(false, 0), app_id: "acars-router" }] });
  const o = { ...overview(), decoders: [acarsdec, router] };
  const list = senders(n, o);
  assert.deepEqual(list.map((s) => [s.app_id, s.chosen]), [["acarsdec", true], ["xng", false]]);
  assert.deepEqual(list[0].lines, [{ mode: "acars", text: "Sending, 5 messages in the last hour", tone: "good" }]);
  assert.deepEqual(installable(o).map((d) => d.app_id), ["acars-router"]);
  // Without xng, the other decoders still send.
  const none = { ...overview({ installed: false }), decoders: [acarsdec, router] };
  assert.deepEqual(senders(n, none).map((s) => s.app_id), ["acarsdec"]);
  assert.deepEqual(installable(none).map((d) => d.app_id), ["acars-router", "xng"]);
  // A stopped decoder says so, and an older manager lists only xng.
  const stopped = { ...o, decoders: [{ ...acarsdec, running: false, ready: false, note: "Start it." }] };
  assert.equal(senders(n, stopped)[0].blocked?.text, "Start it.");
  assert.match(senders(n, stopped)[0].lines[0].text, /isn't running/);
  assert.deepEqual(senders(italia(), overview()).map((s) => s.app_id), ["xng"]);
});

test("nextDecoders changes one decoder and keeps the rest", () => {
  const n = italia({ decoders: [supply(true, 0), { ...supply(false, 0), app_id: "dumpvdl2" }] });
  assert.deepEqual(nextDecoders(n, "dumpvdl2", true), ["acarsdec", "dumpvdl2"]);
  assert.deepEqual(nextDecoders(n, "acarsdec", false), []);
  assert.deepEqual(nextDecoders(n, "acarsdec", true), ["acarsdec"]);
});

test("networkState counts every decoder", () => {
  assert.equal(networkState(italia({ decoders: [supply(false, 0)] })).text, "Off");
  assert.equal(networkState(italia({ decoders: [supply(true, 3)] })).text, "Sending");
  assert.equal(networkState(italia({ decoders: [supply(true, 0)] })).text, "On, waiting for messages");
  assert.equal(networkState(italia({ decoders: [supply(true, 0, "Can't reach it")] })).text, "Not sending yet");
  // xng sends one of its modes, the other decoder nothing yet.
  const partly = italia().modes.map((m) => ({ ...m, sending: m.mode === "acars" }));
  assert.equal(networkState(italia({ chosen: true, modes: partly, decoders: [supply(true, 0)] })).text, "Partly sending");
  // xng picked but not sending yet, next to a decoder that is.
  assert.equal(networkState(italia({ chosen: true, decoders: [supply(true, 3)] })).text, "Partly sending");
});

test("confirmDecoderText and stationId", () => {
  const n = italia({ feeds: { acars: { host: "h", port: 1, protocol: "udp" } } });
  const text = confirmDecoderText(n, { name: "ACARS Router", modes: ["acars", "vdl2"] }, true);
  assert.match(text, /every ACARS message ACARS Router decodes to ADSB Italia/);
  assert.match(confirmDecoderText(n, acarsdec, false), /keeps decoding/);
  assert.equal(stationId(" xx-ksea "), "XX-KSEA");
  assert.equal(stationId("no spaces"), null);
  assert.equal(stationId(""), null);
});
