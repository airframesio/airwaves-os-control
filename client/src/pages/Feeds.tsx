import { useEffect, useRef, useState, type ComponentType } from "react";
import FeedPicker from "@/components/FeedPicker";
import { Link, useLocation } from "wouter";
import { Activity, ArrowRight, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader, StatTile } from "@/components/PageHeader";
import DemoBadge from "@/components/DemoBadge";
import { LiveDataErrorNotice } from "@/components/DataStates";
import { ListItemSkeleton } from "@/components/LoadingSkeleton";
import { AirframesConnectionCard } from "@/components/xng/XngConnection";
import { DatalinkNetworks } from "@/components/feeds/DatalinkNetworks";
import { StatusChip } from "@/components/adsb/NetworkCard";
import { AdsbNetworksPanel } from "@/pages/AdsbNetworks";
import { AisNetworksPanel } from "@/pages/AisNetworks";
import {
  useAdsbNetworks,
  useAisNetworks,
  useAirplanesLiveStatus,
  useContainers,
  useDeleteFeed,
  useFeeds,
  useMessageStats,
  usePlaneWatchStatus,
} from "@/hooks/useAirwavesApi";
import { useApiStatusState } from "@/hooks/useApiStatus";
import { demoModeEnabled } from "@/lib/demoMode";
import { demoAdsbNetworks } from "@/lib/adsbNetworksDemo";
import { summary } from "@/lib/adsbNetworks";
import { demoAisNetworks } from "@/lib/aisNetworksDemo";
import { summary as aisSummary } from "@/lib/aisNetworks";
import { isNotFound } from "@/lib/api";
import { decodedRate, reviewSavedRoutes, savedEndpoint } from "@/lib/feedEvidence";

/**
 * Feeds is the one place for sharing: an overview, then a tab per kind of
 * network (ADS-B, AIS; others add their own entry).
 */
export type FeedTab = { id: string; label: string; path: string; Panel: ComponentType };

export const FEED_TABS: FeedTab[] = [
  { id: "overview", label: "Overview", path: "/feeds", Panel: FeedsOverview },
  { id: "adsb", label: "ADS-B networks", path: "/feeds/adsb", Panel: AdsbNetworksPanel },
  { id: "ais", label: "AIS networks", path: "/feeds/ais", Panel: AisNetworksPanel },
];

