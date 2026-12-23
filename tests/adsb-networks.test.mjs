import { test } from "node:test";
import { Router } from "wouter";
import { createServer } from "vite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import assert from "node:assert/strict";

const network = (id, extra = {}) => ({
  id,
  name: id,
  website: `https://${id}.example`,
  summary: `${id} summary`,
  feed: "relay",
  operator: "community",
  account: "none",
  region: "Worldwide",
  data_use: "Shown on a map.",
  enabled: false,
  app_installed: true,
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

test("the ADS-B networks tab in Feeds shows each network's state from the manager", async () => {
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const Page = (await server.ssrLoadModule("/src/pages/Feeds.tsx")).default;
    const { TooltipProvider } = await server.ssrLoadModule("/src/components/ui/tooltip.tsx");
    const history = Array.from({ length: 48 }, (_, i) => ({
      start: new Date(Date.UTC(2026, 11, 22, 12) + i * 1800_000).toISOString(),
      uptime: i < 40 ? null : 1,
      sent_bytes_per_s: null,
    }));
    const overview = {
      sampled_at: "2026-12-23T12:00:00Z",
      totals: { available: 3, enabled: 2, connected: 1, mlat_in_sync: 1, sent_bytes_per_s: 5400 },
      relay: {
        installed: true,
        state: "running",
        source: { host: "airwaves-readsb", port: 30005, app_id: "readsb", reachable: true },
        sent_bytes_per_s: 3000,
        messages_per_s: 400,
        aircraft: 40,
        networks: ["lol"],
        mlat_networks: ["lol"],
        mlat_problems: [],
      },
      networks: [
        network("lol", {
          enabled: true,
          state: "running",
          status: "connected",
          status_text: "Connected for 26 h",
          connected_for_s: 93600,
          mlat: { host: "feed.lol", port: 31090 },
          mlat_enabled: true,
          mlat_state: { connected: true, peers: 12, sync_percent: 95 },
          uptime_24h: 1,
          history,
          identity: [{ label: "Feeder ID", value: "3f6c2a1e-7b4d" }],
          network_check: { feed: true, mlat: true, checked_at: "2026-12-23T12:00:00Z" },
        }),
        network("fr24", {
          feed: "app",
          app_id: "flightradar24",
          account: "required",
          operator: "commercial",
          enabled: true,
          state: "running",
          status: "disconnected",
          status_text: "Not connected",
          problems: ["Flightradar24 says: invalid key"],
        }),
        network("opensky", { feed: "app", app_id: "opensky-network", account: "required", app_installed: false }),
      ],
    };
    const client = new QueryClient();
    client.setQueryData(["api-status"], true);
    client.setQueryData(["adsb-networks"], overview);
    const body = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          TooltipProvider,
          null,
          createElement(Router, { ssrPath: "/feeds/adsb" }, createElement(Page)),
        ),
      ),
    ).replace(/<[^>]+>/g, " ");

    assert.match(body, /Networks fed\s+2\s+of 3/);
    assert.match(body, /Connected\s+26 h\s+this session/);
    assert.match(body, /Feeding \(2\)/, "networks being fed are shown first");
    assert.match(body, /In sync/);
    assert.match(body, /12 peers · 95% synced/);
    assert.match(body, /lol sees a feed from this address, with MLAT \(checked /);
    assert.match(body, /Flightradar24 says: invalid key/);
    assert.doesNotMatch(body, /opensky summary/, "networks not fed wait on the All tab");
    assert.match(body, /Feeding 1 network, MLAT with 1/);
    assert.match(body, /airwaves-readsb:30005/);
    assert.doesNotMatch(body, /Demo/);
    assert.match(body, /Overview\s+ADS-B networks/, "Feeds tabs");
    assert.doesNotMatch(body, /Sharing destinations/, "the overview stays on its own tab");
    client.clear();
  } finally {
    await server.close();
  }
});
