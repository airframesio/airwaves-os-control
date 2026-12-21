import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { feedRoutesApi, isNotFound } from "@/lib/api";
import { applyChoices, choiceFor, needsKey, sameRoute, sourceLabels, type Choice } from "@/lib/feedRoutes";

function label({ route, owner, network }: Choice, labels: Map<string, string>) {
  const source = route.sources.map(id => labels.get(id) ?? id).join(", ");
  return route.data_class.toUpperCase().replace(/^ADSB$/, "ADS-B") + " → " + network +
    " · " + owner + " · source " + source;
}

async function inventory(signal: AbortSignal) {
  const routes = (await feedRoutesApi.list(signal)).filter(r => !r.saved_only && r.destination !== "ultrafeeder");
  const rows = await Promise.all(routes.map(async route => {
    if (route.adapter !== "dedicated") return choiceFor(route);
    try {
      const detail = await feedRoutesApi.inspect(route.id, signal);
      if (sameRoute(route, detail.route)) return choiceFor(detail.route, detail.container_state);
    } catch {
      // A single unavailable client must not hide other networks.
    }
  }));
  const choices = rows.filter((row): row is Choice => !!row);
  const labels = sourceLabels(choices);
  choices
    .sort((a, b) => a.network.localeCompare(b.network) || label(a, labels).localeCompare(label(b, labels)));
  return { choices, labels, unavailable: routes.length - choices.length };
}

export default function FeedPicker() {
  const query = useQueryClient();
  const controller = useRef<AbortController | null>(null);
  const [generation, refresh] = useState(0);
  const [data, setData] = useState<Awaited<ReturnType<typeof inventory>>>();
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<string[]>([]);

  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    setData(undefined);
    setSelected([]);
    setError("");
    inventory(request.signal).then(next => {
      if (!request.signal.aborted) setData(next);
    }).catch(err => {
      if (!request.signal.aborted) setError(isNotFound(err)
        ? "Update the manager to change destinations here. App settings are still available."
        : "Could not check destinations. Refresh to try again.");
    });
    return () => request.abort();
  }, [generation]);

  async function apply() {
    const signal = controller.current?.signal;
    if (!signal || !data || busy) return;
    setBusy(true);
    setResults([]);
    await applyChoices(data.choices.filter(c => selected.includes(c.route.id)), feedRoutesApi, signal,
      (choice, result) => setResults(prev => [...prev, label(choice, data.labels) + " — " + result]));
    for (const key of ["containers", "apps", "config", "xng"]) {
      void query.invalidateQueries({ queryKey: [key] });
    }
    if (!signal.aborted) {
      setBusy(false);
      refresh(n => n + 1);
    }
  }

  return (
    <section aria-label="Sharing destinations" className="rounded-xl border bg-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Sharing destinations</h2>
        <Button size="sm" variant="outline" disabled={busy || !!selected.length || (!data && !error)}
          onClick={() => { setResults([]); refresh(n => n + 1); }}>Refresh</Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Checked routes are configured to share or have a running client. Check connections below for activity.
      </p>
      {error || (!data && "Checking destinations…")}
      {data && !data.choices.length && <p>No compatible routes found. Set up a network below.</p>}
      {data?.choices.map(choice => {
        const { route, enabled } = choice;
        const changed = selected.includes(route.id);
        const blocked = !enabled && (!!route.issues.length || needsKey(choice));
        return (
          <div key={route.id} className="border-t pt-3 text-sm">
            <label className="flex gap-3">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary"
                checked={changed ? !enabled : enabled} disabled={busy || blocked}
                onChange={() => {
                  setResults([]);
                  setSelected(ids => changed ? ids.filter(id => id !== route.id) : [...ids, route.id]);
                }} />
              <span className="grid min-w-0 gap-1 break-words">
                <strong>{label(choice, data.labels)}</strong>
                <span className="text-muted-foreground">{choice.impact}</span>
                {!!route.issues.length && <span>Check for duplicate feeds or loops in My apps before resuming.</span>}
                {changed && <span className="font-medium text-primary">{enabled ? "Will pause" : "Will resume"}</span>}
              </span>
            </label>
            {needsKey(choice) && <Link className="ml-7 underline" href="/plane-watch">Enter key</Link>}
          </div>
        );
      })}
      {!!selected.length && <div className="flex gap-2">
        <Button disabled={busy} onClick={apply}>{busy ? "Applying…" : "Apply changes (" + selected.length + ")"}</Button>
        <Button variant="outline" disabled={busy} onClick={() => setSelected([])}>Cancel</Button>
      </div>}
      <ul role="status" className="text-sm space-y-1 break-all">{results.map((result, i) => <li key={i}>{result}</li>)}</ul>
      <details className="text-sm">
        <summary className="cursor-pointer">Setup requirements and advanced outputs{data?.unavailable ? " (" + data.unavailable + " unavailable)" : ""}</summary>
        <p className="mt-2">For Airframes, configure a station and radio modes in XNG. ADS-B clients need a Beast source.
          Plane.Watch also needs a key. Use the network links below for setup.</p>
        <p>Manage custom endpoints, separate audio consent and unavailable clients in <Link className="underline" href="/apps">My apps</Link>.</p>
      </details>
    </section>
  );
}
