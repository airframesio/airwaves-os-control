import { ExternalLink, Globe, PlaneTakeoff, Radio as RadioIcon, Wifi, WifiOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useXngAirframes } from "@/hooks/useAirwavesApi";
import type { XngGatewayFeed, XngGatewayResponse } from "@/lib/api";
import { cn } from "@/lib/utils";
import { modeInfo } from "./xngModel";
import type { XngSetup } from "./useXngSetup";

/** Where xng's web interface is, on this device. */
export const xngWebUrl = (path = "/") => `${window.location.protocol}//${window.location.hostname}:8090${path}`;

/** Demo only: a connected station with one feed whose radio overflows. */
const DEMO_GATEWAY: XngGatewayResponse = {
  state: "ok",
  gateway: {
    connected: true,
    endpoint: "feed.airframes.io:5580",
    transport: "quic",
    account: { id: 1, username: "kseaspotter" },
    reconnects: 0,
    rtt_ms: 42,
    feeds: [
      { key: "acars:0", state: "open", mode: "acars", station_ident: "XX-KSEA-ACARS", sent: 18234, sdr: { state: "ok" }, noise_db: -41.2 },
      { key: "vdl2:1", state: "open", mode: "vdl2", station_ident: "XX-KSEA-VDL2", sent: 52611, sdr: { state: "overflow", overflows: 3 }, noise_db: -38.7 },
      { key: "hfdl:2", state: "opening", mode: "hfdl", station_ident: "XX-KSEA-HFDL", sent: 0, sdr: { state: "ok" } },
      { key: "rid-wifi:3", state: "not_taken", mode: "rid-wifi", station_ident: "XX-KSEA-RID", sent: 0, sdr: { state: "ok" } },
    ],
  },
};

const FEED_STATE: Record<string, { label: string; tone: string }> = {
  open: { label: "Open", tone: "text-emerald-500" },
  opening: { label: "Opening", tone: "text-amber-500" },
  refused: { label: "Refused", tone: "text-destructive" },
  not_taken: { label: "Starts once Airframes takes it", tone: "text-muted-foreground" },
  disconnected: { label: "Waiting", tone: "text-muted-foreground" },
};

const RADIO_STATE: Record<string, string> = {
  overflow: "radio dropping samples",
  error: "radio error",
  stopped: "radio stopped",
};

function FeedRow({ f }: { f: XngGatewayFeed }) {
  const st = FEED_STATE[f.state] ?? { label: f.state, tone: "text-muted-foreground" };
  const radio = f.sdr?.state && f.sdr.state !== "ok" ? RADIO_STATE[f.sdr.state] ?? f.sdr.state : null;
  const facts = [
    typeof f.sent === "number" && f.sent > 0 ? `${f.sent.toLocaleString("en-US")} sent` : null,
    typeof f.noise_db === "number" ? `noise ${f.noise_db.toFixed(1)} dBFS` : null,
  ].filter(Boolean);
  return (
    <li className="space-y-0.5 py-2.5 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium">{modeInfo(f.mode)?.short ?? f.mode ?? f.key}</span>
        <span className={cn("text-xs font-medium", st.tone)}>{st.label}</span>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
        {f.station_ident && <span className="font-mono">{f.station_ident}</span>}
        {facts.length > 0 && <span className="tabular-nums">{facts.join(" · ")}</span>}
      </div>
      {radio && <div className="text-xs text-amber-500">{radio[0].toUpperCase() + radio.slice(1)}</div>}
      {f.refused && <div className="text-xs text-destructive">{f.refused.message}</div>}
    </li>
  );
}

/**
 * xng's connection to Airframes (xng 0.38+): connected or not, the account
 * it is linked to and each feed with its radio's health.
 */
