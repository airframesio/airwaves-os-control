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
  output: { type: "udp", host: `${id}.example`, gzip: false },
  fields: [],
  operator: "community",
  account: "required",
  region: "Worldwide",
  data_use: "Shown on a map.",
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

test("the AIS networks tab in Feeds shows each network's state from the manager", async () => {
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const Feeds = (await server.ssrLoadModule("/src/pages/Feeds.tsx")).default;
    const { TooltipProvider } = await server.ssrLoadModule("/src/components/ui/tooltip.tsx");
    const history = Array.from({ length: 48 }, (_, i) => ({
      start: new Date(Date.UTC(2026, 11, 22, 12) + i * 1800_000).toISOString(),
      uptime: i < 40 ? null : 1,
      sent_bytes_per_s: null,
    }));
    const overview = {
      sampled_at: "2026-12-23T12:00:00Z",
      totals: { available: 5, enabled: 3, connected: 2, sent_bytes_per_s: 1400 },
      relay: {
        installed: true,
        state: "running",
        source: { host: "airwaves-xng", port: 10110, app_id: "xng", reachable: true },
        messages_per_min: 372,
        vessels: 148,
        sent_bytes_per_s: 1400,
        networks: ["hub", "udp", "upload"],
        problems: [],
      },
      networks: [
        network("hub", {
          output: { type: "hub", gzip: false },
          account: "optional",
          enabled: true,
          state: "running",
          status: "connected",
          status_text: "Connected",
          uptime_24h: 1,
          history,
          messages_per_min: 372,
          links: [{ label: "Your station", url: "https://hub.example/station/1" }],
        }),
        network("udp", {
          enabled: true,
          state: "running",
          status: "sending",
          status_text: "Sending data (this network doesn't report back)",
          sent_bytes_per_s: 640,
          identity: [{ label: "Port", value: "10412" }],
        }),
        network("upload", {
          output: { type: "http", gzip: true },
          enabled: true,
          state: "running",
          status: "disconnected",
          status_text: "Uploads are failing",
          identity: [{ label: "Key", value: "k7Qd…v2Lm" }],
          problems: ["3 uploads in the last minute failed. Check the network's settings."],
        }),
        network("airframes", { account: "optional", fed_by: "xng", status_text: "Fed by xng (Feed Airframes page)" }),
        network("quiet", { summary: "quiet summary" }),
      ],
    };
    const client = new QueryClient();
    client.setQueryData(["api-status"], true);
    client.setQueryData(["ais-networks"], overview);
    const body = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          TooltipProvider,
          null,
          createElement(Router, { ssrPath: "/feeds/ais" }, createElement(Feeds)),
        ),
      ),
    ).replace(/<[^>]+>/g, " ");

    assert.match(body, /Networks fed\s+3\s+of 5/);
    assert.match(body, /Plus Airframes, fed by xng/);
    assert.match(body, /Feeding \(4\)/, "networks being fed are shown first, Airframes via xng included");
    assert.match(body, /AIS Networks Feeder/);
    assert.match(body, /airwaves-xng:10110/);
    assert.match(body, /148/);
    assert.match(body, /372\/min/);
    assert.match(body, /Sending data \(this network doesn(&#x27;|')t report back\)/);
    assert.match(body, /3 uploads in the last minute failed/);
    assert.match(body, /k7Qd…v2Lm/);
    assert.match(body, /xng sends this device(&#x27;|')s AIS to airframes itself/);
    assert.match(body, /Community hub/);
    assert.match(body, /HTTP upload/);
    assert.match(body, /NMEA over UDP/);
    assert.doesNotMatch(body, /quiet summary/, "networks not fed wait on the All tab");
    assert.doesNotMatch(body, /Demo/);
    assert.match(body, /Overview\s+ADS-B networks\s+AIS networks/, "Feeds tabs");
    assert.doesNotMatch(body, /Saved destinations/, "the overview stays on its own tab");
    client.clear();
  } finally {
    await server.close();
  }
});
