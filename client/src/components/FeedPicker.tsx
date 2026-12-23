import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import type { ReceiverStatus } from "@/lib/feedEvidence";
import { useAdsbNetworks, useUpdateAppConfig } from "@/hooks/useAirwavesApi";
import { appsApi, configApi, containersApi, feedRoutesApi, forwardingApi, isNotFound } from "@/lib/api";
import { applyChoices, choiceFor, mlatUpdate, needsKey, sameRoute, sourceLabels, type Choice } from "@/lib/feedRoutes";
import { requestReveal } from "@/lib/revealNetwork";
import { catalogPlanSizeLimit, readFeedPlan, reviewCatalogPlan, reviewFeedPlan, stationSummary, telemetrySnapshot, type FeedPlan } from "@/lib/feedPlan";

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
  return { choices, labels, routes, unavailable: routes.length - choices.length };
}

function StationExport() {
  const [monitor, setMonitor] = useState(false);
  const [preview, setPreview] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function prepare(withChecks = false) {
    setMonitor(withChecks);
    request.current?.abort();
    request.current = new AbortController();
    const { signal } = request.current;
    setChecking(true);
    setError(false);
    setPreview("");
    const start = Date.now();
    try {
      const [{ routes, choices }, containers, stats] = await Promise.all([
        inventory(signal), containersApi.list(),
        forwardingApi.getMessageStats(60, 60, signal).catch(() => undefined),
      ]);
      if (signal.aborted) return;
      const installed = new Set(containers.map(c => c.name.replaceAll("_", "-").replace(/^\/?airwaves-/, "")));
      const summary = stationSummary(installed, routes, choices, stats?.this_minute?.by_type?.adsb, Date.now() - start);
      if (!withChecks) {
        setPreview(JSON.stringify(summary, null, 2));
        return;
      }
      const [live, watch] = await Promise.all([
        summary.feeds["airplanes-live"] === "enabled" ? appsApi.airplanesLiveStatus().catch(() => undefined) : undefined,
        summary.feeds["plane-watch"] === "enabled" ? appsApi.planeWatchStatus().catch(() => undefined) : undefined,
      ]);
      if (!signal.aborted) {
        const snapshot = telemetrySnapshot(summary, stats?.this_minute?.by_type?.adsb, start, Date.now(), live, watch);
        setPreview(JSON.stringify(snapshot, null, 2));
      }
    } catch {
      if (!signal.aborted) setError(true);
    } finally {
      if (!signal.aborted) setChecking(false);
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([preview], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = monitor ? "station.json" : "airwaves-adsb-world.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <details className="rounded-lg border p-3 text-sm space-y-3">
      <summary className="cursor-pointer font-medium">Export a station summary for ADSB.world</summary>
      <p className="text-muted-foreground">
        Review a local snapshot of installed decoder apps, two feed settings and recent ADS-B activity.
        No station IDs, addresses, keys or timestamps are included. Nothing is uploaded.
      </p>
      <Button size="sm" variant="outline" disabled={checking} onClick={() => void prepare()}>
        {checking ? "Checking device…" : preview && !monitor ? "Refresh summary" : "Preview summary"}
      </Button>
      <p className="text-muted-foreground">For the station monitor, optionally check enabled networks through the manager.
        This separate file includes timestamps and this minute’s ADS-B count, which can include forwarded traffic.
        Airplanes.live checks the shared IP. Plane.Watch checks this feeder. No credentials are exported.</p>
      <Button size="sm" variant="outline" disabled={checking} onClick={() => void prepare(true)}>
        Check networks and preview monitor file
      </Button>
      {error && <p role="alert">Could not read this station. Refresh the Feeds page and try again.</p>}
      {preview && <>
        <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs">{preview}</pre>
        {monitor ? <p>Open this snapshot in the <a href="https://adsb.world/monitor/" target="_blank"
          rel="noopener noreferrer" className="underline">ADSB.world station monitor</a>. A connection alone cannot prove delivery.</p>
          : <><p>
          Installed apps may be idle. “Receiving” means the manager counted ADS-B messages this minute
          when checked, possibly forwarded. Feed settings cannot confirm delivery. Check each network separately.
        </p>
        <p>Save this file and open it in the ADSB.world feed planner. Refresh to include later changes.</p></>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={download}>Download {monitor ? "station.json" : "airwaves-adsb-world.json"}</Button>
          <Button size="sm" variant="outline" onClick={() => setPreview("")}>Clear summary</Button>
        </div>
      </>}
    </details>
  );
}

/** Scroll to and focus a network's card on the ADS-B tab once it has rendered. */
function revealWhenShown(id: string) {
  const until = Date.now() + 5000;
  const look = () => {
    const card = document.getElementById(id);
    if (card && card.offsetParent !== null) {
      card.scrollIntoView({ block: "start", behavior: "smooth" });
      card.focus({ preventScroll: true });
    } else if (Date.now() < until) {
      window.setTimeout(look, 100);
    }
  };
  look();
}

function FeedPlanImport({ data, installed, locked, onSelect }: {
  data?: Awaited<ReturnType<typeof inventory>>;
  installed: ReadonlySet<string>;
  locked: boolean;
  onSelect: (ids: string[]) => void;
}) {
  const [, setLocation] = useLocation();
  const [plan, setPlan] = useState<FeedPlan>();
  const [reading, setReading] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const catalog = useAdsbNetworks(plan?.version === 2);
  const rows = !data || !plan ? [] : plan.version === 1
    ? reviewFeedPlan(plan.networks, installed, data.routes, data.choices)
    : catalog.isSuccess ? reviewCatalogPlan(plan.networks, catalog.data.networks, data.routes) : [];
  const resumes = rows.flatMap(row => row.resume ? [row.resume.route.id] : []);

  async function load(file: File) {
    setPlan(undefined);
    setInvalid(false);
    setReading(true);
    try {
      if (file.size > catalogPlanSizeLimit) throw Error();
      setPlan(readFeedPlan(await file.text()));
    } catch {
      setInvalid(true);
    } finally {
      setReading(false);
    }
  }

  return (
    <details className="rounded-lg border p-3 text-sm space-y-3">
      <summary className="cursor-pointer font-medium">Import ADSB.world plan</summary>
      <p className="text-muted-foreground">
        Choose the Airwaves plan from ADSB.world to review networks on this device.
        The file stays in this tab. Importing it cannot start or change a feed.
      </p>
      <input type="file" aria-label="Choose Airwaves plan" accept=".json,application/json"
        className="w-full file:mr-3 file:rounded-md file:border file:px-3 file:py-1.5"
        disabled={reading || locked || !data}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void load(file);
        }} />
      {invalid && <p role="alert">Choose the separate Airwaves download from ADSB.world. The full station checklist cannot be imported.</p>}
      {locked && <p>Finish or cancel your pending changes before importing another plan.</p>}
      {plan && data && (
        <div className="space-y-3">
          {plan.version === 2 && catalog.isPending && <p role="status">Checking this station’s ADS-B catalog…</p>}
          {plan.version === 2 && catalog.isError && (
            <p role="alert">Could not load this station’s ADS-B catalog. Check the connection or update Airwaves OS.{" "}
              <button className="underline" disabled={catalog.isFetching} onClick={() => void catalog.refetch()}>Retry</button>
            </p>
          )}
          <ul aria-live="polite" className="space-y-2">
            {rows.map(row => (
              <li key={row.id} className="space-y-1 break-words">
                <strong>{row.resume ? label(row.resume, data.labels) : row.name}</strong>
                <p>{row.detail}</p>
                {row.setup && !locked && (
                  <a className="underline" href={"/feeds/adsb#setup-" + row.id} onClick={event => {
                    // Setup lives on the network's card in the ADS-B tab.
                    event.preventDefault();
                    requestReveal();
                    setLocation("/feeds/adsb");
                    revealWhenShown("setup-" + row.id);
                  }}>Review {row.name} setup</a>
                )}
              </li>
            ))}
          </ul>
          <p>Check the source, location sharing and MLAT settings before enabling a client.
            Verify recent reports with the network. A shared IP alone cannot identify this station.</p>
          <div className="flex flex-wrap gap-2">
            {!!resumes.length && <Button size="sm" disabled={locked}
              onClick={() => onSelect(resumes)}>Select paused routes for review ({resumes.length})</Button>}
            <Button size="sm" variant="outline" disabled={locked} onClick={() => setPlan(undefined)}>Clear plan</Button>
          </div>
        </div>
      )}
    </details>
  );
}

export default function FeedPicker({ revision = 0, receivers = {}, installed }: {
  revision?: number;
  receivers?: Record<string, ReceiverStatus | undefined>;
  installed: ReadonlySet<string>;
}) {
  const update = useUpdateAppConfig();
  const loaded = useRef(revision);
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

  // An install can complete while other routes have staged changes.
  useEffect(() => {
    if (loaded.current !== revision && !busy && !selected.length) {
      loaded.current = revision;
      refresh(n => n + 1);
    }
  }, [revision, busy, selected]);

  async function changeMlat(choice: Choice, before: ReceiverStatus) {
    const signal = controller.current?.signal;
    if (!signal || busy || selected.length) return;
    const enable = !before.mlat_enabled;
    const action = enable ? "Enable" : "Disable";
    const impact = choice.enabled ? "The client restarts, briefly interrupting ADS-B." : "The client stays paused.";
    if (!window.confirm(action + " MLAT for " + choice.network + "? " + impact +
      (enable ? " MLAT shares receiver timing, exact antenna position and altitude with this network." :
        " ADS-B sharing and its location settings stay configured."))) return;
    setBusy(true);
    setResults([]);
    const status = choice.owner === "plane-watch" ? appsApi.planeWatchStatus : appsApi.airplanesLiveStatus;
    try {
      const [latest, config, plan] = await Promise.all([
        status(), configApi.get(), feedRoutesApi.preview(choice.route.id, "pause", signal),
      ]);
      if (signal.aborted) return;
      const patch = mlatUpdate(choice, plan, config.apps, enable);
      if (!before.receiver_revision || latest.receiver_revision !== before.receiver_revision ||
          !patch || !latest.installed || latest.mlat_enabled !== before.mlat_enabled ||
          latest.state !== plan.current.container_state) {
        setResults([choice.network + " settings could not be verified. Check the client and manager version."]);
        return;
      }
      await update.mutateAsync({ ...patch, receiverRevision: before.receiver_revision });
      const after = await status();
      if (after.mlat_enabled !== enable || !after.installed) throw new Error();
      setResults([choice.network + " MLAT " + (enable ? "enabled." : "disabled.")]);
    } catch {
      if (!signal.aborted) setResults([choice.network +
        " MLAT change unconfirmed. Check the receiver clock and precise antenna location in Settings."]);
    } finally {
      void query.invalidateQueries({ queryKey: ["apps", choice.owner] });
      void query.invalidateQueries({ queryKey: ["location"] });
      if (!signal.aborted) {
        setBusy(false);
        refresh(n => n + 1);
      }
    }
  }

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
      <FeedPlanImport data={data} installed={installed} locked={busy || !!selected.length} onSelect={ids => {
        setResults([]);
        setSelected(ids);
      }} />
      {data && !busy && !selected.length && <StationExport />}
      {error || (!data && "Checking destinations…")}
      {data && !data.choices.length && <p>No compatible routes found. Set up a network below.</p>}
      {data?.choices.map(choice => {
        const { route, enabled } = choice;
        const receiver = route.adapter === "dedicated" ? receivers[choice.owner] : undefined;
        const unverifiedClock = route.source_app === "xng" && !receiver?.mlat_enabled;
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
            {receiver?.installed && typeof receiver.mlat_enabled === "boolean" && (
              <div className="ml-7 mt-2 flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" disabled={busy || !!selected.length || !receiver.receiver_revision || unverifiedClock ||
                  (!receiver.mlat_enabled && needsKey(choice))}
                  aria-label={(receiver.mlat_enabled ? "Disable" : "Enable") + " MLAT for " + choice.network}
                  onClick={() => void changeMlat(choice, receiver)}>
                  {receiver.mlat_enabled ? "Disable MLAT" : "Enable MLAT"}
                </Button>
                <span className="text-muted-foreground">{!receiver.receiver_revision
                  ? "Update the manager to change MLAT here."
                  : unverifiedClock
                  ? "XNG timing is unverified."
                  : "MLAT shares timing and exact antenna location."}</span>
              </div>
            )}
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
