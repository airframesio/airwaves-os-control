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
      if (mode === "offline") assert.match(body, /Device status unavailable/);
      else {
        assert.match(body, /Seen from your network/);
        assert.match(body, /Feeder disconnected/);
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
