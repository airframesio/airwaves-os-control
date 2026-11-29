import * as React from "react";
import { Link } from "wouter";
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { Activity, ArrowUpRight, Cpu, Radio, Boxes, Thermometer, MemoryStick, Waves } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { demoModeEnabled } from "@/lib/demoMode";
import { demoMessageStats } from "@/lib/demoStats";
import { mockSystems, mockDevices, mockApps } from "@/lib/mockData";
import { compactNumber, formatUptime, messageTypeLabel, perMinute } from "@/lib/formatters";
import {
  useSystemOverview,
  useSystemStats,
  useContainers,
  useMessageStats,
  useFleetStatus,
} from "@/hooks/useAirwavesApi";
import { useApiStatus } from "@/hooks/useApiStatus";
import { useManagerEvents } from "@/hooks/useManagerEvents";
import DemoBadge from "@/components/DemoBadge";

type NodeRow = { id: string; name: string; ip: string; online: boolean; primary: boolean; lastSeen: string };

function StatTile({
  label,
  value,
  unit,
  hint,
  icon: Icon,
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  hint?: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-5">
        <div className="flex items-center justify-between text-muted-foreground">
          <span className="text-xs font-medium uppercase tracking-wider">{label}</span>
          <Icon className="w-4 h-4" />
        </div>
        <div className="mt-3 flex items-baseline gap-1.5">
          <span className="text-3xl font-semibold tabular-nums tracking-tight">{value}</span>
          {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
        </div>
        {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );
}

function Meter({ label, value, icon: Icon }: { label: string; value: number | null; icon: React.ComponentType<{ className?: string }> }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 text-muted-foreground">
          <Icon className="w-3.5 h-3.5" /> {label}
        </span>
        <span className="font-mono tabular-nums">{value === null ? "–" : `${Math.round(value)}%`}</span>
      </div>
      <Progress value={value ?? 0} className="h-1.5" />
    </div>
  );
}

export default function Dashboard() {
  const apiAvailable = useApiStatus();
  const demo = demoModeEnabled && !apiAvailable;
  const { data: overview } = useSystemOverview();
  const { data: liveStats } = useSystemStats();
  const { data: liveContainers } = useContainers();
  const { data: liveMessageStats, isError: statsMissing } = useMessageStats();
  const { data: fleet } = useFleetStatus();
  const { liveStats: wsStats } = useManagerEvents();

  const messageStats = React.useMemo(
    () => liveMessageStats ?? (demo ? demoMessageStats() : undefined),
    [liveMessageStats, demo],
  );

  const runningApps =
    overview?.containers.airwaves_apps ??
    liveContainers?.filter((c) => c.state === "running" && c.name.startsWith("airwaves-")).length ??
    (demo ? mockApps.filter((a) => a.installed && a.status === "running").length : 0);
  const radios = overview?.hardware.sdr_devices ?? (demo ? mockDevices.filter((d) => d.status !== "disconnected").length : 0);
  const cpu = wsStats?.cpu_usage ?? overview?.stats.cpu_usage ?? liveStats?.cpu_usage ?? (demo ? 32 : null);
  const mem = wsStats?.memory_percent ?? overview?.stats.memory_percent ?? liveStats?.memory_percent ?? (demo ? 48 : null);
  const disk = wsStats?.disk_percent ?? overview?.stats.disk_percent ?? liveStats?.disk_percent ?? (demo ? 21 : null);
  const temp = wsStats?.temperature ?? overview?.stats.temperature ?? liveStats?.temperature ?? (demo ? 51 : null);
  const info = overview?.info;

  const nodes: NodeRow[] = fleet
    ? [fleet.local_node, ...fleet.peers].map((n) => ({
        id: n.id || n.hostname,
        name: n.name || n.hostname || "This device",
        ip: n.ip && n.ip !== "unknown" ? n.ip : n.hostname,
        online: n.status === "online",
        primary: n.role === "primary",
        lastSeen: n.last_seen,
      }))
    : demo
      ? mockSystems.map((s) => ({ id: s.id, name: s.name, ip: s.ip, online: s.status === "online", primary: s.role === "primary", lastSeen: s.lastSeen }))
      : apiAvailable
        ? [{ id: "local", name: info?.hostname ?? window.location.hostname, ip: window.location.hostname, online: true, primary: true, lastSeen: "Now" }]
        : [];

  // Hours before the manager started counting have no data, not zero.
  const countingFrom = messageStats ? Date.parse(messageStats.since) : 0;
  const bucketMs = (messageStats?.bucket_minutes ?? 60) * 60_000;
  const chartData = (messageStats?.series ?? []).map((p) => ({
    time: new Date(p.t).toLocaleTimeString("en-US", { hour: "numeric" }),
    messages: Date.parse(p.t) + bucketMs <= countingFrom ? null : p.total,
  }));
  const known = (v?: string | null) => (v && !/^unknown$/i.test(v.trim()) ? v.trim() : "");
  const subtitle = info
    ? [
        `Airwaves OS${known(info.airwaves_version) ? ` ${known(info.airwaves_version)}` : ""}`,
        known(info.model) || known(info.airwaves_board) ? `on ${known(info.model) || known(info.airwaves_board)}` : "",
        `up ${formatUptime(info.uptime)}`,
      ]
        .filter(Boolean)
        .join(" ")
        .replace(" up", ", up")
    : "";
  const rate = messageStats?.per_minute.total ?? null;
  const types = Object.entries(messageStats?.per_minute.by_type ?? {})
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  const topRate = types[0]?.[1] ?? 1;
  const sinceHours = messageStats ? (Date.now() - Date.parse(messageStats.since)) / 3_600_000 : 24;

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm text-muted-foreground">Overview</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight flex items-center gap-3">
            {info?.hostname ?? (demo ? "airwaves-core" : "Airwaves OS")}
            <DemoBadge show={demo} />
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {info
              ? subtitle
              : demo
                ? "Airwaves OS on Raspberry Pi 5, up 4d 12h"
                : apiAvailable
                  ? "Connected"
                  : "Waiting for the Airwaves OS manager on this device."}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link href="/messages">Live messages</Link>
          </Button>
          <Button asChild>
            <Link href="/store">Add an app</Link>
          </Button>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile
          label="Messages"
          icon={Activity}
          value={rate === null ? "–" : perMinute(rate)}
          unit="/ min"
          hint={rate === null ? (statsMissing && apiAvailable ? "Update the manager to count messages" : "Not counting yet") : "Average of the last 5 minutes"}
        />
        <StatTile
          label={sinceHours < 23.5 ? "Since start" : "Last 24 hours"}
          icon={Waves}
          value={messageStats ? compactNumber(messageStats.window.total) : "–"}
          hint={messageStats && sinceHours < 23.5 ? `Counting for ${formatUptime(sinceHours * 3600)}` : "Decoded messages"}
        />
        <StatTile label="Radios" icon={Radio} value={radios} hint={radios === 1 ? "SDR connected" : "SDRs connected"} />
        <StatTile label="Apps running" icon={Boxes} value={runningApps} hint={<Link href="/apps" className="hover:text-foreground">Manage apps →</Link>} />
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Decoded messages</CardTitle>
            <CardDescription>Messages per hour from every decoder on this device and its paired nodes.</CardDescription>
          </CardHeader>
          <CardContent className="pl-0">
            <div className="h-[280px] w-full">
              {chartData.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ left: 0, right: 16, top: 8 }}>
                    <defs>
                      <linearGradient id="dashMsgs" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 3" />
                    <XAxis dataKey="time" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} interval={3} />
                    <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => compactNumber(v)} />
                    <Tooltip
                      cursor={{ stroke: "hsl(var(--border))" }}
                      contentStyle={{ backgroundColor: "hsl(var(--popover))", borderColor: "hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                      formatter={(v: number) => [v.toLocaleString("en-US"), "Messages"]}
                    />
                    <Area
                      type="monotone"
                      connectNulls={false}
                      dataKey="messages"
                      stroke="hsl(var(--primary))"
                      strokeWidth={2}
                      fill="url(#dashMsgs)"
                      // Right after a start there are only one or two hours with data: show them as points.
                      dot={chartData.filter((p) => p.messages !== null).length <= 2 ? { r: 4, fill: "hsl(var(--primary))", strokeWidth: 0 } : false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  {apiAvailable ? "No message counts from this manager yet." : "Connect to the device to see activity."}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>By signal</CardTitle>
            <CardDescription>Messages per minute right now.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {types.length ? (
              types.slice(0, 7).map(([type, n]) => (
                <div key={type} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span>{messageTypeLabel(type)}</span>
                    <span className="font-mono tabular-nums text-muted-foreground">{perMinute(n)}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(4, (n / topRate) * 100)}%` }} />
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">Nothing decoded in the last few minutes.</p>
            )}
          </CardContent>
        </Card>
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>System</CardTitle>
            <CardDescription>
              <Link href="/monitor" className="hover:text-foreground">Open the monitor →</Link>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Meter label="CPU" value={cpu} icon={Cpu} />
            <Meter label="Memory" value={mem} icon={MemoryStick} />
            <Meter label="Disk" value={disk} icon={Boxes} />
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 text-muted-foreground">
                <Thermometer className="w-3.5 h-3.5" /> Temperature
              </span>
              <span className="font-mono tabular-nums">{temp === null || temp === undefined ? "–" : `${Math.round(temp)} °C`}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between">
            <div className="space-y-1.5">
              <CardTitle>Nodes</CardTitle>
              <CardDescription>This device and the nodes paired with it.</CardDescription>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/systems">
                Fleet <ArrowUpRight className="ml-1 w-3.5 h-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {nodes.length ? (
              <ul className="divide-y divide-border">
                {nodes.map((n) => (
                  <li key={n.id} className="flex items-center justify-between py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={cn(
                          "h-2 w-2 shrink-0 rounded-full",
                          n.online ? "bg-emerald-500 shadow-[0_0_0_3px_rgb(16_185_129/0.15)]" : "bg-muted-foreground/40",
                        )}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-medium truncate">
                          {n.name}
                          {n.primary && <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">This device</Badge>}
                        </div>
                        <div className="font-mono text-xs text-muted-foreground">{n.ip}</div>
                      </div>
                    </div>
                    <div className="text-right text-xs text-muted-foreground">
                      <div className={cn("text-sm", n.online ? "text-foreground" : "text-muted-foreground")}>{n.online ? "Online" : "Offline"}</div>
                      <div>{n.lastSeen}</div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Not connected.</p>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
