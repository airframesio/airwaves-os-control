import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Columns3, Pause, Play, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { messageTypeLabel, nodeInSentence } from "@/lib/formatters";
import { mockMessages, Message } from "@/lib/mockData";
import { messageFields } from "@/lib/messageFields";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useNodeStore } from "@/lib/nodeStore";
import { demoModeEnabled } from "@/lib/demoMode";
import { useDecodedMessages } from "@/hooks/useAirwavesApi";
import { useApiStatus } from "@/hooks/useApiStatus";
import DemoBadge from "@/components/DemoBadge";
import { PageHeader, StatTile } from "@/components/PageHeader";
import { MessageDetail, type MessageRow, formatPosition } from "@/components/MessageDetail";

type ColumnGroup = "Message" | "Aircraft and vessels" | "Signal";

interface Column {
  key: string;
  label: string;
  group: ColumnGroup;
  defaultVisible: boolean;
  className?: string;
  cell: (m: MessageRow) => React.ReactNode;
}

const muted = (v: React.ReactNode) => v ?? <span className="text-muted-foreground/40">–</span>;

const COLUMNS: Column[] = [
  {
    key: "time", label: "Time", group: "Message", defaultVisible: true,
    className: "w-[90px] font-mono text-xs text-muted-foreground whitespace-nowrap",
    cell: (m) => m.timestamp.slice(11) || m.timestamp,
  },
  {
    key: "date", label: "Date", group: "Message", defaultVisible: false,
    className: "w-[100px] font-mono text-xs text-muted-foreground whitespace-nowrap",
    cell: (m) => m.timestamp.slice(0, 10),
  },
  {
    key: "app", label: "App", group: "Message", defaultVisible: true, className: "w-[120px]",
    cell: (m) => (
      <Badge variant="outline" className="border-primary/20 bg-primary/5 font-normal text-primary">{m.appName}</Badge>
    ),
  },
  {
    key: "mode", label: "Mode", group: "Message", defaultVisible: true, className: "w-[80px] text-sm font-medium",
    cell: (m) => messageTypeLabel(m.mode),
  },
  {
    key: "label", label: "Label", group: "Message", defaultVisible: true, className: "w-[70px] font-mono text-xs",
    cell: (m) => muted(m.fields.acars ? `${m.fields.acars.label}${m.fields.acars.sublabel ? `/${m.fields.acars.sublabel}` : ""}` : undefined),
  },
  {
    key: "msgNum", label: "Message no.", group: "Message", defaultVisible: false, className: "w-[100px] font-mono text-xs",
    cell: (m) => muted(m.fields.acars?.msgNum),
  },
  {
    key: "tail", label: "Registration", group: "Aircraft and vessels", defaultVisible: true, className: "w-[110px] font-mono text-xs font-medium",
    cell: (m) => muted(m.fields.tail),
  },
  {
    key: "flight", label: "Flight", group: "Aircraft and vessels", defaultVisible: true, className: "w-[90px] font-mono text-xs",
    cell: (m) => muted(m.fields.flight ?? m.fields.callsign),
  },
  {
    key: "address", label: "ICAO / MMSI", group: "Aircraft and vessels", defaultVisible: false, className: "w-[110px] font-mono text-xs",
    cell: (m) => muted(m.fields.address),
  },
  {
    key: "vessel", label: "Vessel", group: "Aircraft and vessels", defaultVisible: false, className: "w-[140px] text-xs",
    cell: (m) => muted(m.fields.vesselName),
  },
  {
    key: "position", label: "Position", group: "Aircraft and vessels", defaultVisible: false, className: "w-[180px] font-mono text-xs whitespace-nowrap",
    cell: (m) => muted(formatPosition(m.fields.lat, m.fields.lon)),
  },
  {
    key: "altitude", label: "Altitude", group: "Aircraft and vessels", defaultVisible: false, className: "w-[90px] font-mono text-xs text-right",
    cell: (m) => muted(m.fields.altitudeFt !== undefined ? `${m.fields.altitudeFt.toLocaleString("en-US")} ft` : undefined),
  },
  {
    key: "frequency", label: "Frequency", group: "Signal", defaultVisible: true, className: "w-[110px] font-mono text-xs whitespace-nowrap",
    cell: (m) => muted(m.frequency || undefined),
  },
  {
    key: "signal", label: "Signal", group: "Signal", defaultVisible: true, className: "w-[80px] font-mono text-xs",
    cell: (m) => muted(m.signalLevel !== undefined ? m.signalLevel.toFixed(1) : undefined),
  },
  {
    key: "snr", label: "SNR", group: "Signal", defaultVisible: false, className: "w-[70px] font-mono text-xs",
    cell: (m) => muted(m.fields.snrDb !== undefined ? m.fields.snrDb.toFixed(1) : undefined),
  },
  {
    key: "device", label: "Device", group: "Signal", defaultVisible: false, className: "w-[130px] text-xs",
    cell: (m) => m.source,
  },
  {
    key: "text", label: "Message", group: "Message", defaultVisible: true,
    className: "max-w-0 w-full truncate font-mono text-xs text-muted-foreground",
    cell: (m) => (m.fields.acars ? m.fields.acars.text : m.content).replace(/\s+/g, " ") || muted(undefined),
  },
];

