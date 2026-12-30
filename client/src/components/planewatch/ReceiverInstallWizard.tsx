import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Check, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { appsApi, locationApi, type CatalogApp } from "@/lib/api";
import { useAppCatalog, useAppSources, useInstallApp, useOptionalSources } from "@/hooks/useAirwavesApi";
import { useToast } from "@/hooks/use-toast";
import AppInstallWizard from "@/components/AppInstallWizard";
import {
  ApiKeyField,
  ApiKeyHelp,
  MlatPanel,
  Section,
  SourcePicker,
  locationSummary,
  mlatProblem,
  useStationLocation,
} from "./PlaneWatchParts";
import {
  apiKeyProblem,
  receiverEnv,
  candidateFor,
  describeChoice,
  initialChoice,
  optionalSourceEnv,
  optionalSourceProblem,
  isXngSource,
  reviewReceiver,
  sourceProblem,
  validReceiverLocation,
  type ReceiverReview,
  type SourceChoice,
} from "./planeWatchModel";

type StepId = "source" | "account" | "mlat" | "review";
const STEPS: StepId[] = ["source", "account", "mlat", "review"];
const LABELS: Record<StepId, string> = {
  source: "ADS-B source",
  account: "Plane.Watch key",
  mlat: "MLAT",
  review: "Review",
};

