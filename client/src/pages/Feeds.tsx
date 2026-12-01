import { useState } from "react";
import { Link } from "wouter";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  ArrowUpRight,
  Globe,
  Plus,
  Trash2,
  Server,
  Radio,
  Network,
  Settings,
  Edit,
  Plane,
  Ship,
  Check,
  Cast,
  Zap,
  Activity,
  Info,
  BarChart3,
} from "lucide-react";
import { mockFeeds, mockApps } from "@/lib/mockData";
import { demoModeEnabled } from "@/lib/demoMode";
import { cn } from "@/lib/utils";
import {
  useAppCatalog,
  useConfig,
  useContainers,
  useFeeds,
  useMessageStats,
  useUpsertFeed,
  useDeleteFeed,
} from "@/hooks/useAirwavesApi";
import { useApiStatus } from "@/hooks/useApiStatus";
import DemoBadge from "@/components/DemoBadge";
import { LiveDataErrorNotice, EmptyState } from "@/components/DataStates";
import { ListItemSkeleton } from "@/components/LoadingSkeleton";
import { useToast } from "@/hooks/use-toast";
import { StatTile } from "@/components/PageHeader";
import { isTrue, recordedXngEnv } from "@/components/xng/xngModel";

/** A TCP/UDP port: digits only, 1 to 65535. */
function parsePort(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n >= 1 && n <= 65535 ? n : null;
}

const getFeedTypeDetails = (type: string) => {
  switch (type) {
    case "dedicated_app":
      return {
        label: "Dedicated app",
        icon: Server,
        variant: "default" as const,
        actionLabel: "Manage app",
        bgClass: "bg-primary/5 border-primary/20",
      };
    case "integrated_option":
      return {
        label: "Integrated",
        icon: Radio,
        variant: "secondary" as const,
        actionLabel: "Configure",
        bgClass: "bg-secondary/10 border-secondary/20",
      };
    case "raw_stream":
      return {
        label: "Raw stream",
        icon: Network,
        variant: "outline" as const,
        actionLabel: "Edit connection",
        bgClass: "bg-muted/30 border-border/50",
      };
    case "audio_stream":
      return {
        label: "Audio stream",
        icon: Cast,
        variant: "secondary" as const,
        actionLabel: "Manage stream",
        bgClass: "bg-blue-500/5 border-blue-500/10",
      };
    default:
      return {
        label: "Unknown",
        icon: Globe,
        variant: "secondary" as const,
        actionLabel: "Manage",
        bgClass: "bg-muted",
      };
  }
};

const aggregators = [
  {
    id: "fr24",
    name: "FlightRadar24",
    icon: Plane,
    type: "dedicated",
    fixedDest: true,
    description: "World's most popular flight tracker.",
    categories: ["aviation"],
  },
  {
    id: "fa",
    name: "FlightAware",
    icon: Plane,
    type: "dedicated",
    fixedDest: true,
    description: "Global aviation software and data services.",
    categories: ["aviation"],
  },
  {
    id: "airframes",
    name: "Airframes.io",
    icon: Plane,
    type: "connector",
    fixedDest: false,
    defaultDest: "feed.airframes.io:5550",
    description: "Open protocol aviation data aggregator.",
    categories: ["aviation"],
  },
  {
    id: "planewatch",
    name: "Plane.Watch",
    icon: Plane,
    type: "dedicated",
    fixedDest: true,
    description: "Community flight tracking network with MLAT.",
    categories: ["aviation"],
  },
  {
    id: "mt",
    name: "MarineTraffic",
    icon: Ship,
    type: "connector",
    fixedDest: false,
    defaultDest: "5.9.207.224:5321",
    description: "Global ship tracking intelligence.",
    categories: ["maritime"],
  },
  {
    id: "custom",
    name: "Custom Destination",
    icon: Network,
    type: "raw",
    fixedDest: false,
    description: "Send raw data to a custom IP and port.",
    categories: ["aviation", "maritime", "system", "utility", "satcom"],
  },
];

const feedCategoryFor = (id: string, category: string) => {
  if (id.includes("ais") || id.includes("ship")) return "maritime";
  if (id.includes("sat")) return "satcom";
  if (id.includes("rtl-433") || id.includes("rtl_433")) return "utility";
  if (
    category === "decoder" ||
    category === "visualization" ||
    category === "feeder"
  )
    return "aviation";
  return category;
};