const GROUPS: ColumnGroup[] = ["Message", "Aircraft and vessels", "Signal"];
const STORAGE_KEY = "airwaves.liveMessages.columns";
const defaultColumns = () => Object.fromEntries(COLUMNS.map((c) => [c.key, c.defaultVisible])) as Record<string, boolean>;

function loadColumns(): Record<string, boolean> {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    // Columns added after the choice was saved fall back to their default.
    if (saved && typeof saved === "object") return { ...defaultColumns(), ...saved };
  } catch {
    // Unavailable storage or a bad value: use the defaults.
  }
  return defaultColumns();
}

const withFields = (m: Message): MessageRow => ({ ...m, fields: messageFields(m.metadata) });

export default function LiveMessages() {
  const { activeNode, data } = useNodeStore();
  const apiAvailable = useApiStatus();
  const { data: decodedMessages } = useDecodedMessages();
  const runningAppIds = data.apps.filter((a) => a.status === "running").map((a) => a.id);
  // Stable key so the demo effects below re-run when the set of running apps changes.
  const runningAppKey = runningAppIds.join(",");

  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [filterApp, setFilterApp] = useState("all");
  const [filterMode, setFilterMode] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isPaused, setIsPaused] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(25);
  const [selectedMessage, setSelectedMessage] = useState<MessageRow | null>(null);
  const [visible, setVisible] = useState<Record<string, boolean>>(loadColumns);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(visible));
    } catch {
      // Storage may be unavailable (private window); the choice lasts this visit.
    }
  }, [visible]);

  const columns = COLUMNS.filter((c) => visible[c.key]);

  // The device's decoded message buffer (includes forwarded messages).
  useEffect(() => {
    if (!apiAvailable || !decodedMessages?.length || isPaused) return;
    const newMsgs: MessageRow[] = decodedMessages.map((dm) =>
      withFields({
        // Without an id, key on the content: the buffer returns the same
        // messages on every poll, so a position-based key would collide with
        // older messages and drop new ones.
        id: dm.id || `dm-${dm.timestamp}|${dm.decoder}|${dm.source_node}|${dm.frequency ?? ""}|${dm.raw}`,
        timestamp: dm.timestamp?.replace("T", " ").substring(0, 19) ?? "",
        appId: dm.decoder,
        appName: dm.decoder,
        frequency: dm.frequency ?? "",
        mode: dm.message_type.toUpperCase(),
        signalLevel: dm.signal_level != null ? Math.round(dm.signal_level * 10) / 10 : undefined,
        source: dm.source_node,
        content: dm.raw,
        metadata: dm.metadata,
      }),
    );
    setMessages((prev) => {
      const ids = new Set(prev.map((m) => m.id));
      const fresh = newMsgs.filter((m) => !ids.has(m.id));
      return [...fresh, ...prev].slice(0, 500);
    });
  }, [decodedMessages, apiAvailable, isPaused]);

  const demoPool = useMemo(
    () => mockMessages.filter((m) => runningAppIds.includes(m.appId)),
    [runningAppKey],
  );

  // Reset messages when the active node changes.
  useEffect(() => {
    if (!apiAvailable && demoModeEnabled) {
      // Sample messages, stamped as if heard over the last few minutes.
      const now = Date.now();
      setMessages(
        demoPool.map((m, i) =>
          withFields({ ...m, timestamp: new Date(now - (i + 1) * 23_000).toISOString().replace("T", " ").slice(0, 19) }),
        ),
      );
    } else if (apiAvailable) {
      setMessages([]);
    }
    setCurrentPage(1);
  }, [activeNode.id, apiAvailable, demoPool]);

  // Demo mode only: replay the sample messages as if they were arriving.
  useEffect(() => {
    if (apiAvailable || !demoModeEnabled || isPaused || demoPool.length === 0) return;
    const interval = setInterval(() => {
      const sample = demoPool[Math.floor(Math.random() * demoPool.length)];
      const jitter = Math.round((Math.random() - 0.5) * 40) / 10;
      setMessages((prev) =>
        [
          withFields({
            ...sample,
            id: `msg-${Math.random().toString(36).slice(2, 11)}`,
            timestamp: new Date().toISOString().replace("T", " ").slice(0, 19),
            signalLevel: sample.signalLevel !== undefined ? Math.round((sample.signalLevel + jitter) * 10) / 10 : undefined,
          }),
          ...prev,
        ].slice(0, 200),
      );
    }, 1500);
    return () => clearInterval(interval);
  }, [apiAvailable, isPaused, demoPool]);

  const q = searchQuery.trim().toLowerCase();
  const filteredMessages = messages.filter((msg) => {
    if (filterApp !== "all" && msg.appId !== filterApp) return false;
    if (filterMode !== "all" && msg.mode !== filterMode) return false;
    if (!q) return true;
    const f = msg.fields;
    return [msg.source, msg.content, msg.frequency, f.tail, f.flight, f.callsign, f.address, f.vesselName, f.acars?.label, f.acars?.text]
      .some((v) => v?.toLowerCase().includes(q));
  });

  const totalPages = Math.ceil(filteredMessages.length / itemsPerPage);
  const paginatedMessages = filteredMessages.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  useEffect(() => {
    if (currentPage > totalPages && totalPages > 0) setCurrentPage(totalPages);
  }, [filteredMessages.length, totalPages, currentPage]);

  const apps = Array.from(new Map(messages.map((m) => [m.appId, m.appName])).entries());
  const modes = Array.from(new Set(messages.map((m) => m.mode)));

  const stats = useMemo(() => {
    const aircraft = new Set<string>();
    const vessels = new Set<string>();
    let acars = 0;
    let signalSum = 0;
    let signalCount = 0;
    for (const m of messages) {
      const f = m.fields;
      if (f.addressKind === "MMSI" && f.address) vessels.add(f.address);
      else if (f.tail || f.address) aircraft.add((f.tail || f.address)!);
      if (f.acars) acars++;
      if (m.signalLevel !== undefined) {
        signalSum += m.signalLevel;
        signalCount++;
      }
    }
    return {
      aircraft: aircraft.size,
      vessels: vessels.size,
      acars,
      signal: signalCount ? signalSum / signalCount : undefined,
    };
  }, [messages]);

  const resetPage = () => setCurrentPage(1);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live messages"
        badge={<DemoBadge show={demoModeEnabled && !apiAvailable} />}
        description={<>Messages decoded by every app on {nodeInSentence(activeNode.name)}. Select one to see every field and the full ACARS decode.</>}
        actions={
          <>
            <span className="hidden items-center gap-2 px-2 text-sm text-muted-foreground md:inline-flex">
              <span className={cn("h-2 w-2 rounded-full", isPaused ? "bg-muted-foreground/50" : "animate-pulse bg-emerald-500")} />
              {isPaused ? "Paused" : "Live"}
            </span>
            <Button variant={isPaused ? "default" : "outline"} onClick={() => setIsPaused(!isPaused)}>
              {isPaused ? <Play className="mr-2 h-4 w-4" /> : <Pause className="mr-2 h-4 w-4" />}
              {isPaused ? "Resume" : "Pause"}
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Messages" value={messages.length.toLocaleString("en-US")} hint="In this view" />
        <StatTile label="Aircraft" value={stats.aircraft.toLocaleString("en-US")} hint="By registration or address" />
        <StatTile label="ACARS" value={stats.acars.toLocaleString("en-US")} hint="Can be decoded" />
        <StatTile
          label="Average signal"
          value={stats.signal !== undefined ? stats.signal.toFixed(1) : "–"}
          unit={stats.signal !== undefined ? "dB" : undefined}
          hint={stats.vessels ? `${stats.vessels} vessels heard` : "Across all apps"}
        />
      </div>

      <Card className="gap-0 py-0">
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b border-border/60 p-4 md:flex-row md:items-center md:justify-between">
            <div className="text-sm text-muted-foreground tabular-nums">
              <span className="font-semibold text-foreground">{filteredMessages.length.toLocaleString("en-US")}</span>{" "}
              {filteredMessages.length === 1 ? "message" : "messages"}
            </div>
            <div className="flex w-full flex-wrap gap-2 md:w-auto">
              <div className="relative flex-1 md:w-72">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search registration, flight, label, text…"
                  className="pl-9"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    resetPage();
                  }}
                />
              </div>
              <Select value={filterApp} onValueChange={(val) => { setFilterApp(val); resetPage(); }}>
                <SelectTrigger className="w-[140px]"><SelectValue placeholder="App" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All apps</SelectItem>
                  {apps.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={filterMode} onValueChange={(val) => { setFilterMode(val); resetPage(); }}>
                <SelectTrigger className="w-[120px]"><SelectValue placeholder="Mode" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All modes</SelectItem>
                  {modes.map((mode) => <SelectItem key={mode} value={mode}>{messageTypeLabel(mode)}</SelectItem>)}
                </SelectContent>
              </Select>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="gap-2">
                    <Columns3 className="h-4 w-4" /> Columns
                    <span className="rounded bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{columns.length}</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-[70vh] w-56 overflow-y-auto">
                  {GROUPS.map((group, i) => (
                    <div key={group}>
                      {i > 0 && <DropdownMenuSeparator />}
                      <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{group}</DropdownMenuLabel>
                      {COLUMNS.filter((c) => c.group === group).map((c) => (
                        <DropdownMenuCheckboxItem
                          key={c.key}
                          checked={!!visible[c.key]}
                          onSelect={(e) => e.preventDefault()}
                          onCheckedChange={(checked) => setVisible((prev) => ({ ...prev, [c.key]: !!checked }))}
                        >
                          {c.label}
                        </DropdownMenuCheckboxItem>
                      ))}
                    </div>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setVisible(defaultColumns())}>Reset to default</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {columns.map((c) => (
                  <TableHead key={c.key} className={cn("h-10 text-xs font-medium", c.key === "altitude" && "text-right")}>
                    {c.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedMessages.length > 0 ? (
                paginatedMessages.map((msg) => (
                  <TableRow
                    key={msg.id}
                    className={cn("cursor-pointer", selectedMessage?.id === msg.id && "bg-muted/50")}
                    onClick={() => setSelectedMessage(msg)}
                  >
                    {columns.map((c) => (
                      <TableCell key={c.key} className={c.className} title={c.key === "text" ? (msg.fields.acars?.text ?? msg.content) : undefined}>
                        {c.cell(msg)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={Math.max(columns.length, 1)} className="h-32 text-center text-sm text-muted-foreground">
                    {messages.length === 0
                      ? isPaused ? "Paused. Resume to see new messages." : "Waiting for messages from your apps…"
                      : "No messages match these filters."}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>

          <div className="flex flex-col items-center justify-between gap-4 border-t border-border/60 p-4 text-xs text-muted-foreground sm:flex-row">
            <div className="flex items-center gap-4">
              <div className="tabular-nums">
                {filteredMessages.length > 0 ? (currentPage - 1) * itemsPerPage + 1 : 0}–{Math.min(currentPage * itemsPerPage, filteredMessages.length)} of {filteredMessages.length.toLocaleString("en-US")}
              </div>
              <div className="flex items-center gap-2">
                <span>Rows per page</span>
                <Select value={itemsPerPage.toString()} onValueChange={(val) => { setItemsPerPage(parseInt(val)); resetPage(); }}>
                  <SelectTrigger className="h-8 w-[70px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[10, 25, 50, 100].map((size) => <SelectItem key={size} value={size.toString()}>{size}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setCurrentPage(1)} disabled={currentPage === 1} aria-label="First page">
                <ChevronsLeft className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1} aria-label="Previous page">
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <div className="mx-2 font-medium tabular-nums">Page {currentPage} of {totalPages || 1}</div>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages || totalPages === 0} aria-label="Next page">
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setCurrentPage(totalPages)} disabled={currentPage === totalPages || totalPages === 0} aria-label="Last page">
                <ChevronsRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <MessageDetail message={selectedMessage} onOpenChange={(open) => !open && setSelectedMessage(null)} />
    </div>
  );
}
