import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Activity, Crosshair, Gauge, Plane, RadioTower, RefreshCw, Search, Send, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatTile } from "@/components/PageHeader";
import { LiveDataErrorNotice } from "@/components/DataStates";
import { ListItemSkeleton } from "@/components/LoadingSkeleton";
import NetworkCard, { StatusChip } from "@/components/adsb/NetworkCard";
import RelaySetupDialog from "@/components/adsb/RelaySetupDialog";
import { useAdsbNetworks } from "@/hooks/useAirwavesApi";
import { useApiStatusState } from "@/hooks/useApiStatus";
import { demoModeEnabled } from "@/lib/demoMode";
import { demoAdsbNetworks } from "@/lib/adsbNetworksDemo";
import { filterNetworks, formatRate, summary, type Filter } from "@/lib/adsbNetworks";
import { isNotFound, type AdsbNetworksOverview } from "@/lib/api";
import { onReveal, takeReveal } from "@/lib/revealNetwork";

/**
 * The ADS-B networks tab of Feeds: every network, its state on this device,
 * and the picker for the ADS-B Networks Feeder.
 */
export function AdsbNetworksPanel() {
  const { available, resolved, refetch } = useApiStatusState();
  const demo = demoModeEnabled && resolved && !available;
  const query = useAdsbNetworks(available);
  const data: AdsbNetworksOverview | undefined = demo ? demoAdsbNetworks : query.data;
  const [filter, setFilter] = useState<Filter | null>(() => (takeReveal() ? "all" : null));
  const [search, setSearch] = useState("");
  // A link to one network's card shows them all, so the card is there.
  useEffect(
    () =>
      onReveal(() => {
        setFilter("all");
        setSearch("");
      }),
    [],
  );
  const [setup, setSetup] = useState<{ open: boolean; preselect?: string }>({ open: false });
  // Feeds keeps a visited tab mounted; the setup dialog closes when its tab is left.
  const [location] = useLocation();
  const onTab = location.replace(/\/+$/, "") === "/feeds/adsb";

  const s = summary(data);
  const fedAny = !!data && data.totals.enabled > 0;
  // Networks being fed come first; the full list when nothing is fed yet.
  const wanted: Filter = filter ?? (fedAny ? "fed" : "all");
  const activeFilter: Filter = wanted === "fed" && !fedAny ? "all" : wanted;
  const shown = data ? filterNetworks(data.networks, activeFilter, search) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Share your ADS-B with the flight tracking networks you choose, and see whether each one is connected.
        </p>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" size="icon" aria-label="Refresh" disabled={demo || query.isFetching} onClick={() => void query.refetch()}>
            <RefreshCw className={query.isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
          </Button>
          <Button disabled={demo || !data} onClick={() => setSetup({ open: true })}>
            <Share2 className="mr-1.5 h-4 w-4" />
            {data?.relay.installed ? "Choose networks" : "Start feeding"}
          </Button>
        </div>
      </div>

      {!demo && (!resolved || (available && query.isLoading)) ? (
        <ListItemSkeleton />
      ) : !data ? (
        <LiveDataErrorNotice
          message={
            isNotFound(query.error)
              ? "Update Airwaves OS to see ADS-B networks here."
              : "Could not reach the device. Network status is unknown."
          }
          onRetry={() => {
            void refetch();
            void query.refetch();
          }}
        />
      ) : (
        <>
          {!demo && query.isRefetchError && (
            <LiveDataErrorNotice
              message="Could not refresh the ADS-B networks. Showing the last status read."
              onRetry={() => {
                void refetch();
                void query.refetch();
              }}
            />
          )}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatTile icon={Share2} label="Networks fed" value={s.fed} unit={s.of} hint="Each one gets its own copy" />
            <StatTile
              icon={Activity}
              label="Connected"
              value={s.connected}
              tone={!fedAny ? "default" : s.allUp ? "good" : "warn"}
              hint={fedAny ? (s.allUp ? "Every network is connected" : "Some need a look") : "Nothing fed yet"}
            />
            <StatTile icon={Crosshair} label="MLAT in sync" value={s.mlat} hint="Networks timing your receiver" />
            <StatTile icon={Send} label="Data sent" value={s.sent} hint="All ADS-B feeders together" />
          </div>

          <RelaySummary overview={data} demo={demo} onSetup={() => setSetup({ open: true })} />

          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <Tabs value={activeFilter} onValueChange={(v) => setFilter(v as Filter)}>
              <TabsList>
                {fedAny && <TabsTrigger value="fed">Feeding ({data.totals.enabled})</TabsTrigger>}
                <TabsTrigger value="all">All ({data.networks.length})</TabsTrigger>
                <TabsTrigger value="open">No account needed</TabsTrigger>
                <TabsTrigger value="account">Account or key</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="relative md:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input className="pl-8" placeholder="Search networks or regions" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>

          {shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">No network matches.</p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {shown.map((n) => (
                <NetworkCard
                  key={n.id}
                  network={n}
                  demo={demo}
                  onAdd={(id) => setSetup({ open: true, preselect: id })}
                  onChange={() => setSetup({ open: true })}
                />
              ))}
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            Connected means the feeder on this device holds a connection to the network; it is read once a minute
            and kept for 24 hours. A network that "sees a feed from this address" checked it from its side, by your
            public address.
            {data.sampled_at && ` Last read ${new Date(data.sampled_at).toLocaleTimeString()}.`}
          </p>
        </>
      )}

      {data && !demo && (
        <RelaySetupDialog
          open={setup.open}
          active={onTab}
          preselect={setup.preselect}
          overview={data}
          onOpenChange={(open) => {
            setSetup({ open });
            if (!open) void query.refetch();
          }}
        />
      )}
    </div>
  );
}

