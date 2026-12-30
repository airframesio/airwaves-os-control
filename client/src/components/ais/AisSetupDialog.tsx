import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, ExternalLink, Loader2, Search } from "lucide-react";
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
import { useToast } from "@/hooks/use-toast";
import { useAisNetworks, useAppSources, useInstallApp, useUpdateAppConfig } from "@/hooks/useAirwavesApi";
import { Section, SourcePicker } from "@/components/planewatch/PlaneWatchParts";
import {
  initialChoice,
  isXngSource,
  sourceEnv,
  sourceProblem,
  type SourceChoice,
} from "@/components/planewatch/planeWatchModel";
import type { AisNetwork, AisNetworksOverview } from "@/lib/api";
import {
  RELAY_APP,
  XNG_FED,
  aisEnv,
  aisSelection,
  envKey,
  hasSavedSecret,
  isSecret,
  selectionProblems,
  toggle,
  transportLabel,
  type AisSelection,
} from "@/lib/aisNetworks";
import { cn } from "@/lib/utils";

/**
 * Pick the networks the AIS Networks Feeder sends to, each network's port,
 * station or key, and (when it isn't installed yet) where its AIS comes from.
 * Saving installs the feeder or re-creates it with the new settings.
 */
export default function AisSetupDialog({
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
  overview: AisNetworksOverview;
  preselect?: string;
}) {
  const { toast } = useToast();
  const sources = useAppSources(RELAY_APP, open);
  const req = sources.data?.[0];
  const install = useInstallApp();
  const update = useUpdateAppConfig();
  const busy = install.isPending || update.isPending;

  const [sel, setSel] = useState<AisSelection>({ networks: [], values: {}, forget: [] });
  const [choice, setChoice] = useState<SourceChoice | null>(null);
  const [changeSource, setChangeSource] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  // Feeds keeps a visited tab mounted. Close when the tab is left, but never
  // while a save is on its way, and keep a failed save's error in view.
  useEffect(() => {
    if (open && !active && !busy && !error) onOpenChange(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active, busy, error]);
  const [ready, setReady] = useState(false);

  // Start from what the feeder runs with now. The page may still show a copy
  // kept from before a failed read, and saving from that could undo changes
  // made since, so read the list again on each opening and start only from
  // that answer.
  const live = useAisNetworks(open);
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  useEffect(() => {
    if (!open) {
      setOpenedAt(null);
      setReady(false);
      // A dismissed save error is not shown again on the next opening.
      setError("");
      return;
    }
    setOpenedAt(Date.now());
    void live.refetch();
    void sources.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const fresh =
    openedAt !== null && !live.isFetching && live.isSuccess && !!live.data && live.dataUpdatedAt >= openedAt;
  const readFailed =
    openedAt !== null && !live.isFetching && live.isError && live.errorUpdatedAt >= openedAt;
  // Once ready, go by that answer rather than the page's copy.
  const base = ready && live.data ? live.data : overview;
  const installed = base.relay.installed;
  const networks = useMemo(
    () => [...base.networks].sort((a, b) => a.name.localeCompare(b.name)),
    [base.networks],
  );

  useEffect(() => {
    if (!open || !fresh || ready || !live.data) return;
    const now = live.data;
    const current = aisSelection(now.networks);
    if (!now.relay.installed && current.networks.length === 0) {
      // A first setup starts with the hub, which needs nothing.
      current.networks = now.networks.some((n) => n.id === "aiscatcher") ? ["aiscatcher"] : [];
    }
    if (preselect && !current.networks.includes(preselect)) current.networks = [...current.networks, preselect];
    setSel(current);
    setChoice(null);
    setChangeSource(!now.relay.installed);
    setQuery("");
    setError("");
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fresh, ready]);

  // The source to start from, also only from an answer read since opening:
  // an older one may name a source the feeder no longer uses.
  const sourcesFresh = openedAt !== null && !!sources.data && sources.dataUpdatedAt >= openedAt;
  const sourcesFailed = !sourcesFresh && sources.isError && !sources.isFetching;
  // A read that came back with nothing usable is an answer too, not a wait.
  const sourceNote = sourcesFailed
    ? "Could not read the AIS sources on this device."
    : sourcesFresh && !req
      ? "This device listed no AIS source for the feeder."
      : null;
  useEffect(() => {
    if (open && ready && sourcesFresh && req && !choice) setChoice(initialChoice(req));
  }, [open, ready, sourcesFresh, req, choice]);
  // A feeder that is gone by a later read installs again, which needs a source.
  useEffect(() => {
    if (open && ready && !installed && !changeSource) setChangeSource(true);
  }, [open, ready, installed, changeSource]);

  // The source the feeder will use: the one being picked, else the one it has.
  const effective = changeSource ? choice : sourcesFresh && req ? initialChoice(req) : null;
  // Kept sources count by their host too, as the manager checks it: the
  // sources answer may not be in yet, or may have failed.
  const keptSource = base.relay.source;
  const fromXng =
    isXngSource(effective) ||
    (!changeSource &&
      (keptSource?.app_id === "xng" || isXngSource(keptSource ? { kind: "custom", host: keptSource.host, port: "" } : null)));
  // Airframes can't be offered until it's known whether the source is xng.
  const sourceKnown = changeSource || !!keptSource || (sourcesFresh && !!req);
  const problems = !ready
    ? readFailed
      ? ["Could not read the feeder's current settings."]
      : []
    : [
        ...selectionProblems(sel, networks, fromXng),
        ...(!sourceKnown && sel.networks.includes("airframes")
          ? [sourceNote ?? "Checking the AIS sources on this device…"]
          : []),
        ...(changeSource
          ? [
              sourceNote ??
                (req && sourcesFresh ? sourceProblem(req, choice) : "Checking the AIS sources on this device…"),
            ].filter((p): p is string => !!p)
          : []),
      ];

  const shown = networks.filter((n) => {
    const q = query.trim().toLowerCase();
    return !q || [n.name, n.region, n.summary].some((s) => s.toLowerCase().includes(q));
  });

  const set = (patch: Partial<AisSelection>) => setSel((s) => ({ ...s, ...patch }));

  async function save() {
    // An install always sends its source (see the effect above).
    if (!ready || problems.length || busy || (!installed && !changeSource)) return;
    setError("");
    const env = {
      ...(changeSource && req && choice ? sourceEnv(req, choice) : {}),
      ...aisEnv(sel, networks),
    };
    try {
      if (installed) await update.mutateAsync({ appId: RELAY_APP, env });
      else await install.mutateAsync({ appId: RELAY_APP, env });
      toast({
        title: installed ? "Networks updated" : "AIS Networks Feeder installed",
        description: `Feeding ${sel.networks.length} network${sel.networks.length === 1 ? "" : "s"}. Status shows up within a minute.`,
      });
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Check My apps and try again.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{installed ? "Choose AIS networks" : "Feed AIS networks"}</DialogTitle>
          <DialogDescription>
            One feeder sends a copy of the ships your receiver hears to every network you pick. Most networks hand out
            a port or key when you add your station on their site.
          </DialogDescription>
        </DialogHeader>

        {!ready ? (
          <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-muted-foreground">
            {readFailed ? (
              <Button variant="outline" size="sm" onClick={() => void live.refetch()}>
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
                <Button variant="ghost" size="sm" onClick={() => set({ networks: [] })}>
                  Clear
                </Button>
              </div>
              <div className="divide-y rounded-xl border">
                {shown.map((n) => (
                  <NetworkRow
                    key={n.id}
                    network={n}
                    sel={sel}
                    blocked={n.id === XNG_FED && fromXng}
                    onToggle={(on) => set({ networks: toggle(sel.networks, n.id, on) })}
                    onValue={(key, v) => set({ values: { ...sel.values, [key]: v }, forget: toggle(sel.forget, key, false) })}
                    onForget={(key) => set({ values: { ...sel.values, [key]: "" }, forget: toggle(sel.forget, key, true) })}
                  />
                ))}
                {shown.length === 0 && <p className="p-4 text-sm text-muted-foreground">No network matches.</p>}
              </div>
            </Section>

            <Section
              title="AIS source"
              description={
                installed && !changeSource
                  ? `Using ${keptSource ? `${keptSource.host}:${keptSource.port}` : "the source you picked"}.`
                  : "Where the feeder takes its AIS from. It reads NMEA over TCP, so AIS-catcher or xng keeps the radio and the feeder only shares what they decode."
              }
            >
              {installed && !changeSource ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => setChangeSource(true)}>
                    Change source
                  </Button>
                  {sourceNote && (
                    <Button variant="ghost" size="sm" onClick={() => void sources.refetch()}>
                      Read the sources again
                    </Button>
                  )}
                </div>
              ) : req && sourcesFresh ? (
                <SourcePicker req={req} choice={choice} onChange={setChoice} />
              ) : sourceNote ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm text-amber-700 dark:text-amber-300">{sourceNote}</p>
                  <Button variant="outline" size="sm" onClick={() => void sources.refetch()}>
                    Try again
                  </Button>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Checking the AIS sources on this device…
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
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!ready || busy || problems.length > 0} onClick={save}>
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
  blocked,
  onToggle,
  onValue,
  onForget,
}: {
  network: AisNetwork;
  sel: AisSelection;
  /** xng feeds this network itself. */
  blocked: boolean;
  onToggle: (on: boolean) => void;
  onValue: (key: string, v: string) => void;
  onForget: (key: string) => void;
}) {
  const on = sel.networks.includes(n.id);
  const id = `ais-${n.id}`;
  const needsSignup = n.fields.some((f) => f.required) && n.account === "required";
  return (
    <div className={cn("flex flex-col gap-3 p-4 sm:flex-row sm:items-start", on && "bg-primary/5")}>
      <Checkbox
        id={id}
        checked={on}
        disabled={blocked && !on}
        onCheckedChange={(v) => onToggle(v === true)}
        className="mt-0.5"
      />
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
        {blocked && (
          <p className="mt-2 text-sm text-muted-foreground">
            xng already sends AIS to {n.name}.{" "}
            <Link href="/airframes" className="underline">
              Feed Airframes
            </Link>
          </p>
        )}
        {on && !blocked && (
          <div className="mt-3 space-y-3">
            {needsSignup && n.signup_url && (
              <p className="text-xs text-muted-foreground">
                Add your station on {n.name} first. It gives you the {n.fields.filter((f) => f.required).map((f) => f.label.toLowerCase()).join(" and ")} to enter here.{" "}
                <a href={n.signup_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 underline">
                  Open {n.name}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </p>
            )}
            {n.fields.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {n.fields.map((f) => {
                  const key = envKey(n.id, f.name);
                  const secret = isSecret(f);
                  const saved = secret && hasSavedSecret(n, f) && !sel.forget.includes(key);
                  return (
                    <div key={key} className="space-y-1.5">
                      <Label htmlFor={`${id}-${f.name}`}>
                        {f.label}
                        {!f.required && <span className="font-normal text-muted-foreground"> (optional)</span>}
                      </Label>
                      <Input
                        id={`${id}-${f.name}`}
                        type={secret ? "password" : "text"}
                        inputMode={f.name === "port" ? "numeric" : undefined}
                        autoComplete="off"
                        value={sel.values[key] ?? ""}
                        placeholder={saved ? "Saved. Type a new one to replace it" : f.name === "port" ? "e.g. 12345" : ""}
                        onChange={(e) => onValue(key, e.target.value)}
                      />
                      <p className="text-xs text-muted-foreground">
                        {f.help}
                        {saved && !f.required && (
                          <>
                            {" "}
                            <button type="button" className="underline" onClick={() => onForget(key)}>
                              Remove the saved {f.label.toLowerCase()}
                            </button>
                          </>
                        )}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
            {n.setup_note && n.id !== XNG_FED && <p className="text-xs text-muted-foreground">{n.setup_note}</p>}
          </div>
        )}
      </div>
      <span className="shrink-0 text-xs text-muted-foreground">{transportLabel(n)}</span>
    </div>
  );
}
