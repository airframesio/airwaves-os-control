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
import { useAppSources, useConfig, useInstallApp, useUpdateAppConfig } from "@/hooks/useAirwavesApi";
import { Section, SourcePicker, useStationLocation } from "@/components/planewatch/PlaneWatchParts";
import {
  initialChoice,
  isXngSource,
  recordedEnv,
  sourceEnv,
  sourceProblem,
  type SourceChoice,
} from "@/components/planewatch/planeWatchModel";
import { adsbNetworksApi, type AdsbNetwork, type AdsbNetworksOverview, type RegisteredStation } from "@/lib/api";
import {
  REDACTED,
  RELAY_APP,
  relayEnv,
  relaySelection,
  selectionProblems,
  toggle,
  type RelaySelection,
} from "@/lib/adsbNetworks";
import { cn } from "@/lib/utils";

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
  const location = useStationLocation(open);
  const install = useInstallApp();
  const update = useUpdateAppConfig();
  const busy = install.isPending || update.isPending;
  // A registration on its way: the key it returns is shown only in this
  // dialog, so the dialog stays open until it arrives.
  const [registering, setRegistering] = useState(false);
  const locked = busy || registering;
  // Once a registration or lookup has answered in this opening, its key isn't
  // saved anywhere but this dialog: like a failed save's error, that keeps the
  // dialog open when the Feeds tab is left, until it is saved or closed (also
  // after "Use another key", which brings the form back).
  const [unsavedStation, setUnsavedStation] = useState(false);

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
      setError(e instanceof Error ? e.message : "Could not save. Check My apps and try again.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !locked && onOpenChange(v)}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{installed ? "Choose networks" : "Feed ADS-B networks"}</DialogTitle>
          <DialogDescription>
            One feeder sends a copy of your ADS-B to every network you pick. Most need no account; the ones that
            ask for a feeder ID from their site say so below.
          </DialogDescription>
        </DialogHeader>

        {!ready ? (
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
          <div className="max-h-[64vh] space-y-8 overflow-y-auto pr-1">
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
                    onStation={(st) => {
                      if (st) setUnsavedStation(true);
                      setSel((s) => {
                        const ids = { ...s.ids };
                        const ports = { ...s.ports };
                        if (st) {
                          ids[n.id] = st.key;
                          ports[n.id] = String(st.port);
                        } else {
                          delete ids[n.id];
                          delete ports[n.id];
                        }
                        return { ...s, ids, ports };
                      });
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
          </div>
        )}

        {(problems.length > 0 || error) && (
          <div className="space-y-1 text-sm text-amber-700 dark:text-amber-300" role="alert">
            {[...problems, ...(error ? [error] : [])].map((p) => (
              <p key={p} className="flex gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {p}
              </p>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={locked} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!ready || locked || problems.length > 0} onClick={save}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {installed ? "Save networks" : "Install and start feeding"}
          </Button>
        </DialogFooter>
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
  onStation: (station: RegisteredStation | null) => void;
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
            stationKey={sel.ids[n.id] ?? ""}
            port={sel.ports[n.id] ?? ""}
            locked={locked}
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
            disabled={!on || mlatBlocked}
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

/**
 * A network that registers each station and gives it a key and its own feed
 * port (AussieADSB): register here, or look up the key of a station
 * registered before.
 */
function RegisterStation({
  network: n,
  stationKey,
  port,
  locked,
  onStation,
  onPending,
}: {
  network: AdsbNetwork;
  stationKey: string;
  port: string;
  /**
   * A save or a registration is on its way in the dialog. A search can hide
   * this form during its own request and show a new one: the new form must
   * not start a second request, and nothing may replace a key while a save
   * that closes the dialog is running.
   */
  locked: boolean;
  onStation: (station: RegisteredStation | null) => void;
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
  const [registeredAs, setRegisteredAs] = useState("");
  const supported = n.id === "aussieadsb";

  async function run(call: () => Promise<RegisteredStation>) {
    if (inFlight.current || locked) return;
    inFlight.current = true;
    setPending(true);
    onPending(true);
    setProblem("");
    try {
      const st = await call();
      setRegisteredAs(st.name);
      onStation(st);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : `${n.name} couldn't be reached. Try again.`);
    } finally {
      inFlight.current = false;
      setPending(false);
      onPending(false);
    }
  }

  if (stationKey && port) {
    return (
      <div className="mt-3 max-w-md space-y-1.5 rounded-lg border bg-background/60 p-3 text-sm">
        <p>
          {registeredAs ? `Registered as ${registeredAs}. ` : "Registered. "}
          Feeds port {port}.
        </p>
        <p className="text-xs text-muted-foreground">
          {stationKey === REDACTED ? (
            // Saved keys are masked like other networks' keys.
            "The station's key is saved and kept hidden, like other networks' keys."
          ) : (
            <>
              Key <code className="break-all font-mono">{stationKey}</code>. Keep it: it brings the same station back
              if you set up again.{registeredAs && " Save networks to start feeding it."}
            </>
          )}
        </p>
        <Button variant="link" size="sm" className="h-auto p-0" disabled={locked} onClick={() => onStation(null)}>
          Use another key
        </Button>
      </div>
    );
  }

  const filled =
    details.suburb.trim() && /^\d{4}$/.test(details.postcode.trim()) && details.name.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim());
  const field = (k: keyof typeof details, label: string, extra: Record<string, string> = {}) => (
    <div className="space-y-1">
      <Label htmlFor={`${id}-${k}`} className="text-xs">
        {label}
      </Label>
      <Input
        id={`${id}-${k}`}
        value={details[k]}
        disabled={pending}
        onChange={(e) => setDetails((d) => ({ ...d, [k]: e.target.value }))}
        {...extra}
      />
    </div>
  );

  return (
    <div className="mt-3 max-w-md space-y-3 rounded-lg border bg-background/60 p-3">
      <div className="flex gap-1">
        <Button size="sm" variant={mode === "register" ? "secondary" : "ghost"} onClick={() => setMode("register")}>
          Register this station
        </Button>
        <Button size="sm" variant={mode === "key" ? "secondary" : "ghost"} onClick={() => setMode("key")}>
          I have a key
        </Button>
      </div>
      {!supported ? (
        <p className="text-xs text-muted-foreground">This version can't register with {n.name} yet.</p>
      ) : mode === "register" ? (
        <>
          <div className="grid gap-2 sm:grid-cols-[1fr_7rem]">
            {field("suburb", "Suburb of the antenna", { autoComplete: "address-level2" })}
            {field("postcode", "Postcode", { inputMode: "numeric", maxLength: "4", autoComplete: "postal-code" })}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {field("name", "Your name", { autoComplete: "name" })}
            {field("email", "Email", { type: "email", autoComplete: "email" })}
          </div>
          <p className="text-xs text-muted-foreground">
            These go to {n.name} only, not kept on this device. {n.name} names the station after the suburb.
          </p>
          <Button
            size="sm"
            disabled={!filled || pending || locked}
            onClick={() => void run(() => adsbNetworksApi.registerAussieAdsb(details))}
          >
            {pending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Register with {n.name}
          </Button>
        </>
      ) : (
        <>
          <div className="space-y-1">
            <Label htmlFor={`${id}-key`} className="text-xs">
              {n.name} key
            </Label>
            <Input
              id={`${id}-key`}
              value={key}
              disabled={pending}
              autoComplete="off"
              spellCheck={false}
              placeholder="The key it gave you when you registered"
              onChange={(e) => setKey(e.target.value)}
            />
          </div>
          <Button
            size="sm"
            disabled={!key.trim() || pending || locked}
            onClick={() => void run(() => adsbNetworksApi.lookupAussieAdsb(key.trim()))}
          >
            {pending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Look up the station
          </Button>
        </>
      )}
      {problem && (
        <p className="flex gap-2 text-xs text-amber-700 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {problem}
        </p>
      )}
    </div>
  );
}
