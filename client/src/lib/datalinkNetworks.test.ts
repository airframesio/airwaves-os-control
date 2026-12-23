import test from "node:test";
import assert from "node:assert/strict";
import { blocker, confirmText, modeLine, networkState, nextNetworks } from "./datalinkNetworks.ts";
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
});

test("blocker names what to do first", () => {
  assert.match(blocker(overview({ installed: false }))!, /Install XNG/);
  assert.match(blocker(overview({ supported: false }))!, /0\.37/);
  assert.match(blocker(overview({ station_id: null }))!, /station ID/);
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
  assert.match(confirmText(italia(), overview(), false), /stops sending to ADSB Italia/);
});
