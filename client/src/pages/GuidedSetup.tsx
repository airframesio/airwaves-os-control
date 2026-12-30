import { Link } from "wouter";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Check, ChevronLeft, ChevronRight, Loader2, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/PageHeader";
import DemoBadge from "@/components/DemoBadge";
import { AtcStep, SondeStep, StationStep } from "@/components/xng/XngSteps";
import { ApplyStep, CheckStep, DecodersStep, ModesStep, PlanStep } from "@/components/setup/SetupSteps";
import { useGuidedSetup } from "@/components/setup/useGuidedSetup";

type StepId = "check" | "modes" | "decoders" | "plan" | "atc" | "station" | "apply";

const LABELS: Record<StepId, string> = {
  check: "Your device",
  modes: "What to receive",
  decoders: "Decoders",
  plan: "Plan",
  atc: "ATC channels",
  station: "Station",
  apply: "Apply",
};

/**
 * Guided setup: looks at the device (processor, memory, USB buses, radios),
 * asks what to receive and with which decoder, plans which radio does what
 * (xng can share a wide radio when there aren't enough), optionally gives RTL-SDRs serials of their own,
 * and applies it all. Optional: each app's own setup and the Radios page do
 * the same by hand.
 */
export default function GuidedSetup() {
  const g = useGuidedSetup();
  const { setup } = g;
  // By name: steps come and go while the catalog loads and apps are set up.
  const [stepId, setStepId] = useState<StepId>("check");
  const hasChoices = g.decoderChoices.length > 0;
  const steps = useMemo<StepId[]>(
    () => [
      "check",
      "modes",
      ...(hasChoices ? (["decoders"] as StepId[]) : []),
      "plan",
      ...(setup.airband ? (["atc"] as StepId[]) : []),
      // The station ID, sharing and sonde uploads are xng's.
      ...(g.usesXng ? (["station"] as StepId[]) : []),
      "apply",
    ],
    [hasChoices, setup.airband, g.usesXng],
  );
  const order = Object.keys(LABELS) as StepId[];
  const current = steps.find((id) => order.indexOf(id) >= order.indexOf(stepId)) ?? "apply";
  const step = steps.indexOf(current);
  const busy = ["serials", "refresh", "apps"].includes(g.phase);
  const done = g.phase === "done";

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [current]);

  const problem =
    current === "check"
      ? setup.radios.length === 0 && !setup.radiosQuery.isLoading
        ? "Plug in a radio to continue."
        : null
      : current === "modes"
        ? g.interests.length === 0
          ? "Turn on at least one mode."
          : g.catalogProblem
        : current === "decoders"
          ? g.decodersProblem
        : current === "plan"
          ? g.radiosProblem
          : current === "atc"
            ? setup.atcProblem
            : current === "station"
              ? setup.stationProblem ?? (setup.sonde ? setup.sondeProblem : null)
              : current === "apply"
                ? g.applyProblem
                : null;
  const last = current === "apply";

  return (
    <div className="max-w-5xl space-y-8 pb-28">
      <PageHeader
        eyebrow="Optional"
        title="Guided setup"
        actions={<Button asChild variant="outline" size="sm"><Link href="/feeds">Manage feeds</Link></Button>}
        badge={setup.demo ? <DemoBadge /> : undefined}
        description="Airwaves looks at this device and its radios, helps you choose decoders for them, and sets it all up. Change anything before you apply."
      />

      <ol className="flex flex-wrap items-center gap-2" aria-label="Steps">
        {steps.map((id, i) => {
          const isDone = i < step || (done && id === "apply");
          const active = i === step;
          return (
            <li key={id} className="flex items-center gap-2">
              <button
                type="button"
                disabled={i > step || busy || done}
                onClick={() => setStepId(id)}
                className={cn(
                  "flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm transition-colors",
                  active ? "bg-primary/10 text-primary" : isDone ? "text-foreground hover:bg-muted" : "text-muted-foreground",
                )}
                aria-current={active ? "step" : undefined}
              >
                <span
                  className={cn(
                    "flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold",
                    active && !isDone
                      ? "bg-primary text-primary-foreground"
                      : isDone
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {isDone ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                {LABELS[id]}
              </button>
              {i < steps.length - 1 && <span className="hidden h-px w-5 bg-border sm:block" aria-hidden />}
            </li>
          );
        })}
      </ol>

      <div>
        {current === "check" && <CheckStep g={g} />}
        {current === "modes" && <ModesStep g={g} />}
        {current === "decoders" && <DecodersStep g={g} />}
        {current === "plan" && <PlanStep g={g} />}
        {current === "atc" && <AtcStep setup={setup} />}
        {current === "station" && setup.sonde && <SondeStep setup={setup} />}
        {current === "station" && <StationStep setup={setup} />}
        {current === "apply" && <ApplyStep g={g} />}
      </div>

      {!done && (
        <div className="sticky bottom-0 z-10 -mx-1 pb-4 pt-6">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 -top-2 bottom-0 bg-gradient-to-t from-background via-background/90 to-transparent"
          />
          <div className="relative flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-muted/90 p-4 shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.35)] ring-1 ring-black/5 backdrop-blur dark:bg-zinc-900/95 dark:ring-white/10">
            <span className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
              <span className={cn("h-2 w-2 shrink-0 rounded-full", problem ? "bg-amber-500" : "bg-emerald-500")} aria-hidden />
              {problem ?? (last ? "Ready to apply." : `Step ${step + 1} of ${steps.length}`)}
            </span>
            <div className="flex flex-wrap items-center gap-3">
              {step > 0 && (
                <Button variant="outline" onClick={() => setStepId(steps[step - 1])} disabled={busy}>
                  <ChevronLeft className="mr-1 h-4 w-4" /> Back
                </Button>
              )}
              {last ? (
                <Button size="lg" onClick={g.apply} disabled={!!problem || busy || setup.demo}>
                  {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Wand2 className="mr-2 h-4 w-4" />}
                  {busy ? "Applying…" : g.phase === "error" ? "Try again" : "Apply"}
                </Button>
              ) : (
                <Button size="lg" onClick={() => setStepId(steps[step + 1])} disabled={!!problem}>
                  Continue <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
