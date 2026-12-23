import { Link } from "wouter";
import { AlertTriangle, ArrowUpRight, ExternalLink, Plus, Settings2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { StatusChip, UptimeBars } from "@/components/adsb/NetworkCard";
import { cn } from "@/lib/utils";
import type { AisNetwork } from "@/lib/api";
import { formatPercent, formatRate } from "@/lib/adsbNetworks";
import { formatPerMinute, transportLabel } from "@/lib/aisNetworks";

function Metric({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-0.5 truncate text-sm font-semibold tabular-nums">{value}</div>
      {hint && <div className="truncate text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

const ACCOUNT: Record<string, string> = {
  none: "No sign-up",
  optional: "Sign-up optional",
  required: "Sign-up needed",
};

const OPERATOR: Record<string, string> = {
  community: "Community",
  nonprofit: "Nonprofit",
  commercial: "Commercial",
};

const TRANSPORT_HELP: Record<string, string> = {
  udp: "The feeder sends each AIS message as NMEA over UDP to the address and port the network gives you. UDP has no reply, so the card shows what was sent.",
  http: "The feeder uploads batches of ships over HTTP. Each upload is answered, so the card shows whether they go through.",
  hub: "The feeder keeps a connection open to AIS-catcher's community hub, which shows your station on aiscatcher.org.",
};

export default function AisNetworkCard({
  network: n,
  onAdd,
  onChange,
  demo = false,
}: {
  network: AisNetwork;
  /** Add the network (opens the network picker with it chosen). */
  onAdd?: (id: string) => void;
  onChange?: () => void;
  demo?: boolean;
}) {
  const viaXng = !n.enabled && n.fed_by === "xng";
  return (
    <Card
      className={cn(
        "flex h-full flex-col gap-4 p-5 transition-colors",
        n.enabled || viaXng ? "border-border" : "border-border/50 bg-card/60",
      )}
      data-testid={`ais-network-${n.id}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold">{n.name}</h3>
          <p className="truncate text-xs text-muted-foreground">{n.region}</p>
        </div>
        {viaXng ? (
          <StatusChip status="sending" text="Fed by xng" />
        ) : (
          <StatusChip status={n.status} short={n.enabled} text={n.enabled ? n.status_text : "Not fed"} />
        )}
      </div>

      <p className="line-clamp-2 text-sm text-muted-foreground">{n.summary}</p>

      {n.enabled && (
        <div className="space-y-3 rounded-lg border border-border/60 bg-muted/20 p-3">
          <div className="grid grid-cols-3 gap-3">
            <Metric label="Uptime 24 h" value={formatPercent(n.uptime_24h)} />
            <Metric label="Sending" value={formatRate(n.sent_bytes_per_s)} />
            <Metric label="Messages" value={formatPerMinute(n.messages_per_min)} />
          </div>
          <UptimeBars history={n.history} />
          {n.status !== "connected" && <p className="text-xs text-muted-foreground">{n.status_text}</p>}
        </div>
      )}

      {viaXng && (
        <p className="rounded-lg border border-border/60 bg-muted/20 p-3 text-sm text-muted-foreground">
          xng sends this device's AIS to {n.name} itself, so the AIS Networks Feeder leaves it out. Its status is on
          the Feed Airframes page.
        </p>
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

      <div className="mt-auto space-y-3">
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="outline" className="font-normal">
            {OPERATOR[n.operator] ?? n.operator}
          </Badge>
          <Badge variant="outline" className="font-normal">
            {ACCOUNT[n.account] ?? n.account}
          </Badge>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="outline" className="cursor-default font-normal">
                {transportLabel(n)}
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">{TRANSPORT_HELP[n.output.type] ?? transportLabel(n)}</TooltipContent>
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
          {viaXng ? (
            <Button size="sm" variant="outline" asChild>
              <Link href="/airframes">
                Feed Airframes
                <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          ) : n.enabled ? (
            <Button size="sm" variant="outline" disabled={demo} onClick={onChange}>
              <Settings2 className="mr-1.5 h-3.5 w-3.5" /> Change
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled={demo} onClick={() => onAdd?.(n.id)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Add
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
