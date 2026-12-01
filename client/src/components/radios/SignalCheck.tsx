import { AlertTriangle, CheckCircle2, CircleSlash, Loader2, Radar } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { SignalCheck } from "@/lib/api";
import { cn } from "@/lib/utils";

export const SIGNAL_LABELS: Record<SignalCheck["status"], string> = {
  heard: "Signals heard",
  quiet: "Quiet: check the antenna",
  unavailable: "Couldn't check",
};

/** What a signal check found, with the per-band numbers behind it. */
export function SignalStatus({ check, className }: { check: SignalCheck; className?: string }) {
  const Icon = check.status === "heard" ? CheckCircle2 : check.status === "quiet" ? AlertTriangle : CircleSlash;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs transition-colors",
            check.status === "heard" && "bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300",
            check.status === "quiet" && "bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300",
            check.status === "unavailable" && "bg-muted text-muted-foreground hover:bg-muted/70",
            className,
          )}
        >
          <Icon className="h-3.5 w-3.5" />
          {SIGNAL_LABELS[check.status]}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 text-sm" align="end">
        {check.status === "unavailable" ? (
          <p className="text-muted-foreground">{check.reason ?? "This radio couldn't be sampled."}</p>
        ) : (
          <div className="space-y-3">
            <p className="text-muted-foreground">
              {check.status === "heard"
                ? "The radio picked up real signals, so its antenna is connected and working."
                : "Nothing but noise on any band. Check that the antenna is connected, and that a filter or the antenna's own band doesn't block these frequencies."}
            </p>
            <ul className="space-y-2">
              {check.bands.map((b) => (
                <li key={b.band} className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium">{b.band}</div>
                    <div className="text-xs text-muted-foreground">
                      {b.center_mhz} MHz · floor {b.noise_floor_dbfs} dBFS
                      {b.wide_signals > 0 ? ` · ${b.wide_signals} wide signal${b.wide_signals === 1 ? "" : "s"}` : ""}
                      {b.bursts_per_s > 0 ? ` · ${b.bursts_per_s} bursts/s` : ""}
                    </div>
                  </div>
                  <span className={cn("text-xs", b.heard ? "text-emerald-600 dark:text-emerald-300" : "text-muted-foreground")}>
                    {b.heard ? "Heard" : "Quiet"}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">Checked {new Date(check.checked_at).toLocaleTimeString()}.</p>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** A check button, or the result with a way to check again. */
export function SignalCheckControl({
  check,
  running,
  onCheck,
  disabled,
}: {
  check?: SignalCheck;
  running: boolean;
  onCheck: () => void;
  disabled?: boolean;
}) {
  if (running)
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Listening…
      </span>
    );
  return (
    <span className="inline-flex items-center gap-2">
      {check && <SignalStatus check={check} />}
      <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={onCheck} disabled={disabled}>
        <Radar className="h-3.5 w-3.5" />
        {check ? "Again" : "Check"}
      </Button>
    </span>
  );
}
