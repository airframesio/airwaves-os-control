import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { Router } from "wouter";

let server, GlobalDnsSetting, validDnsLabel, globalDnsApi;
before(async () => {
  server = await createServer({
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  ({ default: GlobalDnsSetting, validDnsLabel } = await server.ssrLoadModule("/src/components/GlobalDnsSetting.tsx"));
  ({ globalDnsApi } = await server.ssrLoadModule("/src/lib/api.ts"));
});
after(() => server.close());

const domains = ["d.first.test", "d.second.test", "added.example"];
const disabled = {
  linked: true,
  available: true,
  domains,
  label: null,
  selected: [],
  address: null,
  status: "disabled",
  error: null,
};
const active = {
  ...disabled,
  label: "roof-2",
  selected: [domains[0], domains[2]],
  address: "192.168.1.13",
  status: "active",
};

function render(status, apiAvailable = true) {
  const client = new QueryClient();
  client.setQueryData(["airframes", "dns"], status);
  try {
    return renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(Router, { ssrPath: "/settings" }, createElement(GlobalDnsSetting, { apiAvailable })),
      ),
    );
  } finally {
    client.clear();
  }
}

test("feeder names are single DNS labels, never IPs or IDNA escapes", () => {
  for (const value of ["a", "a".repeat(63), "station-2", "7--b", "90a", "a90"]) {
    assert.equal(validDnsLabel(value), true, value);
  }
  for (const value of ["", "a".repeat(64), "123", "xn--id", "-a", "a-", "a.b", "a b", "a_b", "⚡", "192.168.1.1"]) {
    assert.equal(validDnsLabel(value), false, value);
  }
});

test("off by default with previews for every configured suffix and an explicit public DNS notice", () => {
  const body = render(disabled);
  for (const domain of domains) assert.ok(body.includes(domain));
  assert.match(body, /private IPv4 address/);
  assert.match(body, /local network/);
  assert.match(body, /Select all/);
  assert.doesNotMatch(body, /aria-checked="true"|href="http:|Turn off global DNS/);
});

test("only published names get links and copy controls, with a separate removal action", () => {
  const body = render(active);
  assert.equal(body.match(/aria-checked="true"/g)?.length, 2);
  assert.ok(body.includes(active.address));
  assert.match(body, /\.local name/);
  for (const domain of active.selected) {
    assert.ok(body.includes(`href="http://roof-2.${domain}/"`));
    assert.ok(body.includes(`aria-label="Copy roof-2.${domain}"`));
  }
  assert.doesNotMatch(body, /href="http:\/\/roof-2\.d\.second\.test/);
  assert.match(body, /Turn off global DNS/);
  assert.match(render({ ...active, selected: domains }), /Clear selection/);
});

test("preserves nonstandard HTTP gateway ports on active names", () => {
  const prior = globalThis.window;
  try {
    globalThis.window = { location: { protocol: "http:", port: "8081" } };
    assert.match(render(active), /href="http:\/\/roof-2\.d\.first\.test:8081\/"/);
  } finally {
    if (prior === undefined) delete globalThis.window;
    else globalThis.window = prior;
  }
});

test("pending, removed, failed and expired records never appear live", () => {
  for (const [data, notice] of [
    [{ ...active, status: "pending" }, /Updating DNS/],
    [{ ...disabled, status: "pending" }, /Removing names/],
    [{ ...active, status: "error", error: "Name unavailable" }, /Name unavailable/],
    [{ ...active, status: "expired" }, /expired/],
  ]) {
    const body = render(data);
    assert.match(body, notice);
    assert.doesNotMatch(body, /href="http:|aria-label="Copy/);
  }
});

test("account, service and manager checks guard the editor", () => {
  const unlinked = render({ ...disabled, linked: false, available: false });
  assert.match(unlinked, /href="\/account"/);
  for (const html of [unlinked, render({ ...disabled, available: false }), render(disabled, false)]) {
    assert.doesNotMatch(html, /<form|<input/);
  }
  const outage = render({ ...active, available: false });
  assert.match(outage, /Turn off global DNS/);
  assert.doesNotMatch(outage, /Save changes|<input/);
});

test("manager requests contain only the label and explicitly selected domains", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    requests.push([path, init.method || "GET", init.body && JSON.parse(init.body)]);
    return Response.json(disabled);
  });
  await globalDnsApi.get();
  await globalDnsApi.save({ label: "roof", domains: [domains[2]], address: "192.168.1.2" });
  await globalDnsApi.disable();
  assert.deepEqual(requests, [
    ["/api/v1/airframes/dns", "GET", undefined],
    ["/api/v1/airframes/dns", "PUT", { label: "roof", domains: [domains[2]] }],
    ["/api/v1/airframes/dns", "DELETE", undefined],
  ]);
});
