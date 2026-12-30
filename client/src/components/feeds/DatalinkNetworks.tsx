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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import {
  MODE_LABEL,
  confirmDecoderText,
  confirmText,
  installable,
  networkState,
  nextDecoders,
  nextNetworks,
  senders,
  stationId,
  type ModeTone,
  type Sender,
} from "@/lib/datalinkNetworks";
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

function SenderRow({
  sender,
  network,
  busy,
  readOnly,
  onToggle,
}: {
  sender: Sender;
  network: DatalinkNetwork;
  busy: boolean;
  readOnly: boolean;
  onToggle: (on: boolean) => void;
}) {
  return (
    <li className="space-y-2 rounded-lg border px-3 py-2" data-testid={`sender-${network.id}-${sender.app_id}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">{sender.name}</span>
        <Switch
          checked={sender.chosen}
          disabled={busy || readOnly || (!!sender.blocked && !sender.chosen)}
          onCheckedChange={onToggle}
          aria-label={`Send ${sender.name} messages to ${network.name}`}
        />
      </div>
      <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
        {sender.lines.map((line) => (
          <div key={line.mode} className="flex gap-2 sm:block">
            <dt className="shrink-0 font-medium">{MODE_LABEL[line.mode]}</dt>
            <dd className={cn("break-words", TONE_TEXT[line.tone])}>{line.text}</dd>
          </div>
        ))}
      </dl>
      {sender.blocked && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          {sender.blocked.text}{" "}
          <Link href={sender.blocked.href} className="underline">
            {sender.blocked.link}
          </Link>
        </p>
      )}
    </li>
  );
}

function NetworkRow({
  network,
  overview,
  busy,
  readOnly,
  onToggle,
}: {
  network: DatalinkNetwork;
  overview: DatalinkNetworksOverview;
  busy: boolean;
  readOnly: boolean;
  onToggle: (sender: Sender, on: boolean) => void;
}) {
  const list = senders(network, overview);
  const more = installable(overview);
  const on = list.some((s) => s.chosen);
  return (
    <Card className="flex flex-col gap-4 p-5" data-testid={`datalink-${network.id}`}>
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <a href={network.website} target="_blank" rel="noreferrer" className="font-semibold hover:underline">
            {network.name}
          </a>
          <Chip {...networkState(network)} />
        </div>
        <p className="max-w-2xl text-sm text-muted-foreground">{network.summary}</p>
      </div>
      {list.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Send messages from</h3>
          <ul className="space-y-2">
            {list.map((s) => (
              <SenderRow
                key={s.app_id}
                sender={s}
                network={network}
                busy={busy}
                readOnly={readOnly}
                onToggle={(next) => onToggle(s, next)}
              />
            ))}
          </ul>
        </div>
      )}
      {more.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {list.length ? "These can send to it too, once installed: " : "Install a decoder to send to it: "}
          {more.map((d, i) => (
            <span key={d.app_id}>
              {i > 0 && ", "}
              <Link href={`/store/${d.app_id}`} className="underline">
                {d.name}
              </Link>
            </span>
          ))}
          .
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="max-w-2xl">
          {network.identified_by} {network.data_use}
        </span>
        {on && network.check_url && (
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

/** Networks besides Airframes that take ACARS, VDL2 and HFDL, from any decoder here. */
export function DatalinkNetworks({ demo }: { demo: boolean }) {
  const { available } = useApiStatusState();
  const query = useDatalinkNetworks(available && !demo);
  const update = useUpdateAppConfig();
  const client = useQueryClient();
  const { toast } = useToast();
  const [pending, setPending] = useState<{ network: DatalinkNetwork; sender: Sender; on: boolean } | null>(null);
  const [station, setStation] = useState("");
  const [error, setError] = useState("");
  // Covers the fresh read before the save too, so the dialog can't be
  // cancelled or confirmed again while a change is on its way.
  const [saving, setSaving] = useState(false);
  const data = demo ? demoDatalinkNetworks : query.data;

  const header = (
    <div className="space-y-1">
      <h2 className="text-lg font-semibold">Datalink networks</h2>
      <p className="text-sm text-muted-foreground">
        Networks besides Airframes that take ACARS, VDL2 and HFDL. Choose which of your decoders send to each one.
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
          message="Could not read the datalink networks. Whether anything is sent to them is unknown."
          onRetry={() => void query.refetch()}
        />
      </section>
    );
  }

  const other = pending && pending.sender.app_id !== "xng" ? pending.sender : null;
  const decoder = data.decoders?.find((d) => d.app_id === other?.app_id);
  // Decoders send under one ID; ask for it the first time.
  const asksStation = !!other && !!pending?.on && !data.station_id;

  async function apply() {
    if (!pending || demo || saving) return;
    const { network, sender, on } = pending;
    setError("");
    setSaving(true);
    try {
      // Read the picks again: another session may have changed them.
      const fresh = await datalinkNetworksApi.overview();
      const current = fresh.networks.find((n) => n.id === network.id);
      const next = nextNetworks(fresh.networks, network.id, on);
      if (next === null || !current) {
        throw new Error(`This device no longer lists ${network.name}. Reload the page and try again.`);
      }
      if (sender.app_id !== "xng") {
        const id = asksStation ? stationId(station) : undefined;
        if (id === null) throw new Error("Enter a station ID with letters, digits, - and _, for example XX-KSEA.");
        await datalinkNetworksApi.setDecoders(network.id, nextDecoders(current, sender.app_id, on), id);
        toast({
          title: on ? `Sending to ${network.name}` : `Stopped sending to ${network.name}`,
          description: on ? `Messages from ${sender.name} go out as they are decoded.` : `From ${sender.name}.`,
        });
        setPending(null);
        return;
      }
      await update.mutateAsync({ appId: "xng", env: { [DATALINK_NETWORKS_KEY]: next } });
      toast({
        title: on ? `Sending to ${network.name}` : `Stopped sending to ${network.name}`,
        description: "XNG restarted with the new setting.",
      });
      setPending(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the change. Try again.");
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
          message="Could not refresh the datalink networks. This is the last status read."
          onRetry={() => void query.refetch()}
        />
      )}
      {data.networks.map((n) => (
        <NetworkRow
          key={n.id}
          network={n}
          overview={data}
          busy={saving}
          readOnly={demo}
          onToggle={(sender, on) => {
            setError("");
            setPending({ network: n, sender, on });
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
              {pending &&
                (pending.on
                  ? `Send ${pending.sender.name} messages to ${pending.network.name}?`
                  : `Stop sending ${pending.sender.name} messages to ${pending.network.name}?`)}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending &&
                (decoder
                  ? confirmDecoderText(pending.network, decoder, pending.on)
                  : confirmText(pending.network, data, pending.on))}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {asksStation && (
            <div className="space-y-1.5">
              <Label htmlFor="datalink-station">Station ID</Label>
              <Input
                id="datalink-station"
                value={station}
                onChange={(e) => setStation(e.target.value)}
                placeholder="XX-KSEA"
                autoCapitalize="characters"
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">
                Your initials and the nearest airport work well. The mode is added to it, like XX-KSEA-ACARS.
              </p>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving || (asksStation && !stationId(station))}
              onClick={(e) => {
                e.preventDefault();
                void apply();
              }}
            >
              {saving ? (other ? "Saving…" : "Restarting XNG…") : pending?.on ? "Send" : "Stop sending"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
