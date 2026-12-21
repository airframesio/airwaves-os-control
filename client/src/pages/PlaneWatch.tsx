import { useEffect, useMemo, useState } from "react";
import type React from "react";
import { Link, useLocation } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  AlertTriangle,
  CheckCircle2,
  CircleSlash,
  Crosshair,
  ExternalLink,
  Loader2,
  Network,
  Radar,
  RefreshCw,
  Save,
  XCircle,
} from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { useToast } from "@/hooks/use-toast";
import { useApiStatus } from "@/hooks/useApiStatus";
import {
  useAppSources,
  useConfig,
  usePlaneWatchStatus,
  useUpdateAppConfig,
} from "@/hooks/useAirwavesApi";
import { cn } from "@/lib/utils";
import type { PlaneWatchStatus } from "@/lib/api";
import {
  ApiKeyField,
  MlatPanel,
  Section,
  SourcePicker,
  mlatProblem,
  useStationLocation,
} from "@/components/planewatch/PlaneWatchParts";
import {
  ATC_URL,
  PLANE_WATCH_ID,
  ago,
  apiKeyProblem,
  initialChoice,
  isTrue,
  recordedEnv,
  sourceEnv,
  sourceProblem,
  type SourceChoice,
} from "@/components/planewatch/planeWatchModel";

type Tone = "ok" | "warn" | "bad" | "off";

