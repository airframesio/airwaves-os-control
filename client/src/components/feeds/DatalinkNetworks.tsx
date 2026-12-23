import { useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { LiveDataErrorNotice } from "@/components/DataStates";
import { useApiStatusState } from "@/hooks/useApiStatus";
import { useDatalinkNetworks, useUpdateAppConfig } from "@/hooks/useAirwavesApi";
import { useToast } from "@/hooks/use-toast";
import {
  DATALINK_NETWORKS_KEY,
  datalinkNetworksApi,
  isNotFound,
  type DatalinkNetwork,
  type DatalinkNetworksOverview,
} from "@/lib/api";
import { MODE_LABEL, blocker, confirmText, modeLine, networkState, nextNetworks, type ModeTone } from "@/lib/datalinkNetworks";
import { demoDatalinkNetworks } from "@/lib/datalinkNetworksDemo";
import { cn } from "@/lib/utils";

const TONE_TEXT: Record<ModeTone, string> = {
  good: "text-emerald-600 dark:text-emerald-400",
  warn: "text-amber-600 dark:text-amber-400",
  off: "text-muted-foreground",
};

const TONE_DOT: Record<ModeTone, string> = {
  good: "bg-emerald-500",
  warn: "bg-amber-500",
  off: "bg-muted-foreground/40",
};

function Chip({ text, tone }: { text: string; tone: ModeTone }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        tone === "off" ? "border-border/60" : "border-current/20",
        TONE_TEXT[tone],
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", TONE_DOT[tone])} />
      {text}
    </span>
  );
}

function NetworkRow({
  network,
  overview,
  blocked,
  busy,
  readOnly,
  onToggle,
}: {
  network: DatalinkNetwork;
  overview: DatalinkNetworksOverview;
  blocked: boolean;
  busy: boolean;
  readOnly: boolean;
  onToggle: (on: boolean) => void;
}) {
  const state = networkState(network);
  return (
    <Card className="flex flex-col gap-4 p-5" data-testid={`datalink-${network.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={network.website}
              target="_blank"
              rel="noreferrer"
              className="font-semibold hover:underline"
            >
              {network.name}
            </a>
            <Chip {...state} />
          </div>
          <p className="max-w-2xl text-sm text-muted-foreground">{network.summary}</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          Send
          <Switch
            checked={network.chosen}
            disabled={busy || readOnly || (blocked && !network.chosen)}
            onCheckedChange={onToggle}
            aria-label={`Send to ${network.name}`}
          />
        </label>
      </div>
      <ul className="grid gap-2 sm:grid-cols-3">
        {network.modes.map((m) => {
          const line = modeLine(m, network.chosen, overview.xng.supported);
          const e = network.feeds[m.mode];
          return (
            <li key={m.mode} className="rounded-lg border px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{MODE_LABEL[m.mode]}</span>
                {e && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {e.protocol.toUpperCase()} {e.port}
                  </span>
                )}
              </div>
              <p className={cn("mt-0.5 text-xs", TONE_TEXT[line.tone])}>{line.text}</p>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="max-w-2xl">
          {network.identified_by} {network.data_use}
        </span>
        {network.chosen && network.check_url && (
          <Button asChild variant="outline" size="sm">
            <a href={network.check_url} target="_blank" rel="noreferrer">
              Check your feed <ExternalLink className="ml-1 h-3.5 w-3.5" />
            </a>
          </Button>
        )}
      </div>
    </Card>
  );
}

/** Networks besides Airframes that take ACARS, VDL2 and HFDL from XNG. */
export function DatalinkNetworks({ demo }: { demo: boolean }) {
  const { available } = useApiStatusState();
  const query = useDatalinkNetworks(available && !demo);
  const update = useUpdateAppConfig();
  const client = useQueryClient();
  const { toast } = useToast();
  const [pending, setPending] = useState<{ network: DatalinkNetwork; on: boolean } | null>(null);
  const [error, setError] = useState("");
  // Covers the fresh read before the save too, so the dialog can't be
  // cancelled or confirmed again while a change is on its way.
  const [saving, setSaving] = useState(false);
  const data = demo ? demoDatalinkNetworks : query.data;

  const header = (
    <div className="space-y-1">
      <h2 className="text-lg font-semibold">XNG to other networks</h2>
      <p className="text-sm text-muted-foreground">
        Networks besides Airframes that take ACARS, VDL2 and HFDL. XNG sends to them along with Airframes, or on
        their own when Feed Airframes is off.
      </p>
    </div>
  );

  if (!data) {
    // An older manager has no list: say nothing. Any other failure is said.
    if (!query.isError || isNotFound(query.error)) return null;
    return (
      <section className="space-y-3" data-testid="datalink-networks">
        {header}
        <LiveDataErrorNotice
          message="Could not read the other networks. Whether XNG sends to them is unknown."
          onRetry={() => void query.refetch()}
        />
      </section>
    );
  }

  const blocked = blocker(data);

  async function apply() {
    if (!pending || demo || saving) return;
    const { network, on } = pending;
    setError("");
    setSaving(true);
    try {
      // Read the picks again: another session may have changed them.
      const fresh = await datalinkNetworksApi.overview();
      const next = nextNetworks(fresh.networks, network.id, on);
      if (next === null) {
        throw new Error(`This device no longer lists ${network.name}. Reload the page and try again.`);
      }
      await update.mutateAsync({ appId: "xng", env: { [DATALINK_NETWORKS_KEY]: next } });
      toast({
        title: on ? `Sending to ${network.name}` : `Stopped sending to ${network.name}`,
        description: "XNG restarted with the new setting.",
      });
      setPending(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change XNG. Check My apps and try again.");
    } finally {
      setSaving(false);
      void client.invalidateQueries({ queryKey: ["datalink-networks"] });
    }
  }

  return (
    <section className="space-y-3" data-testid="datalink-networks">
      {header}
      {!demo && query.isRefetchError && (
        <LiveDataErrorNotice
          message="Could not refresh the other networks. This is the last status read."
          onRetry={() => void query.refetch()}
        />
      )}
      {blocked && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          {blocked.text}{" "}
          <Link href={blocked.href} className="underline">
            {blocked.link}
          </Link>
        </p>
      )}
      {data.networks.map((n) => (
        <NetworkRow
          key={n.id}
          network={n}
          overview={data}
          blocked={!!blocked}
          busy={saving}
          readOnly={demo}
          onToggle={(on) => {
            setError("");
            setPending({ network: n, on });
          }}
        />
      ))}
      {error && !pending && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <AlertDialog open={!!pending} onOpenChange={(open) => !open && !saving && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.on ? `Send to ${pending.network.name}?` : `Stop sending to ${pending?.network.name}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>{pending && confirmText(pending.network, data, pending.on)}</AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              onClick={(e) => {
                e.preventDefault();
                void apply();
              }}
            >
              {saving ? "Restarting XNG…" : pending?.on ? "Send" : "Stop sending"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
