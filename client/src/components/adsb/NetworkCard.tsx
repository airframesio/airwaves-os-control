import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpRight, Crosshair, ExternalLink, Plus, Settings2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { ReceiverSetupButton, isReceiverId } from "@/components/planewatch/ReceiverSetup";
import type { AdsbNetwork } from "@/lib/api";
import { appPath, formatDuration, formatPercent, formatRate, statusTone, type FeedStatus, type Tone } from "@/lib/adsbNetworks";

const TONE_DOT: Record<Tone, string> = {
  good: "bg-emerald-500",
  warn: "bg-amber-500",
  bad: "bg-red-500",
  busy: "bg-sky-500 animate-pulse",
  off: "bg-muted-foreground/40",
};

const TONE_TEXT: Record<Tone, string> = {
  good: "text-emerald-600 dark:text-emerald-400",
  warn: "text-amber-600 dark:text-amber-400",
  bad: "text-red-600 dark:text-red-400",
  busy: "text-sky-600 dark:text-sky-400",
  off: "text-muted-foreground",
};

const SHORT: Record<FeedStatus, string> = {
  connected: "Connected",
  sending: "Sending",
  starting: "Starting",
  disconnected: "Not connected",
  stopped: "Stopped",
  unknown: "No status yet",
  waiting: "Nothing to send",
  off: "Not fed",
};

export function StatusChip({ status, text, short = false }: { status: FeedStatus; text: string; short?: boolean }) {
  const tone = statusTone(status);
  return (
    <span
      title={text}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        tone === "off" ? "border-border/60" : "border-current/20",
        TONE_TEXT[tone],
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", TONE_DOT[tone])} />
      {short ? SHORT[status] : text}
    </span>
  );
}

