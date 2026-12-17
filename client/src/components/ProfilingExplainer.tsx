import { Check, Clock, EyeOff, Lightbulb, X } from "lucide-react";
import { cn } from "@/lib/utils";

export const PROFILING_INTERVALS = [
  { hours: 1, label: "Every hour" },
  { hours: 6, label: "Every 6 hours" },
  { hours: 12, label: "Every 12 hours" },
  { hours: 24, label: "Once a day" },
  { hours: 168, label: "Once a week" },
];

export const DEFAULT_PROFILING_INTERVAL = 24;

export function profilingIntervalLabel(hours: number): string {
  return (
    PROFILING_INTERVALS.find((i) => i.hours === hours)?.label ?? `Every ${hours} hours`
  );
}

export const PROFILING_COLLECTED = [
  "Board, CPU model and cores, memory and disk size, OS and kernel version",
  "CPU, memory and load: average, 95th percentile and peak over each report",
  "Temperature, and power or heat throttling where the board reports it",
  "Hardware sensors: hottest CPU, drive and board temperatures, the slowest fan, and how often anything ran past its limits",
  "SDR models (type and USB ID) and which app uses each one",
  "Each app's version, CPU, memory and messages per minute",
];

export const PROFILING_NEVER = [
  "Your location, station name or hostname",
  "SDR serial numbers or names you gave your radios",
  "IP or MAC addresses, Wi-Fi networks or feed keys",
  "Messages, aircraft, vessels or anything you receive",
  "Your account, unless you choose to attach a linked device",
];

function List({ items, good }: { items: string[]; good: boolean }) {
  const Icon = good ? Check : X;
  return (
    <ul className="space-y-1.5">
      {items.map((item) => (
        <li key={item} className="flex gap-2 text-sm">
          <Icon
            className={cn(
              "mt-0.5 h-4 w-4 shrink-0",
              good ? "text-emerald-500" : "text-muted-foreground",
            )}
          />
          <span className={good ? undefined : "text-muted-foreground"}>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * What hardware profiling sends, what it never sends, why and how to stop.
 * Shown on the profiling page and in the setup wizard, so people decide with
 * the same facts in both places.
 */
export default function ProfilingExplainer({ compact = false }: { compact?: boolean }) {
  return (
    <div className={cn("grid gap-5", !compact && "md:grid-cols-2")}>
      <div className="space-y-2">
        <h3 className="text-sm font-medium">What is shared</h3>
        <List items={PROFILING_COLLECTED} good />
      </div>
      <div className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-sm font-medium">
          <EyeOff className="h-4 w-4 text-muted-foreground" /> Never shared
        </h3>
        <List items={compact ? PROFILING_NEVER.slice(0, 3) : PROFILING_NEVER} good={false} />
      </div>
      {!compact && (
        <>
          <div className="space-y-1.5">
            <h3 className="flex items-center gap-1.5 text-sm font-medium">
              <Lightbulb className="h-4 w-4 text-primary" /> Why
            </h3>
            <p className="text-sm text-muted-foreground">
              Reports from many devices show which boards handle which radios and decoders, how hot
              they run and when they run out of headroom. That turns into hardware advice for the
              app catalog and for people choosing what to buy.
            </p>
          </div>
          <div className="space-y-1.5">
            <h3 className="flex items-center gap-1.5 text-sm font-medium">
              <Clock className="h-4 w-4 text-primary" /> How often, and how to stop
            </h3>
            <p className="text-sm text-muted-foreground">
              The device samples itself every one to ten minutes and sends one summary per interval
              you pick, from every hour to once a week. Turn it off here at any time and nothing
              more is collected or sent. Deleting the sent reports removes them from the server and
              starts a new random profile ID.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
