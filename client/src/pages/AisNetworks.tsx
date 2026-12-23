import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Activity, Anchor, Gauge, RadioTower, RefreshCw, Search, Send, Share2, Ship } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatTile } from "@/components/PageHeader";
import { LiveDataErrorNotice } from "@/components/DataStates";
import { ListItemSkeleton } from "@/components/LoadingSkeleton";
import { StatusChip } from "@/components/adsb/NetworkCard";
import AisNetworkCard from "@/components/ais/AisNetworkCard";
import AisSetupDialog from "@/components/ais/AisSetupDialog";
import { useAisNetworks } from "@/hooks/useAirwavesApi";
import { useApiStatusState } from "@/hooks/useApiStatus";
import { demoModeEnabled } from "@/lib/demoMode";
import { demoAisNetworks } from "@/lib/aisNetworksDemo";
import { formatRate } from "@/lib/adsbNetworks";
import { filterNetworks, formatPerMinute, summary, type Filter } from "@/lib/aisNetworks";
import { isNotFound, type AisNetworksOverview } from "@/lib/api";

/** The AIS tab of Feeds: every ship tracking network and what this device sends to each. */
export function AisNetworksPanel() {
  const { available, resolved, refetch } = useApiStatusState();
  const demo = demoModeEnabled && resolved && !available;
  const query = useAisNetworks(available);
  const data: AisNetworksOverview | undefined = demo ? demoAisNetworks : query.data;
  const [filter, setFilter] = useState<Filter | null>(null);
  const [search, setSearch] = useState("");
  const [setup, setSetup] = useState<{ open: boolean; preselect?: string }>({ open: false });
  // Feeds keeps a visited tab mounted, so close the setup when the tab is left.
  const [location] = useLocation();
  const onTab = location.replace(/\/+$/, "") === "/feeds/ais";
  useEffect(() => {
    if (!onTab) setSetup((s) => (s.open ? { open: false } : s));
  }, [onTab]);
  const s = summary(data);
  const fedAny = !!data && (data.totals.enabled > 0 || s.viaXng > 0);
  // Networks being fed come first; the full list when nothing is fed yet.
  const wanted: Filter = filter ?? (fedAny ? "fed" : "all");
  const activeFilter: Filter = wanted === "fed" && !fedAny ? "all" : wanted;
  const shown = data ? filterNetworks(data.networks, activeFilter, search) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Share the ships your receiver hears with the tracking networks you choose, and see whether data is going
          out to each one.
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
              ? "Update Airwaves OS to see AIS networks here."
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
              message="Could not refresh the AIS networks. Showing the last status read."
              onRetry={() => {
                void refetch();
                void query.refetch();
              }}
            />
          )}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatTile
              icon={Share2}
              label="Networks fed"
              value={s.fed}
              unit={s.of}
              hint={s.viaXng ? "Plus Airframes, fed by xng" : "Each one gets its own copy"}
            />
            <StatTile
              icon={Activity}
              label="Working"
              value={s.connected}
              tone={!data.totals.enabled ? "default" : s.allUp ? "good" : "warn"}
              hint={
                data.totals.enabled
                  ? s.allUp
                    ? "Every network is connected or sending"
                    : "Some need a look"
                  : s.viaXng
                    ? "Only Airframes, fed by xng"
                    : "Nothing fed yet"
              }
            />
            <StatTile icon={Ship} label="Ships" value={s.ships} hint="Heard since the feeder started" />
            <StatTile icon={Send} label="Data sent" value={s.sent} hint="To all AIS networks together" />
          </div>

          <RelaySummary overview={data} demo={demo} onSetup={() => setSetup({ open: true })} />

          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <Tabs value={activeFilter} onValueChange={(v) => setFilter(v as Filter)}>
              <TabsList>
                {fedAny && (
                  <TabsTrigger value="fed">Feeding ({data.totals.enabled + s.viaXng})</TabsTrigger>
                )}
                <TabsTrigger value="all">All ({data.networks.length})</TabsTrigger>
                <TabsTrigger value="open">No sign-up needed</TabsTrigger>
                <TabsTrigger value="account">Sign-up needed</TabsTrigger>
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
                <AisNetworkCard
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
            Status is read from the AIS Networks Feeder once a minute and kept for 24 hours. Networks fed over UDP
            don't answer, so their cards show what was sent; uploads and the hub report back.
            {data.sampled_at && ` Last read ${new Date(data.sampled_at).toLocaleTimeString()}.`}
          </p>
        </>
      )}

      {data && !demo && (
        <AisSetupDialog
          open={setup.open}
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

function RelaySummary({ overview, demo, onSetup }: { overview: AisNetworksOverview; demo: boolean; onSetup: () => void }) {
  const r = overview.relay;
  if (!r.installed) {
    return (
      <Card className="flex flex-col gap-4 border-primary/30 bg-primary/5 p-5 md:flex-row md:items-center md:justify-between">
        <div className="flex gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15">
            <Anchor className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h3 className="font-semibold">Feed {overview.totals.available} networks from one app</h3>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              The AIS Networks Feeder shares what xng or AIS-catcher decode with any of these networks, aiscatcher.org
              included. A few take data from anyone; most give you a port or key when you add your station on their
              site.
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
            <Anchor className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h3 className="font-semibold">AIS Networks Feeder</h3>
            <p className="text-sm text-muted-foreground">
              Feeding {overview.totals.enabled} network{overview.totals.enabled === 1 ? "" : "s"}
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
                  ? "Can't reach its AIS source"
                  : "Running"
            }
          />
          <Button variant="outline" size="sm" asChild>
            <Link href="/apps">My apps</Link>
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 border-t border-border/60 pt-4 md:grid-cols-4">
        <Fact icon={RadioTower} label="AIS source" value={r.source ? `${r.source.host}:${r.source.port}` : "—"} />
        <Fact icon={Ship} label="Ships" value={r.vessels != null ? `${r.vessels}` : "—"} />
        <Fact icon={Gauge} label="Messages" value={formatPerMinute(r.messages_per_min)} />
        <Fact icon={Send} label="Sent" value={formatRate(r.sent_bytes_per_s)} hint="to all its networks" />
      </div>
      {r.problems.length > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-300">{r.problems.join(" ")}</p>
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
