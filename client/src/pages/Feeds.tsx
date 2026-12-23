import { useState } from "react";
import ReceiverSetup from "@/components/planewatch/ReceiverSetup";
import FeedPicker from "@/components/FeedPicker";
import { Link } from "wouter";
import { Activity, ArrowUpRight, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { PageHeader, StatTile } from "@/components/PageHeader";
import DemoBadge from "@/components/DemoBadge";
import { LiveDataErrorNotice } from "@/components/DataStates";
import { ListItemSkeleton } from "@/components/LoadingSkeleton";
import { AirframesConnectionCard } from "@/components/xng/XngConnection";
import {
  useAirplanesLiveStatus,
  useContainers,
  useDeleteFeed,
  useFeeds,
  useMessageStats,
  usePlaneWatchStatus,
} from "@/hooks/useAirwavesApi";
import { useApiStatusState } from "@/hooks/useApiStatus";
import { demoModeEnabled } from "@/lib/demoMode";
import { decodedRate, receiverEvidence, reviewSavedRoutes, savedEndpoint, type ReceiverStatus } from "@/lib/feedEvidence";

function ReceiverCard({
  title,
  href,
  query,
  sharedAddress = false,
}: {
  title: string;
  href: string;
  query: {
    data?: ReceiverStatus;
    isLoading: boolean;
    isError: boolean;
    isPaused: boolean;
    failureCount: number;
    dataUpdatedAt: number;
  };
  sharedAddress?: boolean;
}) {
  const status = query.data;
  const unavailable = query.isError || query.isPaused || query.failureCount > 0;
  return (
    <Card className="gap-2 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">{title}</h3>
        <Button asChild variant="outline" size="sm">
          <Link href={href}>Manage</Link>
        </Button>
      </div>
      <div className="text-sm font-medium">
        {query.isLoading
          ? "Checking…"
          : receiverEvidence(status, unavailable, Date.now() - query.dataUpdatedAt)}
      </div>
      <p className="text-sm text-muted-foreground">
        {sharedAddress
          ? "Airplanes.live checks your public IP. Another receiver on the same network can appear here."
          : "Plane.Watch checks the connection for this feeder key."}
      </p>
      {status?.checked_at && !unavailable && Number.isFinite(Date.parse(status.checked_at)) && (
        <p className="text-xs text-muted-foreground">
          Last check (device clock) · {new Date(status.checked_at).toLocaleString()}
        </p>
      )}
    </Card>
  );
}

export default function Feeds() {
  const { available, resolved, refetch } = useApiStatusState();
  const containers = useContainers();
  const [revision, refresh] = useState(0);
  const installedReceiver = () => { refresh(n => n + 1); void containers.refetch(); };
  const feeds = useFeeds();
  const stats = useMessageStats(60, 60);
  const feedsUnavailable = feeds.isError || feeds.isPaused;
  const remove = useDeleteFeed();
  const demo = demoModeEnabled && resolved && !available;
  const installed = new Set(containers.data?.map((c) => c.name.replaceAll("_", "-").replace(/^\/?airwaves-/, "")));
  const ready = available && !containers.isPaused && !containers.isError && !!containers.data;
  const planeWatch = usePlaneWatchStatus(ready && installed.has("plane-watch"));
  const airplanes = useAirplanesLiveStatus(ready && installed.has("airplanes-live"));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Feeds"
        badge={<DemoBadge show={demo} />}
        description="Check network connections and manage sharing in each app."
        actions={
          <Button asChild variant="outline">
            <Link href="/apps">My apps</Link>
          </Button>
        }
      />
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
          {!demo && <FeedPicker revision={revision} receivers={{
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
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">ADS-B networks</h2>
              <Button asChild variant="outline" size="sm">
                <Link href="/adsb-networks">
                  All ADS-B networks
                  <ArrowUpRight className="ml-1 h-4 w-4" />
                </Link>
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              Connection, MLAT and uptime for every network you feed, and setup for the rest, are on the ADS-B
              networks page.
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              {installed.has("plane-watch") && !demo ? (
                <ReceiverCard title="Plane.Watch" href="/plane-watch" query={planeWatch} />
              ) : demo ? (
                <SetupLink id="plane-watch" name="Plane.Watch" />
              ) : (
                <ReceiverSetup onInstalled={installedReceiver} id="plane-watch" name="Plane.Watch" />
              )}
              {installed.has("airplanes-live") && !demo ? (
                <ReceiverCard title="Airplanes.live" href="/apps" query={airplanes} sharedAddress />
              ) : demo ? (
                <SetupLink id="airplanes-live" name="Airplanes.live" />
              ) : (
                <ReceiverSetup onInstalled={installedReceiver} id="airplanes-live" name="Airplanes.live" />
              )}
            </div>
          </section>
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

function SetupLink({ id, name }: { id: string; name: string }) {
  return (
    <Button asChild variant="outline" className="justify-between">
      <Link href={"/store/" + id}>
        Set up {name}
        <ArrowUpRight className="h-4 w-4" />
      </Link>
    </Button>
  );
}