export default function Feeds() {
  const apiAvailable = useApiStatus();
  const { data: liveFeeds, isLoading: feedsLoading, isError: feedsError, refetch: refetchFeeds } = useFeeds();
  // A feed's rate is its source app's decoded messages per minute; the
  // manager doesn't sit in the path to the destination, so bytes sent are
  // not measured.
  const { data: messageStats } = useMessageStats(60, 60);
  const sourceRate = (appId: string) => messageStats?.per_minute.by_decoder[appId] ?? 0;
  const { data: catalogApps } = useAppCatalog();
  const { data: containers } = useContainers();
  const upsertFeed = useUpsertFeed();
  const deleteFeedMutation = useDeleteFeed();

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [selectedAggregator, setSelectedAggregator] =
    useState<string>("custom");
  const [selectedSource, setSelectedSource] = useState<string>("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [protocol, setProtocol] = useState<"tcp" | "udp">("tcp");
  const [sharingKey, setSharingKey] = useState("");
  const { toast } = useToast();

  const installedIds = new Set(
    (containers ?? []).map((c) =>
      c.name.replace(/^airwaves-/, "").replace(/^\//, ""),
    ),
  );

  // xng feeds Airframes itself (Feed Airframes page), so that feed is not in
  // the manager's feed list; show it here so the page matches what is sent.
  const { data: config } = useConfig();
  const xngEnv = recordedXngEnv(config?.apps);
  const xngContainer = (containers ?? []).find(
    (c) => c.name.replace(/^\//, "") === "airwaves-xng",
  );
  const xngFeed =
    xngContainer && isTrue(xngEnv.XNG_FEED_AIRFRAMES, true)
      ? {
          stationId: xngEnv.XNG_STATION_ID ?? "",
          state: xngContainer.state,
          status: xngContainer.status,
          rate: Math.round(sourceRate("xng")),
        }
      : null;
  // A container that keeps restarting shows "Up 15 seconds" while running.
  const xngRestarting =
    !!xngFeed &&
    (xngFeed.state === "restarting" ||
      /^up (less than a|\d+) seconds?/i.test(xngFeed.status));
  const xngSending = !!xngFeed && xngFeed.state === "running" && !xngRestarting;
  const liveSourceApps = (catalogApps ?? [])
    .filter(
      (app) =>
        installedIds.has(app.id) || installedIds.has(app.id.replace("-", "_")),
    )
    .filter((app) =>
      (app.outputs ?? []).some((output) =>
        ["messages", "tracking", "audio", "raw"].includes(output.kind),
      ),
    )
    .map((app) => ({
      id: app.id,
      name: app.name,
      category: feedCategoryFor(app.id, app.category),
      hasOutput: true,
    }));
  const sourceApps =
    liveSourceApps.length > 0
      ? liveSourceApps
      : demoModeEnabled
        ? mockApps.filter((app) => app.hasOutput)
        : [];
  const selectedApp = sourceApps.find((app) => app.id === selectedSource);
  const activeAggregator = aggregators.find((a) => a.id === selectedAggregator);

  // Map live feeds into the format the UI expects, fall back to mock
  const feeds =
    liveFeeds
      ? liveFeeds.map((f) => ({
          id: f.id,
          name: f.name,
          type: f.feed_type as any,
          protocol: f.protocol as any,
          host: f.host,
          destination: f.host,
          port: f.port,
          status: f.enabled
            ? ("connected" as const)
            : ("disconnected" as const),
          messageRate: f.enabled && f.app_id ? Math.round(sourceRate(f.app_id)) : 0,
          bandwidth: null as number | null,
          appId: f.app_id ?? "",
        }))
      : demoModeEnabled
        ? mockFeeds
        : [];


  // Filter aggregators based on selected app category
  const availableAggregators = selectedApp
    ? aggregators.filter((agg) => agg.categories.includes(selectedApp.category))
    : aggregators;

  const handleSourceChange = (appId: string) => {
    setSelectedSource(appId);
    const app = sourceApps.find((a) => a.id === appId);

    // Reset aggregator selection if current one is not valid for new app
    if (app) {
      const validAggregators = aggregators.filter((agg) =>
        agg.categories.includes(app.category),
      );
      if (!validAggregators.find((a) => a.id === selectedAggregator)) {
        // Default to the first dedicated/connector option if available, otherwise custom
        const defaultAgg =
          validAggregators.find((a) => a.type !== "raw") || validAggregators[0];
        if (defaultAgg) {
          handleAggregatorChange(defaultAgg.id);
        }
      }
    }
  };

  const handleAggregatorChange = (id: string) => {
    setSelectedAggregator(id);
    const agg = aggregators.find((a) => a.id === id);
    if (agg) {
      if (agg.defaultDest) {
        const [h, p] = agg.defaultDest.split(":");
        setHost(h);
        setPort(p);
      } else {
        setHost("");
        setPort("");
      }
      setProtocol(agg.id === "mt" || agg.id === "custom" ? "udp" : "tcp");
    }
  };

  const portInvalid =
    !activeAggregator?.fixedDest && port.trim() !== "" && parsePort(port) === null;

  const handleCreateFeed = () => {
    if (!selectedSource || !activeAggregator) {
      toast({ title: "Pick a source app and a destination", variant: "destructive" });
      return;
    }
    const fixed = activeAggregator.fixedDest;
    const nextHost = fixed ? activeAggregator.id : host.trim();
    const nextPort = fixed ? 0 : parsePort(port);
    if (!fixed && !nextHost) {
      toast({ title: "Enter a destination host", variant: "destructive" });
      return;
    }
    if (nextPort === null) {
      toast({
        title: "Invalid port",
        description: `"${port.trim()}" is not a port number. Use a whole number from 1 to 65535.`,
        variant: "destructive",
      });
      return;
    }
    const apiKey = activeAggregator.id === "fr24" ? sharingKey.trim() : "";

    upsertFeed.mutate(
      {
        id: `${selectedSource}-${activeAggregator.id}`,
        name: `${selectedApp?.name ?? selectedSource} to ${activeAggregator.name}`,
        feed_type:
          activeAggregator.type === "raw"
            ? "raw_stream"
            : activeAggregator.type === "dedicated"
              ? "dedicated_app"
              : "integrated_option",
        protocol,
        host: nextHost,
        port: nextPort,
        enabled: true,
        app_id: selectedSource,
        ...(apiKey ? { api_key: apiKey } : {}),
      },
      {
        onSuccess: () => {
          setIsAddOpen(false);
          setSelectedSource("");
          setHost("");
          setPort("");
          setSharingKey("");
        },
        onError: (err) => {
          toast({
            title: "Could not create feed",
            description: err instanceof Error ? err.message : String(err),
            variant: "destructive",
          });
        },
      },
    );
  };

  // Stats calculation
  const totalFeeds = feeds.length + (xngFeed ? 1 : 0);
  const activeFeeds =
    feeds.filter((f) => f.status === "connected").length + (xngSending ? 1 : 0);
  const totalRate =
    feeds.reduce((acc, f) => acc + (f.messageRate || 0), 0) + (xngSending ? xngFeed.rate : 0);
  const totalBandwidth = feeds.reduce(
    (acc, f) => acc + ((f as any).bandwidth || 0),
    0,
  );

  return (
    <div className="space-y-6">
      {/* Header Section with Stats */}
      <div className="flex flex-col md:flex-row gap-4 md:items-end justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">Feeds <DemoBadge show={demoModeEnabled && !apiAvailable} /></h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Send what your apps decode to the community networks you choose, to
            your own servers, or to other apps on your network.
          </p>
        </div>

        <div className="flex gap-4">
          <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
            <DialogTrigger asChild>
              <Button className="gap-2">
                <Plus className="w-4 h-4" /> New feed
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl">
              <DialogHeader>
                <DialogTitle>Add data feed</DialogTitle>
                <DialogDescription>
                  Configure a new data stream from your receivers to an external
                  destination.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-6 py-4">
                {/* Source Selection */}
                <div className="space-y-3">
                  <Label className="text-base font-medium">
                    1. Select Data Source
                  </Label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <Select
                      value={selectedSource}
                      onValueChange={handleSourceChange}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Select a running application…" />
                      </SelectTrigger>
                      <SelectContent>
                        {sourceApps.map((app) => (
                          <SelectItem key={app.id} value={app.id}>
                            <div className="flex items-center gap-2">
                              {/* Icon rendering is tricky in SelectItem without the component instance, but we can use text */}
                              <span className="font-medium">{app.name}</span>
                              <span className="text-xs text-muted-foreground">
                                ({app.category})
                              </span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-sm text-muted-foreground flex items-center h-full">
                      Choose which application's data output you want to share.
                    </p>
                  </div>
                </div>

                {/* Destination Selection */}
                <div className="space-y-3">
                  <Label className="text-base font-medium">
                    2. Select Destination
                  </Label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {availableAggregators.map((agg) => {
                      const Icon = agg.icon;
                      return (
                        <div
                          key={agg.id}
                          className={cn(
                            "cursor-pointer rounded-lg border p-4 hover:border-primary transition-all relative",
                            selectedAggregator === agg.id
                              ? "border-primary bg-primary/5 ring-1 ring-primary"
                              : "border-border bg-card",
                          )}
                          onClick={() => handleAggregatorChange(agg.id)}
                        >
                          {selectedAggregator === agg.id && (
                            <div className="absolute top-2 right-2 text-primary">
                              <Check className="w-4 h-4" />
                            </div>
                          )}
                          <Icon className="w-6 h-6 mb-2 text-muted-foreground" />
                          <div className="font-medium text-sm">{agg.name}</div>
                          <div className="text-xs text-muted-foreground mt-1 line-clamp-2">
                            {agg.description}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Configuration Fields */}
                <div className="space-y-4 rounded-lg border border-border/50 bg-muted/20 p-4">
                  <h3 className="font-medium text-sm uppercase tracking-wide text-muted-foreground mb-3">
                    Configuration
                  </h3>

                  {activeAggregator?.fixedDest ? (
                    <div className="flex items-center gap-3 p-3 bg-blue-500/10 border border-blue-500/20 rounded-md text-sm text-blue-500">
                      <Server className="w-4 h-4" />
                      <div>
                        This feed uses a <strong>dedicated client</strong>. The
                        destination is managed automatically by the{" "}
                        {activeAggregator.name} software.
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Destination host / IP</Label>
                        <Input
                          value={host}
                          onChange={(e) => setHost(e.target.value)}
                          placeholder="e.g. 1.2.3.4"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Port</Label>
                        <Input
                          value={port}
                          onChange={(e) => setPort(e.target.value)}
                          placeholder="e.g. 30005"
                          inputMode="numeric"
                          aria-invalid={portInvalid}
                          className={portInvalid ? "border-destructive focus-visible:ring-destructive" : undefined}
                        />
                        {portInvalid && (
                          <p className="text-xs text-destructive">
                            Use a whole number from 1 to 65535.
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Additional fields based on type */}
                  {activeAggregator?.id === "fr24" && (
                    <div className="space-y-2">
                      <Label>Sharing key</Label>
                      <Input
                        value={sharingKey}
                        onChange={(e) => setSharingKey(e.target.value)}
                        placeholder="Enter your FR24 sharing key…"
                        autoComplete="off"
                      />
                      <p className="text-xs text-muted-foreground">
                        Leave empty to register a new key.
                      </p>
                    </div>
                  )}

                  {!activeAggregator?.fixedDest && (
                    <div className="space-y-2">
                      <Label>Protocol</Label>
                      <RadioGroup
                        value={protocol}
                        onValueChange={(v) => setProtocol(v as "tcp" | "udp")}
                        className="flex gap-4"
                      >
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="tcp" id="tcp" />
                          <Label htmlFor="tcp">TCP</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="udp" id="udp" />
                          <Label htmlFor="udp">UDP</Label>
                        </div>
                      </RadioGroup>
                    </div>
                  )}
                </div>
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setIsAddOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={handleCreateFeed}
                  disabled={
                    upsertFeed.isPending ||
                    !selectedSource ||
                    (!activeAggregator?.fixedDest &&
                      (!host.trim() || !port.trim() || portInvalid))
                  }
                >
                  {upsertFeed.isPending ? "Creating…" : "Create feed"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Feeds" icon={Network} value={totalFeeds} />
        <StatTile label={liveFeeds ? "Enabled" : "Connected"} icon={Zap} value={activeFeeds} />
        <StatTile label="Rate" icon={BarChart3} value={totalRate} unit="/ min" />
        {liveFeeds ? (
          <StatTile
            label="Sending apps"
            icon={Activity}
            value={
              new Set([
                ...feeds.filter((f) => f.status === "connected").map((f) => f.appId),
                ...(xngSending ? ["xng"] : []),
              ]).size
            }
          />
        ) : (
          <StatTile label="Bandwidth" icon={Activity} value={totalBandwidth.toFixed(1)} unit="kbps" />
        )}
      </div>


      <div className="space-y-4">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-lg font-semibold tracking-tight">
            Your feeds
          </h2>
          <Button
            variant="ghost"
            size="sm"
            className="gap-2 text-muted-foreground"
          >
            <Settings className="w-4 h-4" /> Manage defaults
          </Button>
        </div>

        {apiAvailable && feedsError && (
          <LiveDataErrorNotice
            message="Couldn't load feeds from the device."
            onRetry={() => refetchFeeds()}
          />
        )}

        {apiAvailable && feedsLoading && (
          <div className="space-y-3">
            <ListItemSkeleton />
            <ListItemSkeleton />
            <ListItemSkeleton />
          </div>
        )}

        {xngFeed && (
          <Card
            className="flex flex-col md:flex-row items-stretch p-0 overflow-hidden border-border/60 bg-secondary/10"
            data-testid="xng-airframes-feed"
          >
            <div
              className={cn(
                "w-1.5 md:h-auto h-1.5 shrink-0",
                xngSending ? "bg-green-500" : "bg-destructive",
              )}
            />
            <div className="flex-1 p-5 flex flex-col md:flex-row items-start md:items-center gap-5">
              <div className="w-12 h-12 rounded-xl bg-background border border-border flex items-center justify-center shrink-0 shadow-sm">
                <Radio className="w-6 h-6 text-foreground" />
              </div>
              <div className="flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="font-semibold text-lg">xng to Airframes.io</h3>
                  <Badge
                    variant={xngSending ? "default" : "destructive"}
                    className={cn(
                      "shadow-none",
                      xngSending &&
                        "bg-green-500/15 text-green-600 hover:bg-green-500/25 border-green-500/20",
                    )}
                  >
                    {xngSending ? "sending" : xngRestarting ? "xng keeps restarting" : "xng stopped"}
                  </Badge>
                  <Badge
                    variant="secondary"
                    className="gap-1 pl-1.5 font-normal bg-background/50 border-border/50"
                  >
                    <Radio className="w-3 h-3" />
                    Built in
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  {xngSending
                    ? `Every mode shared with Airframes${xngFeed.stationId ? ` as ${xngFeed.stationId}` : ""}.`
                    : "Nothing is sent while xng isn't running. Its logs on My apps say why."}
                </p>
              </div>
            </div>
            <div className="p-4 md:p-5 flex items-center justify-between md:justify-end gap-6 border-t md:border-t-0 md:border-l border-border/50 bg-background/30">
              <div className="text-center min-w-[70px]">
                <div className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1">
                  Rate
                </div>
                <div className="font-medium font-mono text-sm">
                  {xngSending ? xngFeed.rate : 0}/min
                </div>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/airframes">Manage</Link>
              </Button>
            </div>
          </Card>
        )}

        {!feedsLoading && feeds.length === 0 && !xngFeed && (
          <EmptyState
            icon={ArrowUpRight}
            title="No feeds configured"
            description="Add a feed to share decoded data with a network or a server of your choice."
            action={
              <Button className="gap-2 mt-1" onClick={() => setIsAddOpen(true)}>
                <Plus className="w-4 h-4" /> Add feed
              </Button>
            }
          />
        )}

        {feeds.map((feed) => {
          const typeDetails = getFeedTypeDetails(feed.type);
          const Icon = typeDetails.icon;

          return (
            <Card
              key={feed.id}
              className={cn(
                "flex flex-col md:flex-row items-stretch p-0 overflow-hidden border-border/60 transition-all hover:border-primary/50",
                typeDetails.bgClass,
              )}
            >
              {/* Left Stripe for visual categorization */}
              <div
                className={cn(
                  "w-1.5 md:h-auto h-1.5 shrink-0",
                  feed.status === "connected"
                    ? "bg-green-500"
                    : "bg-destructive",
                )}
              ></div>

              <div className="flex-1 p-5 flex flex-col md:flex-row items-start md:items-center gap-5">
                <div className="w-12 h-12 rounded-xl bg-background border border-border flex items-center justify-center shrink-0 shadow-sm">
                  <Icon className="w-6 h-6 text-foreground" />
                </div>
                <div className="flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <h3 className="font-semibold text-lg">{feed.name}</h3>
                    <Badge
                      variant={
                        feed.status === "connected" ? "default" : "destructive"
                      }
                      className={cn(
                        "shadow-none",
                        feed.status === "connected"
                          ? "bg-green-500/15 text-green-600 hover:bg-green-500/25 border-green-500/20"
                          : "",
                      )}
                    >
                      {liveFeeds
                        ? feed.status === "connected"
                          ? "enabled"
                          : "paused"
                        : feed.status}
                    </Badge>
                    <Badge
                      variant={typeDetails.variant}
                      className="gap-1 pl-1.5 font-normal bg-background/50 border-border/50"
                    >
                      <Icon className="w-3 h-3" />
                      {typeDetails.label}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-4 text-sm text-muted-foreground">
                    <div className="flex items-center gap-1.5 font-mono">
                      <Globe className="w-3.5 h-3.5" />
                      {(feed as any).destination ?? (feed as any).host}:
                      {feed.port}
                    </div>
                    <span className="text-border">|</span>
                    <span className="text-xs border border-border px-1.5 py-0.5 rounded bg-background/50 font-mono uppercase">
                      {feed.protocol}
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-4 md:p-5 flex flex-col md:flex-row items-stretch md:items-center border-t md:border-t-0 md:border-l border-border/50 bg-background/30 backdrop-blur-[2px] w-full md:w-auto">
                <div className="flex items-center justify-between md:justify-end gap-4 md:gap-6 mb-4 md:mb-0">
                  <div className="text-center min-w-[70px] md:min-w-[80px]">
                    <div className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1">
                      Source
                    </div>
                    <div className="font-medium text-sm flex items-center justify-center gap-1.5">
                      <div className="w-2 h-2 rounded-full bg-primary/40"></div>
                      {feed.appId}
                    </div>
                  </div>
                  <div className="text-center min-w-[70px] md:min-w-[80px]">
                    <div className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1">
                      Rate
                    </div>
                    <div className="font-medium font-mono text-sm flex justify-center">
                      {feed.type === "audio_stream" ? (
                        <span className="flex items-center justify-center gap-1.5 text-green-600">
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                          </span>
                          Live
                        </span>
                      ) : (
                        `${feed.messageRate}/min`
                      )}
                    </div>
                  </div>
                  <div className="text-center min-w-[70px] md:min-w-[80px]">
                    <div className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-1">
                      Upload
                    </div>
                    <div
                      className="font-medium font-mono text-sm"
                      title={feed.bandwidth == null ? "Not measured: the app sends directly to the destination" : undefined}
                    >
                      {feed.bandwidth == null ? "–" : `${feed.bandwidth} kbps`}
                    </div>
                  </div>
                </div>

                <div className="flex gap-2 justify-end md:pl-6 md:ml-6 md:border-l border-border/50 pt-3 md:pt-0 border-t md:border-t-0 border-border/50">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 hover:bg-background/80"
                    title={typeDetails.actionLabel}
                  >
                    {feed.type === "raw_stream" ? (
                      <Edit className="w-4 h-4" />
                    ) : (
                      <Settings className="w-4 h-4" />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                    title="Remove feed"
                    onClick={() => deleteFeedMutation.mutate(feed.id)}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Footer Legend */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mt-12">
        <div className="rounded-lg bg-card border border-border p-4 flex gap-3 items-start">
          <div className="p-2 bg-primary/10 rounded-md text-primary shrink-0">
            <Server className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-medium text-sm">Dedicated apps</h4>
            <p className="text-xs text-muted-foreground mt-1">
              Standalone feeding software managing its own connection (e.g.
              acarshub).
            </p>
          </div>
        </div>
        <div className="rounded-lg bg-card border border-border p-4 flex gap-3 items-start">
          <div className="p-2 bg-secondary/20 rounded-md text-foreground shrink-0">
            <Radio className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-medium text-sm">Integrated options</h4>
            <p className="text-xs text-muted-foreground mt-1">
              Directly built-in feeding capabilities of decoders (e.g. readsb,
              dump1090).
            </p>
          </div>
        </div>
        <div className="rounded-lg bg-card border border-border p-4 flex gap-3 items-start">
          <div className="p-2 bg-muted rounded-md text-foreground shrink-0">
            <Network className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-medium text-sm">Raw streams</h4>
            <p className="text-xs text-muted-foreground mt-1">
              Simple TCP/UDP raw data streams to a specific IP:Port destination.
            </p>
          </div>
        </div>
        <div className="rounded-lg bg-card border border-border p-4 flex gap-3 items-start">
          <div className="p-2 bg-blue-500/10 rounded-md text-blue-500 shrink-0">
            <Cast className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-medium text-sm">Audio streams</h4>
            <p className="text-xs text-muted-foreground mt-1">
              Icecast mount points for live audio monitoring from radio
              receivers.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
