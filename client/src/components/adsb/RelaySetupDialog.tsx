import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, Loader2, MapPin, Search } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useAppSources, useConfig, useInstallApp, useOptionalSources, useUpdateAppConfig } from "@/hooks/useAirwavesApi";
import { Section, SourcePicker, useStationLocation } from "@/components/planewatch/PlaneWatchParts";
import {
  initialChoice,
  isXngSource,
  optionalChoice,
  optionalSourceEnv,
  optionalSourceProblem,
  recordedEnv,
  sourceEnv,
  sourceProblem,
  type SourceChoice,
} from "@/components/planewatch/planeWatchModel";
import { adsbNetworksApi, type AdsbNetwork, type AdsbNetworksOverview, type RegisteredStation } from "@/lib/api";
import {
  RELAY_APP,
  feederIdProblem,
  relayEnv,
  relaySelection,
  savedStationPort,
  selectionProblems,
  toggle,
  validStationReply,
  type RelaySelection,
} from "@/lib/adsbNetworks";
import { cn } from "@/lib/utils";

const DISCARD_STATION = "Discard unsaved station settings? You will need your private key to restore this station.";

/**
 * Pick the networks the ADS-B Networks Feeder sends to, MLAT for each, and
 * (when it isn't installed yet) where its ADS-B comes from. Saving installs
 * the feeder or re-creates it with the new list.
 */
