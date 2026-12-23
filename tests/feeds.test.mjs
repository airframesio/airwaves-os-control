import { test } from "node:test";
import { Router } from "wouter";
import { createServer } from "vite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import assert from "node:assert/strict";
test("AW-001 Feeds renders source counts and scoped receiver evidence", async () => {
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const Feeds = (await server.ssrLoadModule("/src/pages/Feeds.tsx")).default;
    for (const mode of ["normal", "quiet", "offline", "unsupported"]) {
      const status = {
        installed: true,
        state: "running",
        source: { reachable: true },
        api_key_set: true,
        checked_at: new Date().toISOString(),
      };
      const client = new QueryClient();
      for (const [key, data] of [
        [["api-status"], mode !== "offline"],
        [
          ["adsb-networks"],
          {
            sampled_at: "2026-12-23T12:00:00Z",
            totals: { available: 3, enabled: 2, connected: 1, mlat_in_sync: 0, sent_bytes_per_s: 5400 },
            relay: { installed: true, networks: ["lol"], mlat_networks: [], mlat_problems: [] },
            networks: [
              { id: "lol", name: "lol", enabled: true, status: "connected", status_text: "Connected for 2 h", history: [] },
              { id: "pw", name: "Plane.Watch", enabled: true, status: "disconnected", status_text: "Not connected", history: [] },
              { id: "opensky", name: "opensky", enabled: false, status: "off", status_text: "Not fed", history: [] },
            ],
          },
        ],
        [
          ["ais-networks"],
          {
            sampled_at: "2026-12-23T12:00:00Z",
            totals: { available: 21, enabled: 1, connected: 1, sent_bytes_per_s: 600 },
            relay: { installed: true, vessels: 148, networks: ["hub"], problems: [] },
            networks: [
              { id: "hub", name: "aiscatcher.org", enabled: true, status: "connected", status_text: "Connected", history: [] },
              { id: "airframes", name: "Airframes", enabled: false, fed_by: "xng", status: "off", status_text: "Fed by xng", history: [] },
              { id: "aishub", name: "AISHub", enabled: false, status: "off", status_text: "Not fed", history: [] },
            ],
          },
        ],
        [
          ["containers"],
          ["xng", "plane-watch", "airplanes-live"].map((id) => ({
            name: "airwaves-" + id,
            state: "running",
          })),
        ],
        [
          ["feeds"],
          [1, 2].map((id) => ({ id: String(id), name: "Record " + id, app_id: "xng", enabled: true })),
        ],
        [
          ["messages", "stats", 60, 60],
          { per_minute: { total: mode === "quiet" ? 0 : 100, by_decoder: { xng: 100 } } },
        ],
        [
          ["apps", "airplanes-live", "status"],
          { ...status, network: { adsb_connected: true, mlat_connected: false } },
        ],
        [
          ["apps", "plane-watch", "status"],
          { ...status, network: { adsb: { connected: false }, mlat: { connected: false } } },
        ],
        [
          ["xng", "airframes"],
          mode === "unsupported"
            ? { state: "unsupported" }
            : {
                state: "ok",
                gateway: {
                  connected: true,
                  feeds: [
                    { key: "a", mode: "acars", state: "refused" },
                    { key: "b", mode: "vdl2", state: "open", sent: 12 },
                  ],
                },
              },
        ],
      ])
        client.setQueryData(key, data);
      const body = renderToStaticMarkup(
        createElement(
          QueryClientProvider,
          { client },
          createElement(Router, { ssrPath: "/feeds" }, createElement(Feeds)),
        ),
      ).replace(/<[^>]+>/g, " ");

      assert(!/Sending apps|Every mode shared|200\s*\/min/.test(body));
      assert.equal(body.includes("Import ADSB.world plan"), mode !== "offline");
      if (mode === "offline") assert.match(body, /Device status unavailable/);
      else {
        // Each ADS-B network's state is on the ADS-B networks tab; the
        // overview sums it up.
        assert.match(body, /ADS-B networks\s+All ADS-B networks/);
        assert.match(body, /2\s+fed of 3\s+1\s+connected/);
        assert.match(body, /lol\s+Connected/);
        assert.doesNotMatch(body, /opensky/);
        assert.match(body, /AIS networks\s+All AIS networks/);
        assert.match(body, /1\s+fed of 21\s+1\s+working\s+148\s+ships/);
        assert.match(body, /aiscatcher\.org\s+Connected/);
        assert.match(body, /Airframes\s+Fed by xng/);
        assert.doesNotMatch(body, /AISHub/);
        assert.equal(body.match(/Needs review/g)?.length, 2);
        assert.equal(body.match(/Saved only/g)?.length, 2);
        assert.match(body, mode === "unsupported" ? /Gateway status unavailable/ : /Refused/);
        assert.match(body, mode === "quiet" ? /\b0\s*\/min/ : /100\s*\/min/);
      }
      client.clear();
    }
  } finally {
    await server.close();
  }
});

test("AW-104 guarded writes forward receiver revisions without changing legacy requests", async () => {
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  const original = globalThis.fetch;
  const writes = [];
  try {
    const { appsApi } = await server.ssrLoadModule("/src/lib/api.ts");
    globalThis.fetch = async (url, options) => {
      writes.push([url, JSON.parse(options.body)]);
      return Response.json({});
    };
    const env = { ENABLE_MLAT: "false" };
    await appsApi.install("airplanes-live", env, undefined, undefined, "new");
    await appsApi.updateConfig("plane-watch", env, "1.2.3", undefined, "existing");
    await appsApi.updateConfig("xng", { OTHER: "x" });
    assert.deepEqual(writes, [
      ["/api/v1/apps/install", { app_id: "airplanes-live", env, receiver_revision: "new" }],
      ["/api/v1/apps/plane-watch/config", { env, image_tag: "1.2.3", receiver_revision: "existing" }],
      ["/api/v1/apps/xng/config", { env: { OTHER: "x" } }],
    ]);
  } finally {
    globalThis.fetch = original;
    await server.close();
  }
});