export function AirframesConnectionCard({ setup }: { setup: Pick<XngSetup, "installed" | "demo"> }) {
  const query = useXngAirframes(setup.installed && !setup.demo);
  const data = setup.demo ? DEMO_GATEWAY : query.data;
  if (!setup.installed && !setup.demo) return null;
  if (!data || data.state === "unsupported") {
    return <p className="text-sm text-muted-foreground">
      {query.isLoading ? "Checking gateway…" : "Gateway status unavailable. Delivery is unknown."}
    </p>;
  }
  const g = data.gateway;
  // Hide cached sessions when a status poll fails.
  const stale = !setup.demo && (query.isError || query.isPaused || query.failureCount > 0);
  const connected = !stale && data.state === "ok" && !!g?.connected;
  const title = stale
    ? "Connection status isn't updating"
    : data.state === "off"
      ? "Not feeding through the Airframes connection"
      : data.state === "unreachable"
        ? "xng isn't answering"
        : connected
          ? "Connected to Airframes"
          : "Connecting to Airframes";
  const detail = stale
    ? "Delivery is unknown until the device answers again."
    : data.state === "off"
      ? "Direct feeds may still be active. Check the sharing settings."
      : data.state === "unreachable"
        ? "It may still be starting. This updates on its own."
        : connected
          ? [
              g?.account ? `Linked to ${g.account.username}` : "Not linked to an account",
              g?.transport ? g.transport.toUpperCase() : null,
              typeof g?.rtt_ms === "number" ? `${Math.round(g.rtt_ms)} ms` : null,
            ]
              .filter(Boolean)
              .join(" · ")
          : "Feeds open as soon as the connection is up.";
  const feeds = connected ? g?.feeds ?? [] : [];
  return (
    <section className="rounded-xl border border-border/70 bg-card p-5">
      <div className="flex items-start gap-4">
        <div
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
            connected ? "bg-emerald-500/10 text-emerald-500" : "bg-muted text-muted-foreground",
          )}
        >
          {connected ? <Wifi className="h-5 w-5" /> : <WifiOff className="h-5 w-5" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{title}</h3>
            {connected && feeds.length > 0 && (
              <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-500">
                {feeds.filter((f) => f.state === "open").length} of {feeds.length} feeds open
              </Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
        </div>
      </div>
      {feeds.length > 0 && (
        <ul className="mt-4 divide-y divide-border/60 border-t border-border/60">
          {feeds.map((f) => (
            <FeedRow key={f.key} f={f} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** xng's own web interface: on/off, and a way to open it. */
export function WebInterfaceStep({ setup }: { setup: XngSetup }) {
  const live = setup.webUiLive || setup.demo;
  const pages = [
    { label: "Map and messages", path: "/", icon: Globe },
    { label: "Airband", path: "/airband", icon: RadioIcon },
    { label: "Radiosondes", path: "/sondes", icon: PlaneTakeoff },
  ];
  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-base font-semibold">xng web interface</h3>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          xng has its own web pages: a live map, the message stream with every decode, airband listening, radiosondes and
          the drone and rail views. They are served on port 8090 of this device.
        </p>
      </div>
      <div className="flex items-start justify-between gap-6 rounded-xl border border-border/70 bg-card p-5">
        <div className="flex items-start gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <Globe className="h-5 w-5" />
          </div>
          <div>
            <Label htmlFor="xng-web-ui" className="text-sm font-semibold">
              Serve xng's web interface
            </Label>
            <div className="mt-1 max-w-xl text-sm text-muted-foreground">
              {setup.webUi
                ? "Anyone on your network can open it. Turn it off to keep it private; Live messages, the Map and the other Airwaves OS pages keep working."
                : "Off: port 8090 stays closed. Airwaves OS pages still show xng's messages and positions."}
            </div>
            {live && setup.webUi && (
              <div className="mt-3 flex flex-wrap gap-2">
                {pages.map((p) => (
                  <Button key={p.path} asChild variant="outline" size="sm" className="gap-1.5">
                    <a href={xngWebUrl(p.path)} target="_blank" rel="noreferrer">
                      <p.icon className="h-3.5 w-3.5" /> {p.label} <ExternalLink className="h-3 w-3 opacity-60" />
                    </a>
                  </Button>
                ))}
              </div>
            )}
            {setup.installed && setup.webUi !== setup.webUiLive && !setup.demo && (
              <p className="mt-2 text-xs text-amber-500">Takes effect when you save and restart xng.</p>
            )}
          </div>
        </div>
        <Switch id="xng-web-ui" checked={setup.webUi} onCheckedChange={setup.setWebUi} disabled={!setup.settingsReady} className="mt-1" />
      </div>
    </section>
  );
}