/** 48 half-hour bars: height is the share of the half hour connected. */
export function UptimeBars({ history }: { history: AdsbNetwork["history"] }) {
  if (!history.length) return <div className="h-6 rounded bg-muted/40" aria-hidden />;
  return (
    <div className="flex h-6 items-end gap-px" role="img" aria-label="Connection over the last 24 hours">
      {history.map((b) => {
        const up = b.uptime;
        return (
          <div
            key={b.start}
            className={cn(
              "min-w-0 flex-1 rounded-[1px]",
              up == null ? "bg-muted/60" : up >= 0.98 ? "bg-emerald-500/80" : up >= 0.5 ? "bg-amber-500/80" : "bg-red-500/80",
            )}
            style={{ height: up == null ? "20%" : `${Math.max(18, Math.round(up * 100))}%` }}
            title={`${new Date(b.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}: ${
              up == null ? "no samples" : `${formatPercent(up)} connected`
            }`}
          />
        );
      })}
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-0.5 truncate text-sm font-semibold tabular-nums">{value}</div>
      {hint && <div className="truncate text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

function mlatValue(n: AdsbNetwork): { value: string; hint?: string } {
  if (!n.mlat && !n.mlat_enabled) return { value: "Not offered" };
  if (!n.mlat_enabled) return { value: "Off" };
  const m = n.mlat_state;
  if (!m) return { value: "Waiting", hint: "No MLAT report yet" };
  if (!m.connected) return { value: "Not in sync", hint: m.message };
  const parts = [m.peers != null ? `${m.peers} peers` : null, m.sync_percent != null ? `${m.sync_percent}% synced` : null]
    .filter(Boolean)
    .join(" · ");
  return { value: "In sync", hint: parts || m.message };
}

const ACCOUNT: Record<string, string> = {
  none: "No account",
  optional: "Account optional",
  required: "Account needed",
};

const OPERATOR: Record<string, string> = {
  community: "Community",
  nonprofit: "Nonprofit",
  commercial: "Commercial",
};

/** What a network's own status check looks at, where that changes what it means. */
const CHECKED_BY: Record<string, string> = {
  "airplanes-live": "Airplanes.live checks your public IP address. Another receiver on the same network can show up here.",
  "plane-watch": "Plane.Watch checks the connection for this feeder key.",
};

/** " (checked 08:12)", from the device's clock; empty when the time is unreadable. */
function checkedAt(at: string): string {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return "";
  return ` (checked ${new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`;
}

export default function NetworkCard({
  network: n,
  onAdd,
  onChange,
  demo = false,
}: {
  network: AdsbNetwork;
  /** Add a relay network (opens the network picker with it chosen). */
  onAdd?: (id: string) => void;
  onChange?: () => void;
  demo?: boolean;
}) {
  const mlat = mlatValue(n);
  const relay = n.feed === "relay";
  const queryClient = useQueryClient();
  const appId = n.app_id ?? n.id;
  // Plane.Watch and Airplanes.live keep their guarded setup: it checks the
  // receiver and shows the location shared before it installs.
  const receiver = !relay && !n.app_installed && !demo && isReceiverId(appId) ? appId : null;
  const installed = () => {
    for (const key of ["adsb-networks", "containers", "apps", "config"]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
  return (
    <Card
      id={"setup-" + n.id}
      tabIndex={-1}
      className={cn(
        "flex h-full scroll-mt-20 flex-col gap-4 p-5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        n.enabled ? "border-border" : "border-border/50 bg-card/60",
      )}
      data-testid={`network-${n.id}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold">{n.name}</h3>
          <p className="truncate text-xs text-muted-foreground">{n.region}</p>
        </div>
        <StatusChip
          status={n.status}
          short={n.enabled}
          text={n.enabled ? n.status_text : relay || n.app_installed ? "Not fed" : "Not set up"}
        />
      </div>

      <p className="line-clamp-2 text-sm text-muted-foreground">{n.summary}</p>

      {n.enabled && (
        <div className="space-y-3 rounded-lg border border-border/60 bg-muted/20 p-3">
          <div className="grid grid-cols-3 gap-3">
            <Metric label="Uptime 24 h" value={formatPercent(n.uptime_24h)} />
            {relay ? (
              <Metric label="Connected" value={n.connected_for_s != null ? formatDuration(n.connected_for_s) : "—"} hint="this session" />
            ) : (
              <Metric label="Sending" value={formatRate(n.sent_bytes_per_s)} />
            )}
            <Metric label="MLAT" value={mlat.value} hint={mlat.hint} />
          </div>
          <UptimeBars history={n.history} />
          {n.status !== "connected" && n.status !== "off" && (
            <p className="text-xs text-muted-foreground">{n.status_text}</p>
          )}
          {n.network_check && !n.network_check.error && n.network_check.feed != null && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Crosshair className="h-3.5 w-3.5 shrink-0" />
              <span>
                {n.network_check.feed
                  ? `${n.name} sees a feed from this address`
                  : `${n.name} doesn't see a feed from this address yet`}
                {n.mlat_enabled && n.network_check.mlat != null && (n.network_check.mlat ? ", with MLAT" : ", MLAT not seen")}
                {checkedAt(n.network_check.checked_at)}.
              </span>
            </p>
          )}
          {n.app_installed && CHECKED_BY[appId] && (
            <p className="text-xs text-muted-foreground">{CHECKED_BY[appId]}</p>
          )}
        </div>
      )}

      {(n.identity.length > 0 || n.details.length > 0) && (
        <dl className="grid gap-1.5 text-sm">
          {[...n.identity, ...n.details].map((f) => (
            <div key={f.label} className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">{f.label}</dt>
              <dd className="min-w-0 truncate font-mono text-xs" title={f.value}>
                {f.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {n.problems.length > 0 && (
        <div className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
          {n.problems.map((p) => (
            <p key={p} className="flex gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{p}</span>
            </p>
          ))}
        </div>
      )}

      {(!n.enabled || n.feeder_id === "site_optional") && n.claim_note && (
        <p className="text-xs text-muted-foreground">
          {n.claim_note}
          {n.feeder_id === "site_optional" && " Paste it under Choose networks."}
        </p>
      )}

      <div className="mt-auto space-y-3">
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="outline" className="font-normal">
            {OPERATOR[n.operator] ?? n.operator}
          </Badge>
          <Badge variant="outline" className="font-normal">
            {ACCOUNT[n.account] ?? n.account}
          </Badge>
          {n.mlat && (
            <Badge variant="outline" className="font-normal">
              MLAT
            </Badge>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="outline" className="cursor-default font-normal">
                {relay ? "Shared feeder" : "Own app"}
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">
              {relay
                ? "Fed by the ADS-B Networks Feeder, which sends one copy of your ADS-B to each network you pick."
                : "This network needs its own client app, installed from the catalog."}
            </TooltipContent>
          </Tooltip>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {(n.links.length ? n.links : [{ label: "Website", url: n.website }]).slice(0, 3).map((l) => (
              <a
                key={l.url}
                href={l.url}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {l.label}
                <ExternalLink className="h-3 w-3" />
              </a>
            ))}
          </div>
          {relay ? (
            n.enabled ? (
              <Button size="sm" variant="outline" disabled={demo} onClick={onChange}>
                <Settings2 className="mr-1.5 h-3.5 w-3.5" /> Change
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={demo} onClick={() => onAdd?.(n.id)}>
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Add
              </Button>
            )
          ) : receiver ? (
            <ReceiverSetupButton id={receiver} name={n.name} label="Set up" onInstalled={installed} />
          ) : (
            <Button size="sm" variant={n.app_installed ? "outline" : "default"} asChild>
              <Link href={appPath(n)}>
                {n.app_installed ? "Manage" : "Set up"}
                <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