function StatusTile({
  icon: Icon,
  title,
  value,
  detail,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  value: string;
  detail?: React.ReactNode;
  tone: Tone;
}) {
  const color = {
    ok: "text-emerald-500",
    warn: "text-amber-500",
    bad: "text-red-500",
    off: "text-muted-foreground",
  }[tone];
  const Mark =
    tone === "ok"
      ? CheckCircle2
      : tone === "off"
        ? CircleSlash
        : tone === "bad"
          ? XCircle
          : AlertTriangle;
  return (
    <Card className="py-0">
      <CardContent className="space-y-2 p-5">
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span className="flex items-center gap-2">
            <Icon className="h-4 w-4" /> {title}
          </span>
          <Mark className={cn("h-4 w-4", color)} />
        </div>
        <div className="text-lg font-semibold">{value}</div>
        {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
      </CardContent>
    </Card>
  );
}

function statusTiles(s: PlaneWatchStatus) {
  const running = s.state === "running";
  const n = s.network;
  const seen = (iso?: string) => {
    const a = ago(iso);
    return a ? `Last heard ${a}.` : undefined;
  };
  const adsb = !running
    ? {
        value: "Feeder not running",
        tone: "bad" as Tone,
        detail: `The container is ${s.state ?? "missing"}. Restart it from My apps.`,
      }
    : !s.api_key_set
      ? {
          value: "No API key",
          tone: "bad" as Tone,
          detail: "Add your Plane.Watch API key below.",
        }
      : n
        ? n.adsb.connected
          ? {
              value: "Receiving your feed",
              tone: "ok" as Tone,
              detail: seen(n.adsb.last_seen),
            }
          : {
              value: "Not connected",
              tone: "bad" as Tone,
              detail:
                seen(n.adsb.last_seen) ??
                "Plane.Watch hasn't heard from this feeder yet. It can take a few minutes after a change.",
            }
        : {
            value: "Unknown",
            tone: "warn" as Tone,
            detail: s.network_error ?? "Plane.Watch hasn't been asked yet.",
          };
  const mlat = !s.mlat_enabled
    ? {
        value: "Off",
        tone: "off" as Tone,
        detail: "Turn it on below to help place aircraft without ADS-B.",
      }
    : s.mlat_problems.length
      ? {
          value: "Waiting for the location",
          tone: "warn" as Tone,
          detail: s.mlat_problems[0],
        }
      : n
        ? n.mlat.connected
          ? {
              value: "Connected",
              tone: "ok" as Tone,
              detail: seen(n.mlat.last_seen),
            }
          : {
              value: "Not connected",
              tone: "warn" as Tone,
              detail: "MLAT connects a few minutes after the ADS-B feed.",
            }
        : { value: "Unknown", tone: "warn" as Tone, detail: undefined };
  const src = s.source;
  const source = !src
    ? {
        value: "Not chosen",
        tone: "bad" as Tone,
        detail: "Pick an ADS-B source below.",
      }
    : src.reachable
      ? {
          value: "Answering",
          tone: "ok" as Tone,
          detail: `${src.host}:${src.port}`,
        }
      : {
          value: "Not answering",
          tone: "bad" as Tone,
          detail: `${src.host}:${src.port} didn't accept a connection. Is it running, with a radio on ADS-B?`,
        };
  return { adsb, mlat, source };
}

/**
 * Plane.Watch's own page (shown in the sidebar while the app is installed):
 * whether Plane.Watch receives the feed, and the feeder's settings.
 */
export default function PlaneWatch() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const apiAvailable = useApiStatus();
  const status = usePlaneWatchStatus(apiAvailable);
  const sources = useAppSources(PLANE_WATCH_ID, apiAvailable);
  const req = sources.data?.[0];
  const { data: config, dataUpdatedAt } = useConfig();
  const locQuery = useStationLocation(apiAvailable);
  const loc = locQuery.data;
  const locFailed = locQuery.isError;
  const update = useUpdateAppConfig();

  const recorded = useMemo(
    () => recordedEnv(config?.apps, PLANE_WATCH_ID),
    [config?.apps],
  );
  const [choice, setChoice] = useState<SourceChoice | null>(null);
  const [savedAtRevision, setSavedAtRevision] = useState<number | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [mlat, setMlat] = useState(true);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (loaded || !config || !req) return;
    setChoice(initialChoice(req));
    setApiKey("");
    setMlat(isTrue(recorded.ENABLE_MLAT, true));
    setLoaded(true);
  }, [loaded, config, req, recorded]);

  const s = status.data;
  const installed = s?.installed ?? false;

  if (status.isLoading || (!s && !status.isError)) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading Plane.Watch…
      </div>
    );
  }

  if (!installed) {
    return (
      <div className="max-w-3xl space-y-8">
        <PageHeader
          title="Plane.Watch"
          description="Share the aircraft this device hears with the Plane.Watch community network."
        />
        <Card className="py-0">
          <CardContent className="space-y-4 p-8 text-center">
            <Radar className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {status.isError
                ? "This device's manager didn't answer."
                : "The Plane.Watch feeder isn't installed."}
            </p>
            <Button asChild>
              <Link href="/store/plane-watch">
                Open Plane.Watch in the app catalog
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const tiles = statusTiles(s!);
  const savedKey = !!recorded.API_KEY || savedAtRevision === dataUpdatedAt;
  const xngSource = choice?.kind === "app" && choice.appId === "xng";
  const problem =
    sourceProblem(req, choice) ??
    (savedKey && !apiKey.trim() ? null : apiKeyProblem(apiKey)) ??
    (mlat && xngSource ? "Turn off MLAT for xng. Its sample clock is unverified." : null) ??
    mlatProblem(mlat, loc, locFailed);
  const env: Record<string, string> = {
    ...(apiKey.trim() ? { API_KEY: apiKey.trim() } : {}),
    ENABLE_MLAT: mlat ? "true" : "false",
  };
  if (req && choice) Object.assign(env, sourceEnv(req, choice));
  const changed =
    loaded && Object.entries(env).some(([k, v]) => (recorded[k] ?? "") !== v);

  const save = () =>
    update.mutate(
      { appId: PLANE_WATCH_ID, env },
      {
        onSuccess: () => {
          if (env.API_KEY) setSavedAtRevision(dataUpdatedAt);
          setApiKey((value) => value === apiKey ? "" : value);
          toast({ title: "Plane.Watch restarted with the new settings" });
          status.refetch();
        },
        onError: (e) =>
          toast({
            title: "Couldn't apply the settings",
            description: String(e),
            variant: "destructive",
          }),
      },
    );

  return (
    <div className="max-w-5xl space-y-10 pb-28">
      <PageHeader
        title="Plane.Watch"
        badge={<Badge variant="secondary">Feeder</Badge>}
        description="Shares the aircraft this device hears with the Plane.Watch community network."
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => status.refetch()}
              disabled={status.isFetching}
            >
              <RefreshCw
                className={cn(
                  "mr-2 h-4 w-4",
                  status.isFetching && "animate-spin",
                )}
              />{" "}
              Check again
            </Button>
            <Button variant="outline" asChild>
              <a href={ATC_URL} target="_blank" rel="noreferrer">
                atc.plane.watch <ExternalLink className="ml-2 h-3.5 w-3.5" />
              </a>
            </Button>
          </>
        }
      />

      <div className="grid gap-4 md:grid-cols-3">
        <StatusTile icon={Radar} title="ADS-B to Plane.Watch" {...tiles.adsb} />
        <StatusTile icon={Crosshair} title="MLAT" {...tiles.mlat} />
        <StatusTile icon={Network} title="ADS-B source" {...tiles.source} />
      </div>
      {s?.checked_at && (
        <p className="-mt-6 text-xs text-muted-foreground">
          Plane.Watch was asked {ago(s.checked_at) ?? "just now"}; it is asked
          at most once a minute.
        </p>
      )}

      <Section title="ADS-B source" description={req?.description}>
        {req ? (
          <SourcePicker
            req={req}
            choice={choice}
            onChange={setChoice}
            onInstall={(id) => navigate(`/store/${id}`)}
          />
        ) : (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Checking the apps on
            this device…
          </div>
        )}
      </Section>

      <Section
        title="Plane.Watch account"
        description={
          <>
            The API key of your feeder on{" "}
            <a
              href={ATC_URL}
              target="_blank"
              rel="noreferrer"
              className="text-primary hover:underline"
            >
              atc.plane.watch
            </a>{" "}
            (Feeders).
          </>
        }
      >
        {savedKey && <p className="text-sm">A key is saved. Leave this blank to keep it or paste a replacement.</p>}
        <ApiKeyField value={apiKey} onChange={setApiKey} />
      </Section>

      <Section title="MLAT">
        <MlatPanel
                  mlat={mlat}
                  onChange={setMlat}
                  loc={loc}
                  locFailed={locFailed}
                  onRetry={() => void locQuery.refetch()}
                  retrying={locQuery.isFetching}
                />
      </Section>

      {(changed || problem) && (
        <div className="sticky bottom-0 z-10 -mx-1 pb-4 pt-6">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 -top-2 bottom-0 bg-gradient-to-t from-background via-background/90 to-transparent"
          />
          <Card className="relative border-primary/30 bg-muted/90 py-0 shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.35)] ring-1 ring-black/5 backdrop-blur dark:bg-zinc-900/95 dark:ring-white/10">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <span className="flex items-center gap-2 text-sm text-muted-foreground">
                <span
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full",
                    problem ? "bg-amber-500" : "bg-emerald-500",
                  )}
                  aria-hidden
                />
                {problem ?? "Unsaved changes."}
              </span>
              <Button
                onClick={save}
                disabled={!!problem || !changed || update.isPending}
                size="lg"
              >
                {update.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-2 h-4 w-4" />
                )}
                Save and restart
              </Button>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
