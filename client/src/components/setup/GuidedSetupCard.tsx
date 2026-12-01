import { useState } from "react";
import { Link } from "wouter";
import { Wand2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useXngRadios } from "@/hooks/useAirwavesApi";
import { GUIDED_SETUP_DONE_KEY } from "./useGuidedSetup";

const DISMISSED_KEY = "airwaves_guided_setup_dismissed";

const stored = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/**
 * Offers the guided setup on the Overview while radios sit unused: xng isn't
 * set up, or some free radios have no job. Hidden once the wizard has run or
 * the user closes it (this browser only).
 */
export default function GuidedSetupCard({ enabled }: { enabled: boolean }) {
  const [hidden, setHidden] = useState(() => !!stored(GUIDED_SETUP_DONE_KEY) || !!stored(DISMISSED_KEY));
  const radios = useXngRadios(enabled && !hidden);
  const list = radios.data?.radios ?? [];
  const idle = list.filter((r) => r.usage.state === "free" && r.modes.length > 0).length;
  if (hidden || !enabled || !radios.data || list.length === 0 || (radios.data.installed && idle === 0)) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Private window: shown again next time.
    }
    setHidden(true);
  };

  return (
    <div
      className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent p-5"
      data-guided-setup-card
    >
      <div className="flex items-start gap-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
          <Wand2 className="h-5 w-5" />
        </div>
        <div>
          <div className="font-semibold">
            {radios.data.installed
              ? `${idle} radio${idle === 1 ? " has" : "s have"} nothing to do`
              : `Put your ${list.length === 1 ? "radio" : `${list.length} radios`} to work`}
          </div>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            Guided setup checks this device, suggests what each radio should receive, and sets it all up in a few steps.
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button asChild>
          <Link href="/setup">Start guided setup</Link>
        </Button>
        <Button variant="ghost" size="icon" onClick={dismiss} aria-label="Hide">
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
