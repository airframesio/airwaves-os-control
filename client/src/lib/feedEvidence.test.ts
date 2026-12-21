import test from "node:test";
import assert from "node:assert/strict";
import { decodedRate, receiverEvidence, savedEndpoint } from "./feedEvidence.ts";

const now = Date.parse("2026-12-20T12:00:00Z");
const base = {
  installed: true,
  state: "running",
  source: { reachable: true },
  checked_at: new Date(now).toISOString(),
  mlat_enabled: false,
};
const shared = { ...base, network: { adsb_connected: true, mlat_connected: false } };
const keyed = {
  ...base,
  api_key_set: true,
  mlat_problems: [],
  source: { reachable: true, host: "receiver", port: 30005 },
  network: { adsb: { connected: true }, mlat: { connected: false } },
};

test("AW-001 network-wide visibility never verifies a receiver", () => {
  assert.equal(receiverEvidence(shared, false, 0), "Seen from your network");
  assert.equal(receiverEvidence(keyed, false, 0), "Feeder connected");
  assert.equal(receiverEvidence({ ...keyed, api_key_set: false }, false, 0), "Key required");
  assert.equal(
    receiverEvidence({ ...shared, source: { reachable: false } }, false, 0),
    "Source unreachable",
  );
  assert.equal(receiverEvidence({ ...shared, state: "exited" }, false, 0), "App exited");
});

test("AW-001 do not preserve positive network evidence after a failed or stale check", () => {
  assert.equal(receiverEvidence({ ...keyed, checked_at: "2020-01-01T00:00:00Z" }, false, 1000), "Feeder connected");
  assert.equal(receiverEvidence(shared, true, 0), "Status unavailable");
  assert.equal(receiverEvidence(shared, false, 121000), "Stale network check");
  assert.equal(
    receiverEvidence({ ...shared, checked_at: undefined }, false, 0),
    "Stale network check",
  );
  assert.equal(
    receiverEvidence({ ...shared, network_error: "timeout" }, false, 0),
    "Network check unavailable",
  );
  assert.equal(receiverEvidence(undefined, false, 0), "Status unavailable");
});

test("AW-001 distinguish quiet, low rate, active and unmeasured decoders", () => {
  assert.equal(decodedRate(0, false), "0");
  assert.equal(decodedRate(0.2, false), "<1");
  assert.equal(decodedRate(100, false), "100");
  assert.equal(decodedRate(100, true), "—");
  assert.equal(decodedRate(undefined, false), "—");
});

test("AW-001 show a saved address without leaking URL credentials or placeholder ports", () => {
  const feed = { protocol: "tcp", host: "example.test", port: 123 };
  assert.equal(savedEndpoint(feed), "TCP example.test:123");
  assert.equal(savedEndpoint({ ...feed, port: 0 }), "App-managed destination");
  assert.equal(
    savedEndpoint({ ...feed, host: "https://secret@example.test/key" }),
    "Destination hidden",
  );
});
