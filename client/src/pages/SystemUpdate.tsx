import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import {
  DownloadCloud, RefreshCw, CheckCircle2, AlertTriangle, Loader2, Package,
  Server, LayoutGrid, FileCog, Boxes, RotateCcw, ArrowUpCircle, ExternalLink, Power, FileText
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { UPDATING_FLAG } from "@/components/ApiStatusBanner";
import { useEffect, useRef, useState } from "react";
import { useApiStatus } from "@/hooks/useApiStatus";
import { useToast } from "@/hooks/use-toast";
import {
  updateApi, systemApi, UPDATE_CHANNELS,
  type UpdateStatus, type UpdateProgress, type Severity, type ComponentUpdate,
} from "@/lib/api";
import { cn } from "@/lib/utils";

const COMPONENT_LABELS: Record<string, { label: string; icon: typeof Server }> = {
  manager: { label: "System manager", icon: Server },
  gateway: { label: "Control panel", icon: LayoutGrid },
  compose: { label: "System configuration", icon: FileCog },
  catalog: { label: "App catalog", icon: Boxes },
};

function severityBadge(sev: Severity) {
  switch (sev) {
    case "required":
      return <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/30">Required</Badge>;
    case "recommended":
      return <Badge variant="outline" className="bg-amber-500/10 text-amber-500 border-amber-500/30">Recommended</Badge>;
    default:
      return <Badge variant="outline" className="bg-muted text-muted-foreground border-border">Nice to have</Badge>;
  }
}

const TERMINAL_STATES = ["success", "failed", "rolled_back", "idle"];

export default function SystemUpdate() {
  const apiAvailable = useApiStatus();
  const { toast } = useToast();
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [applying, setApplying] = useState(false);
  const [switchingChannel, setSwitchingChannel] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [lastLog, setLastLog] = useState<UpdateProgress | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const progressLogRef = useRef<HTMLDivElement | null>(null);
  const progressLogLines = progress?.log.slice(-40) ?? [];
  const progressLogText = progressLogLines.join("\n");

  const openLastLog = async () => {
    setLogOpen(true);
    try {
      setLastLog(await updateApi.getProgress());
    } catch {
      /* dialog shows empty-state */
    }
  };

  const handleSetChannel = async (channel: string) => {
    if (channel === status?.installed.channel) return;
    if ((channel === "dev" || channel === "beta") &&
        !window.confirm(`Switch to the "${channel}" channel? It may offer less-tested updates.`)) {
      return;
    }
    setSwitchingChannel(true);
    try {
      const s = await updateApi.setChannel(channel);
      setStatus(s);
      toast({ title: "Channel changed", description: `Now tracking the ${channel} channel.` });
    } catch (err) {
      toast({ title: "Couldn't switch channel", description: String(err), variant: "destructive" });
    } finally {
      setSwitchingChannel(false);
    }
  };

  const loadStatus = async (force = false) => {
    if (!apiAvailable) return;
    setChecking(true);
    try {
      const s = force ? await updateApi.check() : await updateApi.getStatus();
      setStatus(s);
    } catch (err) {
      toast({ title: "Check failed", description: String(err), variant: "destructive" });
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    loadStatus(false);
    // Pick up any in-flight update (e.g. after a manager restart).
    if (apiAvailable) {
      updateApi.getProgress().then((p) => {
        if (p.state === "running") {
          setApplying(true);
          setProgress(p);
          startPolling();
        }
      }).catch(() => {});
    }
    return () => stopPolling();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiAvailable]);

  useEffect(() => {
    if (!applying || !progressLogText) return;
    const scrollToBottom = () => {
      if (progressLogRef.current) {
        progressLogRef.current.scrollTop = progressLogRef.current.scrollHeight;
      }
    };
    scrollToBottom();
    const frame = requestAnimationFrame(scrollToBottom);
    const timeout = window.setTimeout(scrollToBottom, 50);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };
  }, [applying, progressLogText]);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const startPolling = () => {
    stopPolling();
    // Mark an update in progress so the global banner shows "updating" (not
    // "demo data") while the manager/gateway briefly restart. Refreshed each
    // tick; auto-expires after 10 min as a safety net.
    try { localStorage.setItem(UPDATING_FLAG, String(Date.now() + 10 * 60 * 1000)); } catch { /* ignore */ }
    pollRef.current = setInterval(async () => {
      try {
        const p = await updateApi.getProgress();
        setProgress(p);
        try { localStorage.setItem(UPDATING_FLAG, String(Date.now() + 10 * 60 * 1000)); } catch { /* ignore */ }
        if (TERMINAL_STATES.includes(p.state)) {
          stopPolling();
          setApplying(false);
          try { localStorage.removeItem(UPDATING_FLAG); } catch { /* ignore */ }
          if (p.state === "success") {
            toast({ title: "Update complete", description: p.reboot_required ? "A reboot is required to finish." : "All done." });
            loadStatus(true);
          } else if (p.state === "failed") {
            toast({ title: "Update failed", description: p.error ?? "See log for details.", variant: "destructive" });
          } else if (p.state === "rolled_back") {
            toast({ title: "Update rolled back", description: "The previous version was restored.", variant: "destructive" });
          }
        }
      } catch {
        // Manager is likely restarting mid-update; keep polling.
        setProgress((prev) => prev ? { ...prev, phase: prev.phase || "applying", state: "running" } : prev);
      }
    }, 2000);
  };

  const apply = async (components: string[]) => {
    if (!components.length) return;
    setApplying(true);
    setProgress({ state: "running", phase: "queued", percent: 0, log: [], reboot_required: false });
    try {
      await updateApi.apply(components);
      startPolling();
    } catch (err) {
      setApplying(false);
      toast({ title: "Could not start update", description: String(err), variant: "destructive" });
    }
  };

  const reboot = async () => {
    if (!window.confirm("Reboot now to finish the update?")) return;
    try {
      await systemApi.reboot();
      toast({ title: "Rebooting", description: "The device is restarting." });
    } catch (err) {
      toast({ title: "Reboot failed", description: String(err), variant: "destructive" });
    }
  };

  const handleRefresh = async () => {
    if (!window.confirm(
      "Repair the current install? This re-pulls the images already in use and recreates the containers at the SAME installed versions — it does not upgrade or change versions. A backup is taken first."
    )) return;
    setApplying(true);
    setProgress({ state: "running", phase: "queued", percent: 0, log: ["Repair (recreate at installed version) requested"], reboot_required: false });
    try {
      await updateApi.refresh();
      startPolling();
      toast({ title: "Repairing", description: "Recreating containers at the installed versions (a backup is taken first)." });
    } catch (err) {
      setApplying(false);
      toast({ title: "Couldn't start repair", description: String(err), variant: "destructive" });
    }
  };

  const pendingComponents = (status?.components ?? []).filter((c) => c.update_available);
  const applyAll = () => {
    const names = pendingComponents.map((c) => c.name);
    if ((status?.os_packages_upgradable ?? 0) > 0) names.push("os_packages");
    if (status?.major_upgrade) names.push("os_major");
    apply(names);
  };

  if (!apiAvailable) {
    return (
      <div className="space-y-6 animate-in fade-in duration-500">
        <Header />
        <Card className="bg-card/50 backdrop-blur-sm border-border/50">
          <CardContent className="py-10 text-center text-muted-foreground">
            <DownloadCloud className="w-10 h-10 mx-auto mb-3 opacity-50" />
            Connect to an Airwaves OS device to check for and apply updates.
          </CardContent>
        </Card>
      </div>
    );
  }

  const inst = status?.installed;

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-10">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <Header />
        <div className="flex items-center gap-3">
          {/* Update channel selector */}
          <div className="flex items-center rounded-lg border border-border/60 p-0.5 bg-card/50">
            {UPDATE_CHANNELS.map((ch) => {
              const active = (status?.installed.channel ?? "stable") === ch;
              return (
                <button
                  key={ch}
                  onClick={() => handleSetChannel(ch)}
                  disabled={!apiAvailable || switchingChannel || applying}
                  className={cn(
                    "px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors disabled:opacity-50",
                    active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                  title={`Track the ${ch} channel`}
                >
                  {ch}
                </button>
              );
            })}
          </div>
          <Button variant="outline" onClick={() => loadStatus(true)} disabled={checking || applying || switchingChannel}>
            {checking || switchingChannel ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <RefreshCw className="w-4 h-4 mr-2" />}
            Check now
          </Button>
          <Button
            variant="outline"
            onClick={handleRefresh}
            disabled={applying || switchingChannel}
            title="Repair: recreate the containers at the installed versions without upgrading — a backup is taken first"
          >
            <RotateCcw className="w-4 h-4 mr-2" />
            Force refresh
          </Button>
        </div>
      </div>

      {status?.error && (
        <Card className="bg-amber-500/5 border-amber-500/30">
          <CardContent className="py-3 text-sm text-amber-600 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Couldn't reach the update server, so Airwaves OS updates weren't checked.{" "}
              <span className="text-amber-600/70">{status.error}</span>
            </span>
          </CardContent>
        </Card>
      )}

      {/* Apply progress */}
      {applying && progress && (
        <Card className="bg-primary/5 border-primary/30">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Applying update — {progress.phase || progress.state}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Progress value={progress.percent} className="h-2" />
            {progressLogLines.length > 0 && (
              <div
                ref={progressLogRef}
                className="max-h-64 overflow-y-auto overflow-x-auto rounded border border-border/50 bg-zinc-950 p-3 text-xs text-zinc-100"
              >
                <pre className="min-w-full whitespace-pre font-mono leading-relaxed">
                  {progressLogText}
                </pre>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              The manager may briefly restart during the update — this page will reconnect automatically.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Reboot prompt */}
      {progress?.reboot_required && progress.state === "success" && (
        <Card className="bg-amber-500/5 border-amber-500/30">
          <CardContent className="py-3 flex items-center justify-between">
            <span className="text-sm text-amber-600 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> A reboot is required to finish the update.
            </span>
            <Button size="sm" variant="outline" onClick={reboot}>
              <Power className="w-4 h-4 mr-2" /> Reboot now
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Current versions */}
      <Card className="bg-card/50 backdrop-blur-sm border-border/50">
        <CardHeader>
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-primary" /> Installed
              </CardTitle>
              <CardDescription>
                {status?.last_checked ? `Last checked ${new Date(status.last_checked).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}` : "Not checked yet"}
                {inst?.channel ? ` • ${inst.channel} channel` : ""}
              </CardDescription>
            </div>
            <button
              onClick={openLastLog}
              className="text-xs text-primary hover:underline flex items-center gap-1 shrink-0"
              title="View the log from the most recent update"
            >
              <FileText className="w-3.5 h-3.5" /> View last update log
            </button>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
          <Field label="Airwaves OS" value={inst ? `${inst.os_version}${inst.os_codename ? ` (${inst.os_codename})` : ""}` : "—"} />
          <Field label="System manager" value={inst?.manager ?? "—"} />
          <Field label="Control panel" value={inst?.control_app ?? "—"} />
          <Field label="Config rev" value={inst ? `#${inst.compose}` : "—"} />
          <Field label="Catalog rev" value={inst ? `#${inst.catalog}` : "—"} />
        </CardContent>
      </Card>

      {/* Available updates */}
      <Card className="bg-card/50 backdrop-blur-sm border-border/50">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <DownloadCloud className="w-5 h-5 text-primary" /> Available updates
              </CardTitle>
              <CardDescription>
                {status?.error && !status?.update_available
                  ? "Couldn't check Airwaves OS updates. Operating system packages are checked on the device."
                  : status?.update_available
                    ? "Updates are available for Airwaves OS."
                    : "Airwaves OS is up to date."}
              </CardDescription>
            </div>
            {pendingComponents.length > 0 && (
              <Button onClick={applyAll} disabled={applying}>Update all</Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {!status?.update_available && !status?.error && (status?.os_packages_upgradable ?? 0) === 0 && !status?.major_upgrade && (
            <div className="flex items-center gap-2 text-sm text-emerald-500">
              <CheckCircle2 className="w-4 h-4" /> Everything is current.
            </div>
          )}

          {pendingComponents.map((c) => (
            <ComponentRow key={c.name} c={c} applying={applying} onUpdate={() => apply([c.name])} />
          ))}

          {/* OS packages */}
          {(status?.os_packages_upgradable ?? 0) > 0 && (
            <>
              <Separator />
              <div className="flex items-center justify-between py-1">
                <div className="flex items-center gap-3">
                  <Package className="w-5 h-5 text-muted-foreground" />
                  <div>
                    <div className="font-medium text-sm">Operating system packages</div>
                    <div className="text-xs text-muted-foreground">{status?.os_packages_upgradable} {status?.os_packages_upgradable === 1 ? "package" : "packages"} can be upgraded</div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {severityBadge("recommended")}
                  <Button variant="outline" size="sm" onClick={() => apply(["os_packages"])} disabled={applying}>Update</Button>
                </div>
              </div>
            </>
          )}

          {/* Major OS upgrade */}
          {status?.major_upgrade && (
            <>
              <Separator />
              <div className="flex items-center justify-between py-1">
                <div className="flex items-center gap-3">
                  <ArrowUpCircle className="w-5 h-5 text-amber-500" />
                  <div>
                    <div className="font-medium text-sm">
                      Major OS upgrade: {status.major_upgrade.from} → {status.major_upgrade.to}
                    </div>
                    <div className="text-xs text-muted-foreground flex items-center gap-2">
                      In-place upgrade; a reboot will be required.
                      {status.major_upgrade.guide_url && (
                        <a href={status.major_upgrade.guide_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary">
                          Guide <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {severityBadge(status.major_upgrade.severity)}
                  <Button variant="outline" size="sm" onClick={() => apply(["os_major"])} disabled={applying}>Upgrade</Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Last update log */}
      <Dialog open={logOpen} onOpenChange={setLogOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Last update log</DialogTitle>
            <DialogDescription>
              {lastLog?.finished_at
                ? `Finished ${new Date(lastLog.finished_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} — ${lastLog.state}`
                : lastLog?.started_at
                  ? `Started ${new Date(lastLog.started_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} — ${lastLog.state}`
                  : "Most recent update run"}
            </DialogDescription>
          </DialogHeader>
          {lastLog && lastLog.state !== "idle" && (
            <div
              className={cn(
                "text-sm flex items-start gap-2 rounded-md px-3 py-2 border",
                lastLog.state === "success"
                  ? "text-emerald-600 bg-emerald-500/5 border-emerald-500/20"
                  : "text-red-500 bg-red-500/5 border-red-500/20"
              )}
            >
              {lastLog.state === "success"
                ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />}
              <span>{lastLogSummary(lastLog)}</span>
            </div>
          )}
          <pre className="text-xs bg-zinc-950 text-zinc-100 border border-border/50 rounded p-3 max-h-[60vh] overflow-auto font-mono leading-relaxed whitespace-pre-wrap">
            {(lastLog?.log ?? []).join("\n") || "No update has been run on this device yet."}
          </pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Header() {
  return (
    <div>
      <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">
        Updates
      </h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Keep Airwaves OS, the control panel, and the base system current.</p>
    </div>
  );
}

/** A short, human one-liner for the last-update-log header — NOT the full log
 *  (the host updater embeds a log tail in `error`, so we trim to one line and
 *  cap length; the complete log lives in the console block below). */
function lastLogSummary(p: UpdateProgress): string {
  const STATE_LABEL: Record<string, string> = {
    success: "Update completed successfully.",
    failed: "Update failed.",
    rolled_back: "Update failed and was rolled back to the previous version.",
    running: "Update in progress…",
  };
  const base = STATE_LABEL[p.state] ?? `State: ${p.state}`;
  if (p.state === "success") {
    return p.reboot_required ? `${base} A reboot is required to finish.` : base;
  }
  const firstLine = (p.error ?? "").split("\n")[0]?.trim() ?? "";
  const reason = firstLine.length > 160 ? `${firstLine.slice(0, 157)}…` : firstLine;
  return reason ? `${base} ${reason}` : base;
}

function Field({ label, value }: { label: string; value: string }) {
  // Development builds and hosts without a release file report "unknown".
  if (/^unknown\b/i.test(value)) value = "Not reported";
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-mono text-sm mt-0.5 truncate" title={value}>{value}</div>
    </div>
  );
}

function ComponentRow({ c, applying, onUpdate }: { c: ComponentUpdate; applying: boolean; onUpdate: () => void }) {
  const meta = COMPONENT_LABELS[c.name] ?? { label: c.name, icon: Boxes };
  const Icon = meta.icon;
  return (
    <div className="flex items-center justify-between py-1">
      <div className="flex items-center gap-3">
        <Icon className="w-5 h-5 text-muted-foreground" />
        <div>
          <div className="font-medium text-sm">{meta.label}</div>
          <div className="text-xs text-muted-foreground font-mono">
            {c.installed} <span className="mx-1">→</span> <span className="text-foreground">{c.available}</span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3">
        {severityBadge(c.severity)}
        <Button variant="outline" size="sm" onClick={onUpdate} disabled={applying}>Update</Button>
      </div>
    </div>
  );
}

export { severityBadge };