export default function Feeds() {
  const [location, setLocation] = useLocation();
  const { available, resolved } = useApiStatusState();
  const demo = demoModeEnabled && resolved && !available;
  const path = location.replace(/\/+$/, "") || "/feeds";
  const tab = FEED_TABS.find((t) => t.path === path) ?? FEED_TABS[0];
  // A tab stays mounted once visited, so work it started (a batch of sharing
  // changes on Overview) carries on while another tab is open.
  const [visited, setVisited] = useState<string[]>([tab.id]);
  if (!visited.includes(tab.id)) setVisited([...visited, tab.id]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Feeds"
        badge={<DemoBadge show={demo} />}
        description="Where this device sends its data, and whether each network is connected."
        actions={
          <Button asChild variant="outline">
            <Link href="/apps">My apps</Link>
          </Button>
        }
      />
      <Tabs
        value={tab.id}
        onValueChange={(id) => setLocation(FEED_TABS.find((t) => t.id === id)?.path ?? "/feeds")}
        className="space-y-6"
      >
        <div className="-mx-1 overflow-x-auto px-1">
          <TabsList>
            {FEED_TABS.map((t) => (
              <TabsTrigger key={t.id} value={t.id}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {FEED_TABS.filter((t) => t.id === tab.id || visited.includes(t.id)).map(({ id, Panel }) => (
          <TabsContent key={id} value={id} forceMount className="mt-0 data-[state=inactive]:hidden">
            <Panel />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}

function FeedsOverview() {
  const { available, resolved, refetch } = useApiStatusState();
  const containers = useContainers();
  const feeds = useFeeds();
  const stats = useMessageStats(60, 60);
  const feedsUnavailable = feeds.isError || feeds.isPaused;
  const remove = useDeleteFeed();
  const demo = demoModeEnabled && resolved && !available;
  const installed = new Set(containers.data?.map((c) => c.name.replaceAll("_", "-").replace(/^\/?airwaves-/, "")));
  // FeedPicker's route list is not a query. Reload it when the installed apps
  // change, as after a receiver install from the ADS-B tab.
  const installedKey = containers.data ? Array.from(installed).sort().join(",") : null;
  const seenKey = useRef<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (installedKey === null) return;
    if (seenKey.current !== null && seenKey.current !== installedKey) setRevision((n) => n + 1);
    seenKey.current = installedKey;
  }, [installedKey]);
  const ready = available && !containers.isPaused && !containers.isError && !!containers.data;
  const planeWatch = usePlaneWatchStatus(ready && installed.has("plane-watch"));
  const airplanes = useAirplanesLiveStatus(ready && installed.has("airplanes-live"));

  return (
    <div className="space-y-6">
      {(!resolved && !containers.isPaused) || (available && containers.isLoading) ? (
        <ListItemSkeleton />
      ) : !ready && !demo ? (
        <LiveDataErrorNotice
          message="Device status unavailable. Feed activity is unknown."
          onRetry={() => {
            void refetch();
            void containers.refetch();
            void feeds.refetch();
          }}
        />
      ) : (
        <>
          {!demo && (
            <div className="grid gap-3 sm:grid-cols-2">
              <StatTile
                icon={Activity}
                label="Decoded messages"
                unit="/min"
                value={decodedRate(stats.data?.per_minute.total, stats.isError || stats.isPaused || stats.failureCount > 0)}
                hint="Includes forwarded messages. Check network connections below."
              />
              <StatTile
                icon={Radio}
                label="Saved records"
                value={feedsUnavailable ? "—" : (feeds.data?.length ?? "—")}
                hint="Saving a destination alone does not start a feed."
              />
            </div>
          )}
          {!demo && <FeedPicker revision={revision} installed={installed} receivers={{
            "plane-watch": planeWatch.isSuccess && !planeWatch.failureCount ? planeWatch.data : undefined,
            "airplanes-live": airplanes.isSuccess && !airplanes.failureCount ? airplanes.data : undefined,
          }} />}
          <section className="space-y-3" data-testid="xng-airframes-feed">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">XNG to Airframes</h2>
              <Button asChild variant="outline" size="sm">
                <Link href={installed.has("xng") || demo ? "/airframes" : "/store/xng"}>
                  {installed.has("xng") || demo ? "Manage" : "Set up XNG"}
                </Link>
              </Button>
            </div>
            {installed.has("xng") || demo ? (
              <AirframesConnectionCard setup={{ installed: installed.has("xng"), demo }} />
            ) : (
              <p className="text-sm text-muted-foreground">
                Install XNG to see gateway sessions and per-mode counters.
              </p>
            )}
          </section>
          <DatalinkNetworks demo={demo} />
          <AdsbSummary demo={demo} />
          <AisSummary demo={demo} />
          {!demo && (
            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Saved destinations</h2>
              <p className="text-sm text-muted-foreground">
                These older records cannot verify delivery. Removing a record leaves app settings
                unchanged.
              </p>
              {feedsUnavailable ? (
                <LiveDataErrorNotice
                  message="Could not load saved destinations."
                  onRetry={() => void feeds.refetch()}
                />
              ) : feeds.isLoading ? (
                <ListItemSkeleton />
              ) : feeds.data?.length === 0 ? (
                <p className="text-sm">No saved destinations.</p>
              ) : (
                reviewSavedRoutes(feeds.data ?? [], installed).map(({ feed, reason }) => (
                  <Card key={feed.id} className="flex flex-row flex-wrap items-center gap-3 p-4">
                    <div className="min-w-0 flex-1 break-words">
                      <h3 className="font-medium">{feed.name}</h3>
                      <p className="text-sm text-muted-foreground">
                        {feed.app_id ?? "Unknown source"} · {savedEndpoint(feed)}
                      </p>
                      {reason && <p className="text-sm text-amber-700 dark:text-amber-300">{reason}</p>}
                    </div>
                    {reason && <Badge variant="outline">Needs review</Badge>}
                    <Badge variant="secondary">{feed.enabled ? "Saved only" : "Disabled"}</Badge>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Remove this saved record? This leaves any active app feed running.",
                          )
                        )
                          remove.mutate(feed.id);
                      }}
                    >
                      Remove record
                    </Button>
                  </Card>
                ))
              )}
              {remove.isError && <p role="alert">Could not remove the record. Try again.</p>}
            </section>
          )}
        </>
      )}
    </div>
  );
}

/** What the ADS-B networks tab holds, in one card. */
function AdsbSummary({ demo }: { demo: boolean }) {
  const { available } = useApiStatusState();
  const query = useAdsbNetworks(available && !demo);
  const data = demo ? demoAdsbNetworks : query.data;
  const fed = data?.networks.filter((n) => n.enabled) ?? [];
  const header = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">ADS-B networks</h2>
      <Button asChild variant="outline" size="sm">
        <Link href="/feeds/adsb">
          {data && !fed.length ? "Pick networks" : "All ADS-B networks"}
          <ArrowRight className="ml-1 h-4 w-4" />
        </Link>
      </Button>
    </div>
  );
  if (!data) {
    // Still loading, or an older manager with no network list (the tab says
    // so): nothing to show. Any other failure is said here.
    if (!query.isError || isNotFound(query.error)) return null;
    return (
      <section className="space-y-3" data-testid="adsb-summary">
        {header}
        <LiveDataErrorNotice
          message="Could not read the ADS-B networks. Their status is unknown."
          onRetry={() => void query.refetch()}
        />
      </section>
    );
  }
  const s = summary(data);
  const shown = fed.slice(0, 12);
  return (
    <section className="space-y-3" data-testid="adsb-summary">
      {header}
      {!demo && query.isRefetchError && (
        <LiveDataErrorNotice
          message="Could not refresh the ADS-B networks. This is the last status read."
          onRetry={() => void query.refetch()}
        />
      )}
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <span>
            <span className="text-lg font-semibold tabular-nums">{s.fed}</span>{" "}
            <span className="text-muted-foreground">fed {s.of}</span>
          </span>
          <span>
            <span className="text-lg font-semibold tabular-nums">{s.connected}</span>{" "}
            <span className="text-muted-foreground">connected</span>
          </span>
          <span>
            <span className="text-lg font-semibold tabular-nums">{s.mlat}</span>{" "}
            <span className="text-muted-foreground">MLAT in sync</span>
          </span>
          <span>
            <span className="text-lg font-semibold tabular-nums">{s.sent}</span>{" "}
            <span className="text-muted-foreground">sent</span>
          </span>
        </div>
        {fed.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {shown.map((n) => (
              <li key={n.id} className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm">
                <span className="font-medium">{n.name}</span>
                <StatusChip status={n.status} text={n.status_text} short />
              </li>
            ))}
            {fed.length > shown.length && (
              <li className="self-center text-sm text-muted-foreground">and {fed.length - shown.length} more</li>
            )}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            This device doesn't share ADS-B with any network yet. Pick from {data.networks.length} networks, most of
            which need no account.
          </p>
        )}
      </Card>
    </section>
  );
}

