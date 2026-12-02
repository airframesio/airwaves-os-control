import { useEffect, useMemo, useState } from "react";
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
import type { CatalogApp } from "@/lib/api";
import { useXngSetup } from "./useXngSetup";
import { AtcStep, RadiosStep, ReviewStep, SondeStep, StationStep } from "./XngSteps";

type StepId = "radios" | "station" | "atc" | "sonde" | "review";

const LABELS: Record<StepId, string> = {
  radios: "Radios",
  station: "Station",
  atc: "ATC audio",
  sonde: "Radiosondes",
  review: "Review",
};

/**
 * The xng install flow: radios (with the ones other apps could give up),
 * station and sharing, ATC audio when a radio is on airband, then a review.
 * Replaces the generic settings form for xng.
 */
export default function XngInstallWizard({
  app,
  open,
  onOpenChange,
  installing,
  onConfirm,
}: {
  app: CatalogApp;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  installing: boolean;
  onConfirm: (env: Record<string, string>, imageTag: string, reclaim: string[]) => void;
}) {
  const setup = useXngSetup(open);
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  const steps = useMemo<StepId[]>(
    () => [
      "radios",
      "station",
      ...(setup.airband ? (["atc"] as const) : []),
      ...(setup.sonde ? (["sonde"] as const) : []),
      "review",
    ],
    [setup.airband, setup.sonde],
  );
  const current = steps[Math.min(step, steps.length - 1)];
  const problem =
    current === "radios"
      ? setup.radiosProblem
      : current === "station"
        ? setup.stationProblem
        : current === "atc"
          ? setup.atcProblem
          : current === "sonde"
            ? setup.sondeProblem
            : setup.radiosProblem ?? setup.stationProblem ?? setup.atcProblem ?? (setup.sonde ? setup.sondeProblem : null);
  const last = step >= steps.length - 1;

  const install = () => onConfirm(setup.env, app.version ?? "", setup.reclaim);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100vw-2rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="space-y-2 border-b border-border/60 px-5 pb-6 pt-8 sm:px-8 text-left">
          <DialogTitle className="text-2xl font-semibold tracking-tight">Set up xng</DialogTitle>
          <DialogDescription className="max-w-2xl text-sm">
            One app decodes ACARS, VDL2, HFDL, AIS, satellites, sondes and ATC audio from every radio you give it.
          </DialogDescription>
          <ol className="flex flex-wrap items-center gap-2 pt-4" aria-label="Steps">
            {steps.map((id, i) => {
              const done = i < step;
              const active = i === step;
              return (
                <li key={id} className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={i > step}
                    onClick={() => setStep(i)}
                    className={cn(
                      "flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm transition-colors",
                      active ? "bg-primary/10 text-primary" : done ? "text-foreground hover:bg-muted" : "text-muted-foreground",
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
          {current === "radios" && <RadiosStep setup={setup} />}
          {current === "station" && <StationStep setup={setup} />}
          {current === "atc" && <AtcStep setup={setup} />}
          {current === "sonde" && <SondeStep setup={setup} />}
          {current === "review" && <ReviewStep setup={setup} />}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/20 px-5 py-5 sm:px-8">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {problem && <span className="text-sm text-muted-foreground">{problem}</span>}
            {step > 0 && (
              <Button variant="outline" onClick={() => setStep((s) => s - 1)}>
                <ChevronLeft className="mr-1 h-4 w-4" /> Back
              </Button>
            )}
            {last ? (
              <Button onClick={install} disabled={!!problem || installing || setup.demo}>
                {installing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {setup.installed ? "Save and restart xng" : "Install xng"}
              </Button>
            ) : (
              <Button onClick={() => setStep((s) => s + 1)} disabled={!!problem}>
                Continue <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