function RelaySummary({ overview, demo, onSetup }: { overview: AdsbNetworksOverview; demo: boolean; onSetup: () => void }) {
  const r = overview.relay;
  const relayCount = overview.networks.filter((n) => n.feed === "relay").length;
  if (!r.installed) {
    return (
      <Card className="flex flex-col gap-4 border-primary/30 bg-primary/5 p-5 md:flex-row md:items-center md:justify-between">
        <div className="flex gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15">
            <RadioTower className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h2 className="font-semibold">Feed {relayCount} networks from one app</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              The ADS-B Networks Feeder sends your ADS-B to any of these networks, with MLAT where they offer it. Most
              need no account or key. Networks that need their own client have a Set up button on their card.
            </p>
          </div>
        </div>
        <Button disabled={demo} onClick={onSetup}>
          <Share2 className="mr-1.5 h-4 w-4" />
          Pick networks
        </Button>
      </Card>
    );
  }
  const status = r.state !== "running" ? "stopped" : r.source && !r.source.reachable ? "disconnected" : "connected";
  return (
    <Card className="flex flex-col gap-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15">
            <RadioTower className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h2 className="font-semibold">ADS-B Networks Feeder</h2>
            <p className="text-sm text-muted-foreground">
              Feeding {r.networks.length} network{r.networks.length === 1 ? "" : "s"}
              {r.mlat_networks.length > 0 && `, MLAT with ${r.mlat_networks.length}`}
              {r.feeder_name && ` as ${r.feeder_name}`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <StatusChip
            status={status}
            text={
              status === "stopped"
                ? `Feeder ${r.state ?? "not running"}`
                : status === "disconnected"
                  ? "Can't reach its ADS-B source"
                  : "Running"
            }
          />
          <Button variant="outline" size="sm" asChild>
            <Link href="/apps">My apps</Link>
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 border-t border-border/60 pt-4 md:grid-cols-4">
        <Fact icon={RadioTower} label="ADS-B source" value={r.source ? `${r.source.host}:${r.source.port}` : "—"} hint={r.uat_source ? `UAT: ${r.uat_source.host}:${r.uat_source.port}` : undefined} />
        <Fact icon={Plane} label="Aircraft" value={r.aircraft != null ? `${r.aircraft}` : "—"} hint={r.aircraft_with_position != null ? `${r.aircraft_with_position} with position` : undefined} />
        <Fact icon={Gauge} label="Messages" value={r.messages_per_s != null ? `${Math.round(r.messages_per_s)}/s` : "—"} />
        <Fact icon={Send} label="Sent" value={formatRate(r.sent_bytes_per_s)} hint="to all its networks" />
      </div>
      {r.state === "running" && r.uat_source && !r.uat_source.reachable && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          Can't reach the UAT source, so only 1090 MHz aircraft are fed.
        </p>
      )}
      {r.mlat_problems.length > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          MLAT: {r.mlat_problems.join(" ")}{" "}
          <Link href="/settings" className="underline">
            Station location
          </Link>
        </p>
      )}
      {!demo && (
        <div>
          <Button variant="outline" size="sm" onClick={onSetup}>
            Change networks
          </Button>
        </div>
      )}
    </Card>
  );
}

function Fact({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      <div className="mt-1 truncate font-mono text-sm">{value}</div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}