export default function ReceiverInstallWizard({
  app,
  open,
  onOpenChange,
  installing,
  guarded = false,
  onConfirm,
}: {
  app: CatalogApp;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  installing: boolean;
  guarded?: boolean;
  onConfirm: (env: Record<string, string>, imageTag: string, receiverRevision?: string) => void;
}) {
  const keyed = app.id === "plane-watch";
  const network = keyed ? "Plane.Watch" : "Airplanes.live";
  const { toast } = useToast();
  const sources = useAppSources(app.id, open);
  const req = sources.data?.[0];
  // Data the feeder can also take (UAT for Airplanes.live), off until picked.
  const optional = useOptionalSources(app.id, open && (app.optional_inputs?.length ?? 0) > 0).data ?? [];
  const locQuery = useStationLocation(open);
  const loc = !guarded || validReceiverLocation(locQuery.data) ? locQuery.data : undefined;
  const locFailed = locQuery.isError || (locQuery.isSuccess && !loc);
  const { data: catalog } = useAppCatalog();
  const installSource = useInstallApp();

  const [step, setStep] = useState(0);
  const [choice, setChoice] = useState<SourceChoice | null>(null);
  const [extra, setExtra] = useState<Record<string, SourceChoice | null>>({});
  const [touched, setTouched] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [mlat, setMlat] = useState(false);
  const [sourceApp, setSourceApp] = useState<CatalogApp | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setTouched(false);
    setChoice(null);
    setExtra({});
    setApiKey("");
    setMlat(false);
  }, [open]);

  // Preselect the best ready source until the person picks one; a source
  // that becomes ready (xng just installed) is picked up the same way.
  useEffect(() => {
    if (!touched && req) setChoice(initialChoice(req));
  }, [req, touched]);

  const pick = (c: SourceChoice) => {
    setTouched(true);
    setChoice(c);
  };

  const steps = STEPS.filter(id => keyed || id !== "account");
  const current = steps[Math.min(step, steps.length - 1)];
  // Fetch a new revision on each visit to Review, after any nested source install.
  const [review, setReview] = useState<ReceiverReview>();
  useEffect(() => {
    setReview(undefined);
    if (!open || !guarded || current !== "review") return;
    let active = true;
    const status = keyed ? appsApi.planeWatchStatus : appsApi.airplanesLiveStatus;
    void reviewReceiver(status, locationApi.get).then(result => {
      if (active) setReview(result);
    });
    return () => { active = false; };
  }, [current, open, guarded, keyed]);

  const snapshot = review && "revision" in review ? review : undefined;
  const reviewedLocation = guarded ? snapshot?.location : loc;
  const reviewError = guarded && !snapshot
    ? review && "error" in review ? review.error : "Checking receiver and location…"
    : null;
  const problems: Record<StepId, string | null> = {
    source:
      sourceProblem(req, choice) ??
      optional.map((r) => optionalSourceProblem(r, extra[r.host_key] ?? null)).find((p) => !!p) ??
      null,
    account: keyed ? apiKeyProblem(apiKey) : null,
    mlat: mlat && isXngSource(choice)
      ? "Turn off MLAT for xng. Its sample clock is unverified."
      : mlatProblem(mlat, current === "review" ? reviewedLocation : loc, locFailed),
    review: null,
  };
  problems.review = problems.source ?? problems.account ?? reviewError ?? problems.mlat;
  const problem = sources.isError
    ? "This device's manager didn't answer. Try again in a moment."
    : problems[current];
  const last = step >= steps.length - 1;
  const chosen = candidateFor(req, choice);

  const receiver = req && choice ? receiverEnv(app.id, req, choice, apiKey, mlat) : null;
  const env: Record<string, string> | null = receiver && {
    ...receiver,
    ...Object.assign({}, ...optional.map((r) => optionalSourceEnv(r, extra[r.host_key] ?? null))),
  };

  const installSourceApp = (appId: string) => {
    const full = catalog?.find((a) => a.id === appId);
    if (full) setSourceApp(full);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[92vh] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="space-y-2 border-b border-border/60 px-5 pb-6 pt-8 text-left sm:px-8">
            <DialogTitle className="text-2xl font-semibold tracking-tight">Set up {network}</DialogTitle>
            <DialogDescription className="max-w-2xl text-sm">
              Send ADS-B aircraft data from your chosen source to {network}.
              {!keyed && " No account is needed. This device creates a feeder ID."}
            </DialogDescription>
            <ol className="flex flex-wrap items-center gap-2 pt-4" aria-label="Steps">
              {steps.map((id, i) => {
                const done = i < step;
                const active = i === step;
                return (
                  <li key={id} className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={installing || i > step}
                      onClick={() => setStep(i)}
                      className={cn(
                        "flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm transition-colors",
                        active
                          ? "bg-primary/10 text-primary"
                          : done
                            ? "text-foreground hover:bg-muted"
                            : "text-muted-foreground",
                      )}
                      aria-current={active ? "step" : undefined}
                    >
                      <span
                        className={cn(
                          "flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold",
                          active
                            ? "bg-primary text-primary-foreground"
                            : done
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                              : "bg-muted text-muted-foreground",
                        )}
                      >
                        {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                      </span>
                      {LABELS[id]}
                    </button>
                    {i < steps.length - 1 && <span className="h-px w-6 bg-border" aria-hidden />}
                  </li>
                );
              })}
            </ol>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-7 sm:px-8">
            {current === "source" && (
              <Section
                title="Where does the ADS-B come from?"
                description={
                  req?.description ??
                  network + " forwards aircraft decoded by another app on this device or on your network."
                }
              >
                {req ? (
                  <SourcePicker req={req} choice={choice} onChange={pick} onInstall={installSourceApp} />
                ) : (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" /> Checking the apps on this device…
                  </div>
                )}
                {chosen?.app_id === "xng" && chosen.note && (
                  <p className="text-sm text-muted-foreground">{chosen.note}</p>
                )}
              </Section>
            )}

            {current === "source" &&
              optional.map((r) => (
                <div key={r.host_key} className="mt-8">
                  <Section title={`${r.label} (optional)`} description={(r.description ?? "").replace(/^Optional\. /, "")}>
                    <SourcePicker
                      req={r}
                      choice={extra[r.host_key] ?? null}
                      onChange={(c) => setExtra((p) => ({ ...p, [r.host_key]: c }))}
                      onNone={() => setExtra((p) => ({ ...p, [r.host_key]: null }))}
                      onInstall={installSourceApp}
                    />
                  </Section>
                </div>
              ))}

            {current === "account" && (
              <div className="space-y-8">
                <Section
                  title="Your Plane.Watch feeder"
                  description="Plane.Watch identifies each feeder by an API key. Make one for this device:"
                >
                  <ApiKeyHelp />
                </Section>
                <ApiKeyField value={apiKey} onChange={setApiKey} />
              </div>
            )}

            {current === "mlat" && (
              <Section
                title="MLAT"
                description="Multilateration works out the position of aircraft from the time their signals reach several receivers. It needs your antenna's exact position."
              >
                <MlatPanel
                  network={network}
                  mlat={mlat}
                  onChange={setMlat}
                  loc={loc}
                  locFailed={locFailed}
                  onRetry={() => void locQuery.refetch()}
                  retrying={locQuery.isFetching}
                />
              </Section>
            )}

            {current === "review" && (
              <Section title="Ready to install" description={"Installing starts ADS-B sharing with " + network + ". You can pause the client in Feeds."}>
                <dl className="divide-y divide-border/60 rounded-xl border border-border/70 text-sm">
                  {[
                    ["ADS-B source", describeChoice(req, choice)],
                    ...optional.map((r) => [r.label, extra[r.host_key] ? describeChoice(r, extra[r.host_key]) : "None"]),
                    keyed ? ["API key", apiKey ? "Entered" : "Not set"] : ["Feeder ID", "Generated on this device"],
                    ["MLAT", mlat ? "On" : "Off"],
                    [
                      "Location",
                      guarded && !snapshot ? "Unverified" :
                      !reviewedLocation?.set ? locationSummary(reviewedLocation) :
                      reviewedLocation.sharing.feeders === "approximate"
                        ? "Approximate, as set for feeders in Settings"
                        : "Precise · " + locationSummary(reviewedLocation),
                    ],
                  ].map(([k, v]) => (
                    <div key={k} className="flex flex-wrap justify-between gap-3 px-5 py-3.5">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="text-right font-medium">{v}</dd>
                    </div>
                  ))}
                </dl>
                {chosen?.app_id === "xng" && chosen.note && (
                  <p className="text-sm text-muted-foreground">{chosen.note}</p>
                )}
              </Section>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/20 px-5 py-5 sm:px-8">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <div className="flex flex-wrap items-center justify-end gap-3">
              {problem && <span className="max-w-md text-sm text-muted-foreground">{problem}</span>}
              {step > 0 && (
                <Button variant="outline" disabled={installing} onClick={() => setStep((s) => s - 1)}>
                  <ChevronLeft className="mr-1 h-4 w-4" /> Back
                </Button>
              )}
              {last ? (
                <Button onClick={() => env && onConfirm(env, app.version ?? "", snapshot?.revision)} disabled={!env || !!problem || installing}>
                  {installing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Install {network}
                </Button>
              ) : (
                <Button onClick={() => { setTouched(true); setStep((s) => s + 1); }} disabled={!!problem}>
                  Next <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Installing a source (xng, readsb, ...) opens its own setup on top. */}
      <AppInstallWizard
        app={sourceApp}
        open={sourceApp !== null}
        onOpenChange={(v) => !v && setSourceApp(null)}
        installing={installSource.isPending}
        onConfirm={(srcEnv, imageTag, reclaim) => {
          if (!sourceApp) return;
          const name = sourceApp.name;
          installSource.mutate(
            { appId: sourceApp.id, env: srcEnv, imageTag, reclaim },
            {
              onSuccess: () => {
                setSourceApp(null);
                setTouched(false);
                sources.refetch();
                toast({ title: `${name} installed`, description: "Pick it as the ADS-B source once it shows Ready." });
              },
              onError: (e) =>
                toast({ title: `${name} install failed`, description: String(e), variant: "destructive" }),
            },
          );
        }}
      />
    </>
  );
}