/** What the AIS networks tab holds, in one card. */
function AisSummary({ demo }: { demo: boolean }) {
  const { available } = useApiStatusState();
  const query = useAisNetworks(available && !demo);
  const data = demo ? demoAisNetworks : query.data;
  const fed = data?.networks.filter((n) => n.enabled || n.fed_by) ?? [];
  const header = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">AIS networks</h2>
      <Button asChild variant="outline" size="sm">
        <Link href="/feeds/ais">
          {data && !fed.length ? "Pick networks" : "All AIS networks"}
          <ArrowRight className="ml-1 h-4 w-4" />
        </Link>
      </Button>
    </div>
  );
  if (!data) {
    // Still loading, or an older manager with no AIS network list (the tab
    // says so): nothing to show. Any other failure is said here.
    if (!query.isError || isNotFound(query.error)) return null;
    return (
      <section className="space-y-3" data-testid="ais-summary">
        {header}
        <LiveDataErrorNotice
          message="Could not read the AIS networks. Their status is unknown."
          onRetry={() => void query.refetch()}
        />
      </section>
    );
  }
  const s = aisSummary(data);
  const shown = fed.slice(0, 12);
  return (
    <section className="space-y-3" data-testid="ais-summary">
      {header}
      {!demo && query.isRefetchError && (
        <LiveDataErrorNotice
          message="Could not refresh the AIS networks. This is the last status read."
          onRetry={() => void query.refetch()}
        />
      )}
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <span>
            <span className="text-lg font-semibold tabular-nums">{s.fed}</span>{" "}
            <span className="text-muted-foreground">fed {s.of}</span>
          </span>
          <span>
            <span className="text-lg font-semibold tabular-nums">{s.connected}</span>{" "}
            <span className="text-muted-foreground">working</span>
          </span>
          <span>
            <span className="text-lg font-semibold tabular-nums">{s.ships}</span>{" "}
            <span className="text-muted-foreground">ships</span>
          </span>
          <span>
            <span className="text-lg font-semibold tabular-nums">{s.sent}</span>{" "}
            <span className="text-muted-foreground">sent</span>
          </span>
        </div>
        {fed.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {shown.map((n) => (
              <li key={n.id} className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm">
                <span className="font-medium">{n.name}</span>
                {n.enabled ? (
                  <StatusChip status={n.status} text={n.status_text} short />
                ) : (
                  <StatusChip status="sending" text="Fed by xng" />
                )}
              </li>
            ))}
            {fed.length > shown.length && (
              <li className="self-center text-sm text-muted-foreground">and {fed.length - shown.length} more</li>
            )}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            This device doesn't share AIS with any network yet. Pick from {data.networks.length} ship tracking
            networks, aiscatcher.org included.
          </p>
        )}
      </Card>
    </section>
  );
}
