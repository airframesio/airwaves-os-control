import { test } from "node:test";
import { createServer } from "vite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import assert from "node:assert/strict";

test("Fleet diagnostics distinguish observed direct paths, relay availability and outages", async () => {
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const {fleetPoints} = await server.ssrLoadModule("/src/lib/fleetCoverage.ts");
    const event = {source_node:"1", id:"abc", metadata:{lat:0, lon:0}};
    const points = fleetPoints([event, event, {...event,source_node:"2"}, {...event,id:"abc2",metadata:{lat:91, lon:2}}, {...event,source_node:"3"}], new Set(["1","2"]));
    assert.deepEqual(points.map(p => p.source), ["1","2"]);
    const nested = fleetPoints([
      {...event, id: undefined, metadata: { body: {type:"mode_s",lat:12,lon:21} }},
      {...event, id: undefined, metadata: { body: {type:"ais",details:{lat:31,lon:42}} }},
    ],new Set(["1"]));
    assert.deepEqual(nested.map(p => [p.lat,p.lon]), [[12,21],[31,42]]);
    const Links = (await server.ssrLoadModule("/src/components/FleetLinks.tsx")).default;
    const Topology = (await server.ssrLoadModule("/src/components/FleetTopology.tsx")).default;
    const peers = [
      { id: "1", vpn_id: "a", name: "North", link: { direct: true, rx_bytes: 2048 }, poll_ms: 42, status: "online" },
      { id: "2", vpn_id: "b", name: "South", link: { direct: false, relay_region: "local", online: false }, status: "offline" },
    ];
    const fleet = { vpn: { backend: "Running", ready: true }, peers };
    const render = () => renderToStaticMarkup(createElement(Links, { fleet }));
    assert.match(render(), /Direct/);
    assert.match(render(), /2.0 KiB/);
    assert.match(render(), /42 ms/);
    assert.match(render(), /Relay available/);
    assert.match(render(), /Check power/);
    fleet.vpn.paused = true;
    assert.match(render(), /Resume sharing/);
    const graph = renderToStaticMarkup(createElement(Topology, { nodes: [{id:"hub", isLocal:true}, ...peers] }));
    assert.match(graph, /North/);
    assert.match(graph, /South/);
    assert.doesNotMatch(graph, /<animate/);
  } finally { await server.close(); }
});