export default function RelaySetupDialog({
  open,
  onOpenChange,
  overview,
  preselect,
  active = true,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** False while the dialog's Feeds tab is hidden: it closes then, unless a save is running or failed. */
  active?: boolean;
  overview: AdsbNetworksOverview;
  preselect?: string;
}) {
  const { toast } = useToast();
  const installed = overview.relay.installed;
  const config = useConfig();
  const sources = useAppSources(RELAY_APP, open);
  const req = sources.data?.[0];
  // UAT (978 MHz) is optional. Managers without it list none, and nothing about it is saved.
  const uatReq = useOptionalSources(RELAY_APP, open).data?.find((r) => r.kind === "uat");
  const location = useStationLocation(open);
  const install = useInstallApp();
  const update = useUpdateAppConfig();
  const busy = install.isPending || update.isPending;
  // A registration on its way: the key it returns is shown only in this
  // dialog, so the dialog stays open until it arrives.
  const [registering, setRegistering] = useState(false);
  // Only a newly issued key can be backed up. Never derive this state from saved settings.
  const [newKey, setNewKey] = useState("");
  const locked = busy || registering || !!newKey;
  // A new or looked-up key stays unsaved until the owner saves or dismisses
  // the dialog, even when another tab is active or they choose Use another key.
  const [unsavedStation, setUnsavedStation] = useState(false);
  useEffect(() => {
    if (!open || (!registering && !unsavedStation)) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [open, registering, unsavedStation]);
  // Browser Back changes the route without a beforeunload and would take the
  // dialog, and a key only it holds, away. Keep an extra history entry while
  // a station is unsaved: Back asks first, and waits while a key is on its way
  // or shown.
  const guarded = open && (registering || unsavedStation || !!newKey);
  const guard = useRef({ locked, unsavedStation });
  guard.current = { locked, unsavedStation };
  useEffect(() => {
    if (!guarded) return;
    const mark = { airwavesRelayGuard: true };
    window.history.pushState(mark, "", window.location.href);
    const onBack = () => {
      const { locked, unsavedStation } = guard.current;
      if (!locked && (!unsavedStation || window.confirm(DISCARD_STATION))) {
        window.removeEventListener("popstate", onBack);
        onOpenChange(false);
        window.history.back();
        return;
      }
      window.history.pushState(mark, "", window.location.href);
      if (locked) toast({ title: "Finish with the station key first", description: "Save the key somewhere safe, then continue." });
    };
    window.addEventListener("popstate", onBack);
    return () => {
      window.removeEventListener("popstate", onBack);
      if (window.history.state?.airwavesRelayGuard) window.history.back();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guarded]);

  function dismiss() {
    if (locked) return;
    if (unsavedStation && !window.confirm(DISCARD_STATION)) return;
    onOpenChange(false);
  }

  const relayNetworks = useMemo(
    () => overview.networks.filter((n) => n.feed === "relay").sort((a, b) => a.name.localeCompare(b.name)),
    [overview.networks],
  );
  // Networks that register the station: their keys are secret settings.
  const registered = useMemo(
    () => relayNetworks.filter((n) => n.feeder_id === "registered").map((n) => n.id),
    [relayNetworks],
  );

  const [sel, setSel] = useState<RelaySelection>({ networks: [], mlat: [], ids: {}, ports: {}, name: "" });
  const [choice, setChoice] = useState<SourceChoice | null>(null);
  const [changeSource, setChangeSource] = useState(false);
  // undefined: not touched, so the saved source stays.
  const [uatPick, setUatPick] = useState<SourceChoice | null | undefined>(undefined);
  const [savedEnv, setSavedEnv] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  // Feeds keeps a visited tab mounted. Close when the tab is left, but never
  // while a save is on its way, and keep a failed save's error in view.
  useEffect(() => {
    if (open && !active && !locked && !error && !unsavedStation) onOpenChange(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active, locked, error, unsavedStation]);

  const [ready, setReady] = useState(false);
  // The ADS-B source host in the settings this opening started from.
  const [savedHost, setSavedHost] = useState("");
  // When this opening asked for the feeder's settings (null while closed).
  const [openedAt, setOpenedAt] = useState<number | null>(null);

  // Start from what the feeder runs with now, once per opening. Wait for the
  // saved settings, installed or not: starting from an empty list would save
  // over the networks an installed feeder feeds, or the feeder IDs an earlier
  // install left in the settings. The settings query outlives the
  // dialog, so every opening reads them again and starts only from that read:
  // a copy kept from an earlier opening (or after a failed read) may be older
  // than what another session saved, and saving it would put the old lists
  // back.
  const readNow = (at: number) => openedAt !== null && !config.isFetching && at >= openedAt;
  const configLoaded = config.isSuccess && readNow(config.dataUpdatedAt);
  const configFailed = config.isError && readNow(config.errorUpdatedAt);
  useEffect(() => {
    if (!open) {
      setOpenedAt(null);
      setNewKey("");
      setSel(relaySelection({}));
      // A dismissed save error is not shown again on the next opening.
      setError("");
      setUnsavedStation(false);
      return;
    }
    setOpenedAt(Date.now());
    void config.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!open) {
      setReady(false);
      return;
    }
    if (ready || !configLoaded) return;
    const env = recordedEnv(config.data?.apps, RELAY_APP);
    setSel(relaySelection(env, relayNetworks.find((n) => n.id === preselect), registered));
    setSavedHost(env[req?.host_key ?? "BEASTHOST"]?.trim() ?? "");
    setSavedEnv(env);
    setUatPick(undefined);
    setChoice(null);
    setChangeSource(!installed);
    setQuery("");
    setError("");
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ready, configLoaded]);

  useEffect(() => {
    if (open && req && !choice) setChoice(initialChoice(req));
  }, [open, req, choice]);

  // The source picked counts only when saving a new source; otherwise the
  // feeder keeps the one it runs with: the host in the settings this opening
  // started from (kept with the choices, so a later background read doesn't
  // change it), else what the device's source list or the last sample says.
  // The host key is the catalog's (BEASTHOST), so a source list from an
  // earlier opening, or none yet, doesn't change which saved value is read.
  const kept: { host?: string; app_id?: string } | undefined = savedHost
    ? { host: savedHost }
    : (req?.current ?? overview.relay.source ?? undefined);
  const keptXng = kept?.app_id === "xng" || (!!kept?.host && isXngSource({ kind: "custom", host: kept.host, port: "" }));
  const xng = changeSource ? isXngSource(choice) : keptXng;
  const uatChoice = uatPick !== undefined ? uatPick : uatReq ? optionalChoice(uatReq, savedEnv) : null;
  // An untouched source that is down now doesn't block other changes here;
  // the manager has the last word on saving.
  const uatProblem = uatReq && uatPick !== undefined ? optionalSourceProblem(uatReq, uatPick) : null;
  const mlatProblems = location.data?.mlat.problems ?? overview.relay.mlat_problems;
  // xng's Beast can't be used for MLAT: keep the switches as chosen (in case the
  // source changes back) but save without MLAT.
  const effective: RelaySelection = xng ? { ...sel, mlat: [] } : sel;
  const droppedMlat = xng ? sel.mlat.filter((id) => sel.networks.includes(id)).length : 0;
  const wantsMlat = effective.mlat.length > 0;
  const problems = !ready
    ? configFailed
      ? ["Could not read the feeder's current settings."]
      : []
    : [
        ...selectionProblems(effective, overview.networks),
        ...(changeSource
          ? [!req && sources.isError ? "Couldn't check the ADS-B sources on this device." : sourceProblem(req, choice)].filter(
              (p): p is string => !!p,
            )
          : []),
        ...(uatProblem ? [`UAT source: ${uatProblem}`] : []),
        ...(wantsMlat && mlatProblems.length ? ["MLAT needs the antenna's exact position. " + mlatProblems.join(" ")] : []),
      ];

  const shown = relayNetworks.filter((n) => {
    const q = query.trim().toLowerCase();
    return !q || [n.name, n.region, n.summary].some((s) => s.toLowerCase().includes(q));
  });

  const set = (patch: Partial<RelaySelection>) => setSel((s) => ({ ...s, ...patch }));

  async function save() {
    if (!ready || problems.length || locked) return;
    setError("");
    const env = {
      ...(changeSource && req && choice ? sourceEnv(req, choice) : {}),
      ...(uatReq && uatPick !== undefined ? optionalSourceEnv(uatReq, uatPick) : {}),
      ...relayEnv(effective, registered),
    };
    try {
      if (installed) await update.mutateAsync({ appId: RELAY_APP, env });
      else await install.mutateAsync({ appId: RELAY_APP, env });
      toast({
        title: installed ? "Networks updated" : "ADS-B Networks Feeder installed",
        description: `Feeding ${sel.networks.length} network${sel.networks.length === 1 ? "" : "s"}. Connections show up within a minute.`,
      });
      onOpenChange(false);
    } catch (e) {
      setError(!sel.ids.aussieadsb && e instanceof Error ? e.message : "Could not save. Check My apps and try again.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) dismiss(); }}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{installed ? "Choose networks" : "Feed ADS-B networks"}</DialogTitle>
          <DialogDescription>
            One feeder sends a copy of your ADS-B to every network you pick. Most need no account; the ones that
            ask for a feeder ID from their site say so below.
          </DialogDescription>
        </DialogHeader>

        {newKey ? (
          <StationBackup stationKey={newKey} onDone={() => setNewKey("")} />
        ) : !ready ? (
          <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-muted-foreground">
            {configFailed ? (
              <Button variant="outline" size="sm" onClick={() => void config.refetch()}>
                Try again
              </Button>
            ) : (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Reading the feeder's settings…
              </>
            )}
          </div>
        ) : (
          <fieldset disabled={locked} className="min-w-0 max-h-[64vh] space-y-8 overflow-y-auto pr-1">
            <Section
              title="Networks"
              description="Each network decides what it does with your data. Read the line under its name before you add it."
            >
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-48 flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    className="pl-8"
                    placeholder="Search networks or regions"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <Badge variant="secondary">{sel.networks.length} chosen</Badge>
                <Button variant="ghost" size="sm" disabled={locked} onClick={() => set({ networks: [], mlat: [] })}>
                  Clear
                </Button>
              </div>
              <div className="divide-y rounded-xl border">
                {shown.map((n) => (
                  <NetworkRow
                    key={n.id}
                    network={n}
                    sel={sel}
                    mlatBlocked={xng}
                    locked={locked}
                    onToggle={(on) =>
                      set({ networks: toggle(sel.networks, n.id, on), mlat: on ? sel.mlat : toggle(sel.mlat, n.id, false) })
                    }
                    onMlat={(on) => set({ mlat: toggle(sel.mlat, n.id, on) })}
                    onId={(v) => set({ ids: { ...sel.ids, [n.id]: v } })}
                    onRegistering={setRegistering}
                    onStation={(st, created) => {
                      setUnsavedStation(true);
                      if (created) setNewKey(st.key);
                      setSel((s) => ({
                        ...s,
                        ids: { ...s.ids, [n.id]: st.key },
                        ports: { ...s.ports, [n.id]: String(st.port) },
                      }));
                    }}
                  />
                ))}
                {shown.length === 0 && <p className="p-4 text-sm text-muted-foreground">No network matches.</p>}
              </div>
            </Section>

            <Section
              title="MLAT"
              description="With MLAT on, networks work out where aircraft without ADS-B positions are by comparing when several receivers heard them. It needs your antenna's exact position and sends it to those networks."
            >
              {xng ? (
                <p className="text-sm text-muted-foreground">
                  xng's Beast output can't be timed precisely enough for MLAT. Feeding works without it.
                  {droppedMlat > 0 &&
                    ` MLAT will be off for the ${droppedMlat === 1 ? "network" : `${droppedMlat} networks`} that had it on.`}
                </p>
              ) : mlatProblems.length > 0 ? (
                <div className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    {mlatProblems.join(" ")}{" "}
                    <Link href="/settings" className="underline">
                      Set the station location
                    </Link>
                  </span>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Turn MLAT on for each network above.</p>
              )}
              <div className="max-w-sm space-y-1.5">
                <Label htmlFor="relay-name">Feeder name (optional)</Label>
                <Input
                  id="relay-name"
                  value={sel.name}
                  placeholder="Leave blank for an anonymous name"
                  autoComplete="off"
                  onChange={(e) => set({ name: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  Some networks show it on their MLAT maps. Letters, digits, dashes and underscores.
                </p>
              </div>
            </Section>

            <Section
              title="ADS-B source"
              description={
                installed && !changeSource
                  ? `Using ${overview.relay.source ? `${overview.relay.source.host}:${overview.relay.source.port}` : "the source you picked"}.`
                  : "Where the feeder takes its ADS-B from."
              }
            >
              {installed && !changeSource ? (
                <Button variant="outline" size="sm" onClick={() => setChangeSource(true)}>
                  Change source
                </Button>
              ) : req ? (
                <SourcePicker req={req} choice={choice} onChange={setChoice} />
              ) : sources.isError ? (
                <div className="flex flex-wrap items-center gap-3 text-sm text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>The list of sources didn't load.</span>
                  <Button variant="outline" size="sm" disabled={sources.isFetching} onClick={() => void sources.refetch()}>
                    Try again
                  </Button>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Checking the ADS-B sources on this device…
                </p>
              )}
            </Section>

            {uatReq && (
              <Section
                title="UAT source (optional)"
                description="In the United States many light aircraft send their position on 978 MHz (UAT) instead of 1090 MHz. dump978 or xng hears them with a radio set to it. What it hears goes to every network picked above."
              >
                <SourcePicker req={uatReq} choice={uatChoice} onChange={setUatPick} onNone={() => setUatPick(null)} />
              </Section>
            )}
          </fieldset>
        )}

        {!newKey && (problems.length > 0 || error) && (
          <div className="space-y-1 text-sm text-amber-700 dark:text-amber-300" role="alert">
            {[...problems, ...(error ? [error] : [])].map((p) => (
              <p key={p} className="flex gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {p}
              </p>
            ))}
          </div>
        )}
        {!newKey && <DialogFooter>
          <Button variant="outline" disabled={locked} onClick={dismiss}>
            Cancel
          </Button>
          <Button disabled={!ready || locked || problems.length > 0} onClick={save}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {installed ? "Save networks" : "Install and start feeding"}
          </Button>
        </DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

function NetworkRow({
  network: n,
  sel,
  mlatBlocked,
  locked,
  onToggle,
  onMlat,
  onId,
  onStation,
  onRegistering,
}: {
  network: AdsbNetwork;
  sel: RelaySelection;
  mlatBlocked: boolean;
  /** A save or a registration is on its way. */
  locked: boolean;
  onToggle: (on: boolean) => void;
  onMlat: (on: boolean) => void;
  onId: (v: string) => void;
  onStation: (station: RegisteredStation, created: boolean) => void;
  onRegistering: (pending: boolean) => void;
}) {
  const on = sel.networks.includes(n.id);
  const id = `relay-${n.id}`;
  return (
    <div className={cn("flex flex-col gap-3 p-4 sm:flex-row sm:items-start", on && "bg-primary/5")}>
      <Checkbox id={id} checked={on} disabled={locked} onCheckedChange={(v) => onToggle(v === true)} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium">{n.name}</span>
          <span className="text-xs text-muted-foreground">{n.region}</span>
          {n.operator === "commercial" && (
            <Badge variant="outline" className="font-normal">
              Commercial
            </Badge>
          )}
        </label>
        <p className="mt-1 text-sm text-muted-foreground">{n.data_use}</p>
        {on && n.feeder_id === "registered" && (
          <RegisterStation
            network={n}
            port={savedStationPort(sel.ids[n.id], sel.ports[n.id])}
            locked={locked}
            mlat={!!n.mlat && !mlatBlocked && sel.mlat.includes(n.id)}
            onStation={onStation}
            onPending={onRegistering}
          />
        )}
        {on && (n.feeder_id === "from_site" || n.feeder_id === "site_optional") && (
          <div className="mt-3 max-w-sm space-y-1.5">
            <Label htmlFor={`${id}-fid`}>
              {n.feeder_id_format === "uuid" ? "Receiver UUID" : "Feeder ID"} for {n.name}
              {n.feeder_id === "site_optional" && <span className="font-normal text-muted-foreground"> (optional)</span>}
            </Label>
            <Input
              id={`${id}-fid`}
              aria-describedby={`${id}-instructions`}
              value={sel.ids[n.id] ?? ""}
              autoComplete="off"
              spellCheck={false}
              placeholder={n.feeder_id_format === "uuid" ? "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" : "Paste the feeder ID"}
              onChange={(e) => onId(e.target.value)}
            />
            <p id={`${id}-instructions`} className="text-xs text-muted-foreground">
              {n.feeder_id === "site_optional" && !sel.ids[n.id]?.trim() && "Leave blank to generate an ID. "}
              {n.claim_note ?? `Add your station on the ${n.name} website first.`}{" "}
              <a href={n.signup_url ?? n.claim_url ?? n.check_url ?? n.website} target="_blank" rel="noreferrer noopener" className="underline">
                Open {n.name}
              </a>
            </p>
          </div>
        )}
      </div>
      {n.mlat ? (
        <label className={cn("flex shrink-0 items-center gap-2 text-sm", (!on || mlatBlocked) && "opacity-50")}>
          <Switch
            checked={on && !mlatBlocked && sel.mlat.includes(n.id)}
            disabled={locked || !on || mlatBlocked}
            onCheckedChange={onMlat}
          />
          MLAT
        </label>
      ) : (
        <span className="shrink-0 text-xs text-muted-foreground">No MLAT</span>
      )}
    </div>
  );
}

/** Keep a fresh key available outside the filterable network list until acknowledged. */
function StationBackup({ stationKey, onDone }: { stationKey: string; onDone: () => void }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="space-y-3 rounded-lg border p-4 text-sm">
      <h3 className="font-semibold">Save your new AussieADSB key</h3>
      <p>Store this private key in a password manager. This is the only time you can view it here.
        You still need to save the network settings to start feeding.</p>
      {visible && <code className="block select-all break-all">{stationKey}</code>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => setVisible(!visible)}>{visible ? "Hide key" : "Show new key"}</Button>
        <Button size="sm" onClick={onDone}>I saved my key</Button>
      </div>
    </div>
  );
}

function RegisterStation({
  network: n,
  mlat,
  port,
  locked,
  onStation,
  onPending,
}: {
  network: AdsbNetwork;
  mlat: boolean;
  port?: string;
  locked: boolean;
  onStation: (station: RegisteredStation, created: boolean) => void;
  /** Keeps the dialog open while a registration is on its way. */
  onPending: (pending: boolean) => void;
}) {
  const id = `relay-${n.id}`;
  const [mode, setMode] = useState<"register" | "key">("register");
  const [details, setDetails] = useState({ suburb: "", postcode: "", name: "", email: "" });
  const [key, setKey] = useState("");
  const [pending, setPending] = useState(false);
  // Two quick clicks both see pending false before the next render; the ref
  // lets only the first one through, so the dialog's lock ends with it.
  const inFlight = useRef(false);
  const [problem, setProblem] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [consent, setConsent] = useState(false);
  useEffect(() => setConsent(false), [mlat, mode, replacing]);
  const filled = details.suburb.trim() && /^\d{4}$/.test(details.postcode.trim()) &&
    details.name.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim());
  const ready = consent && (mode === "register" ? !!filled : !feederIdProblem(key));

  async function run() {
    if (locked || !ready || inFlight.current || n.id !== "aussieadsb") return;
    inFlight.current = true;
    setPending(true);
    onPending(true);
    setConsent(false);
    setProblem("");
    try {
      const created = mode === "register";
      const st = created
        ? await adsbNetworksApi.registerAussieAdsb({ ...details, mlat, consent: true })
        : await adsbNetworksApi.lookupAussieAdsb(key.trim(), true);
      if (!validStationReply(st, created ? undefined : key.trim())) throw Error();
      setKey("");
      setDetails({ suburb: "", postcode: "", name: "", email: "" });
      setReplacing(false);
      onStation(st, created);
    } catch {
      // A failed response can contain user input or a private token. Registration
      // may have completed remotely even when its response didn't arrive.
      setProblem(mode === "register"
        ? "Registration could not be confirmed. Check with AussieADSB before registering again to avoid a duplicate."
        : "Could not confirm this key. Check the key and your station’s connection.");
    } finally {
      inFlight.current = false;
      setPending(false);
      onPending(false);
    }
  }

  if (n.id !== "aussieadsb") return <p>This version cannot register with {n.name} yet.</p>;

  if (!replacing && port) {
    return (
      <div className="mt-3 max-w-md space-y-1.5 rounded-lg border bg-background/60 p-3 text-sm">
        <p>Station key configured for port {port}.</p>
        <p className="text-xs text-muted-foreground">
          Your station key stays hidden here. The feeder and status checks send it to AussieADSB over an unencrypted connection.
        </p>
        <Button variant="link" size="sm" className="h-auto p-0" disabled={locked} onClick={() => { setMode("key"); setReplacing(true); }}>
          Use another key
        </Button>
      </div>
    );
  }

  const field = (k: keyof typeof details, label: string, extra: Record<string, string> = {}) => (
    <div className="space-y-1">
      <Label htmlFor={`${id}-${k}`} className="text-xs">
        {label}
      </Label>
      <Input
        id={`${id}-${k}`}
        value={details[k]}
        disabled={pending || locked}
        onChange={(e) => { setConsent(false); setDetails((d) => ({ ...d, [k]: e.target.value })); }}
        {...extra}
      />
    </div>
  );

  return (
    <div className="mt-3 max-w-md space-y-3 rounded-lg border bg-background/60 p-3">
      {port ? (
        <Button variant="link" size="sm" onClick={() => { setKey(""); setProblem(""); setReplacing(false); }}>Keep current key</Button>
      ) : <div className="flex flex-wrap gap-1">
        <Button size="sm" variant={mode === "register" ? "secondary" : "ghost"} onClick={() => setMode("register")}>
          Register this station
        </Button>
        <Button size="sm" variant={mode === "key" ? "secondary" : "ghost"} onClick={() => setMode("key")}>
          I have a key
        </Button>
      </div>}
      {mode === "register" ? (
        <>
          <div className="grid gap-2 sm:grid-cols-[1fr_7rem]">
            {field("suburb", "Suburb of the antenna", { autoComplete: "address-level2", maxLength: "60" })}
            {field("postcode", "Postcode", { inputMode: "numeric", maxLength: "4", autoComplete: "postal-code" })}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {field("name", "Your name", { autoComplete: "name", maxLength: "80" })}
            {field("email", "Email", { type: "email", autoComplete: "email", maxLength: "120" })}
          </div>
          <p className="text-xs text-muted-foreground">
            Registration sends your name, email, antenna suburb and postcode, device MAC address,
            Airwaves OS version, local source port and MLAT preference ({mlat ? "on" : "off"}) to AussieADSB.
            AussieADSB names your station after its suburb. MLAT shares your exact antenna location when feeding.
          </p>
        </>
      ) : (
        <>
          <div className="space-y-1">
            <Label htmlFor={`${id}-key`} className="text-xs">
              {n.name} key
            </Label>
            <Input
              id={`${id}-key`}
              type="password"
              maxLength={64}
              value={key}
              disabled={pending || locked}
              autoComplete="off"
              spellCheck={false}
              placeholder="The key it gave you when you registered"
              onChange={(e) => { setConsent(false); setKey(e.target.value); }}
            />
          </div>
          {key && feederIdProblem(key) && <p className="text-xs">{feederIdProblem(key)}</p>}
        </>
      )}
      <p className="text-xs">
        The connection to AussieADSB is unencrypted. Others on the network path could read or change these details.
        Lookup and status checks send your private key and Airwaves OS version. The feeder sends the key with your data.
      </p>
      <label className="flex items-start gap-2 text-sm">
        <Checkbox checked={consent} disabled={pending || locked} onCheckedChange={(v) => setConsent(v === true)} />
        I agree to send {mode === "register" ? "these registration details" : "my station key"} to AussieADSB over this connection.
      </label>
      <Button size="sm" disabled={!ready || pending || locked} onClick={() => void run()}>
        {pending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
        {mode === "register" ? "Register with AussieADSB" : "Look up the station"}
      </Button>
      {problem && (
        <p className="flex gap-2 text-xs text-amber-700 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {problem}
        </p>
      )}
    </div>
  );
}
