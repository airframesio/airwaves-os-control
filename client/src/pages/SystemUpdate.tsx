import type React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/PageHeader";
import DemoBadge from "@/components/DemoBadge";
import { demoModeEnabled } from "@/lib/demoMode";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  DownloadCloud, RefreshCw, CheckCircle2, AlertTriangle, Loader2, Package,
  Server, LayoutGrid, FileCog, Boxes, RotateCcw, ArrowUpCircle, ArrowRight, Cpu, ExternalLink, Power, FileText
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
import { ComponentWhatsNew, WhatsNewSheet } from "@/components/updates/ReleaseNotes";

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
  const [checkFailed, setCheckFailed] = useState(false);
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
      setCheckFailed(false);
    } catch (err) {
      setCheckFailed(true);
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

  const demo = !apiAvailable && demoModeEnabled;
  const view: UpdateStatus | null = demo ? DEMO_STATUS : status;
  const guard = (fn: () => void) => () => {
    if (demo) {
      toast({ title: "Demo", description: "Updates aren't applied in the demo." });
      return;
    }
    fn();
  };

  if (!apiAvailable && !demo) {
    return (
      <div className="space-y-6 animate-in fade-in duration-500">
        <Header />
        <Card className="gap-0 py-0">
          <CardContent className="py-14 text-center text-muted-foreground">
            <DownloadCloud className="mx-auto mb-3 h-10 w-10 opacity-50" />
            Connect to an Airwaves OS device to check for and apply updates.
          </CardContent>
        </Card>
      </div>
    );
  }

  const inst = view?.installed;
  const pending = demo ? (view?.components ?? []).filter((c) => c.update_available) : pendingComponents;
  const osPackages = view?.os_packages_upgradable ?? 0;
  // Only claim "up to date" from a status that the latest check confirmed.
  const unconfirmed = !demo && (checking || checkFailed);
  const pendingCount = pending.length + (osPackages > 0 ? 1 : 0) + (view?.major_upgrade ? 1 : 0);
  const channel = inst?.channel ?? "stable";
  const busy = checking || applying || switchingChannel;

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-10">
      <Header
        demo={demo}
        actions={
          <>
            <fieldset className="flex items-center rounded-lg border border-border/60 bg-card/50 p-0.5" disabled={busy}>
              <legend className="sr-only">Update channel</legend>
              {UPDATE_CHANNELS.map((ch) => (
                <label
                  key={ch}
                  title={`Track the ${ch} channel`}
                  className={cn(
                    "cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:disabled]:cursor-default has-[:disabled]:opacity-50",
                    channel === ch ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <input
                    type="radio"
                    name="update-channel"
                    value={ch}
                    checked={channel === ch}
                    onChange={guard(() => handleSetChannel(ch))}
                    className="sr-only"
                  />
                  {ch}
                </label>
              ))}
            </fieldset>
            <Button variant="outline" onClick={guard(() => loadStatus(true))} disabled={busy}>
              {checking || switchingChannel ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Check now
            </Button>
          </>
        }
      />

      <UpdateHero
        status={view}
        pendingCount={pendingCount}
        applying={applying}
        progress={progress}
        progressLogRef={progressLogRef}
        progressLogText={progressLogText}
        checking={!demo && checking}
        checkFailed={!demo && checkFailed}
        onUpdateAll={guard(applyAll)}
        onReboot={guard(reboot)}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="gap-0 py-0 lg:col-span-2">
          <div className="flex items-center justify-between gap-4 border-b border-border/60 px-6 py-4">
            <div>
              <h2 className="font-semibold">Available updates</h2>
              <p className="text-sm text-muted-foreground">
                {pendingCount > 0
                  ? `${pendingCount} ${pendingCount === 1 ? "update" : "updates"} ready to install`
                  : checking
                    ? "Checking for updates…"
                  : checkFailed
                    ? "The last check failed. Try Check now again."
                  : !view
                    ? "Updates haven't been checked yet."
                  : view.error
                    ? "Airwaves OS updates couldn't be checked."
                    : "Nothing to install right now."}
              </p>
            </div>
          </div>
          <div className="divide-y divide-border/60">
            {pending.map((c) => (
              <div key={c.name}>
                <ComponentRow c={c} applying={applying} onUpdate={guard(() => apply([c.name]))} />
                <ComponentWhatsNew status={view} c={c} />
              </div>
            ))}
            {osPackages > 0 && (
              <UpdateRow
                icon={Package}
                title="Operating system packages"
                detail={`${osPackages} ${osPackages === 1 ? "package" : "packages"} from the base system`}
                severity="recommended"
                action={<Button variant="outline" size="sm" onClick={guard(() => apply(["os_packages"]))} disabled={applying}>Update</Button>}
              />
            )}
            {view?.major_upgrade && (
              <UpdateRow
                icon={ArrowUpCircle}
                tone="warn"
                title={`Major upgrade to ${view.major_upgrade.to}`}
                detail={
                  <span className="inline-flex flex-wrap items-center gap-2">
                    From {view.major_upgrade.from}. Upgrades in place and needs a reboot.
                    {view.major_upgrade.guide_url && (
                      <a href={view.major_upgrade.guide_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                        Read the guide <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </span>
                }
                severity={view.major_upgrade.severity}
                action={<Button variant="outline" size="sm" onClick={guard(() => apply(["os_major"]))} disabled={applying}>Upgrade</Button>}
              />
            )}
            {pendingCount === 0 && (!view || unconfirmed) && (
              <div className="flex items-center justify-center gap-2 px-6 py-12 text-sm text-muted-foreground">
                {checking
                  ? <><Loader2 className="h-4 w-4 animate-spin" /> Checking for updates…</>
                  : checkFailed
                    ? "Couldn't check for updates. Use Check now to try again."
                    : "Updates haven't been checked yet. Use Check now."}
              </div>
            )}
            {pendingCount === 0 && view && !unconfirmed && (
              <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10">
                  <CheckCircle2 className="h-6 w-6 text-emerald-500" />
                </div>
                <div className="font-medium">{view?.error ? "Only the base system was checked" : "You're on the latest release"}</div>
                <p className="max-w-sm text-sm text-muted-foreground">
                  New releases on the {channel} channel show up here. Airwaves OS checks on its own, or use Check now.
                </p>
              </div>
            )}
          </div>
        </Card>

        <div className="space-y-6">
          <Card className="gap-0 py-0">
            <div className="border-b border-border/60 px-6 py-4">
              <h2 className="font-semibold">Installed</h2>
              <p className="text-sm text-muted-foreground ">On the {channel} channel</p>
            </div>
            <dl className="divide-y divide-border/60">
              <VersionRow icon={Cpu} label="Airwaves OS" value={inst ? `${inst.os_version}${inst.os_codename ? ` (${inst.os_codename})` : ""}` : undefined} />
              <VersionRow icon={Server} label="System manager" value={inst?.manager} />
              <VersionRow icon={LayoutGrid} label="Control panel" value={inst?.control_app} />
              <VersionRow icon={FileCog} label="System configuration" value={inst ? `rev ${inst.compose}` : undefined} />
              <VersionRow icon={Boxes} label="App catalog" value={inst ? `rev ${inst.catalog}` : undefined} />
            </dl>
          </Card>

          <Card className="gap-0 py-0">
            <div className="space-y-1 px-6 py-4">
              <h2 className="font-semibold">Maintenance</h2>
              <p className="text-sm text-muted-foreground">
                Repair recreates the containers at the versions already installed, after taking a backup. It doesn't upgrade anything.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 px-6 pb-5">
              <Button variant="outline" size="sm" onClick={guard(handleRefresh)} disabled={applying || switchingChannel}>
                <RotateCcw className="mr-2 h-4 w-4" /> Repair install
              </Button>
              <Button variant="ghost" size="sm" onClick={guard(openLastLog)}>
                <FileText className="mr-2 h-4 w-4" /> Last update log
              </Button>
            </div>
          </Card>
        </div>
      </div>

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

function Header({ demo, actions }: { demo?: boolean; actions?: React.ReactNode }) {
  return (
    <PageHeader
      title="Updates"
      badge={<DemoBadge show={!!demo} />}
      description="Keep Airwaves OS, the control panel and the base system current."
      actions={actions}
    />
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

function UpdateRow({
  icon: Icon,
  title,
  detail,
  severity,
  action,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: React.ReactNode;
  detail: React.ReactNode;
  severity: Severity;
  action: React.ReactNode;
  tone?: "warn";
}) {
  return (
    <div className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-4">
        <div className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
          tone === "warn" ? "bg-amber-500/10 text-amber-500" : "bg-primary/10 text-primary",
        )}>
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <div className="font-medium">{title}</div>
          <div className="text-sm text-muted-foreground">{detail}</div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-3 pl-14 sm:pl-0">
        {severityBadge(severity)}
        {action}
      </div>
    </div>
  );
}

function ComponentRow({ c, applying, onUpdate }: { c: ComponentUpdate; applying: boolean; onUpdate: () => void }) {
  const meta = COMPONENT_LABELS[c.name] ?? { label: c.name, icon: Boxes };
  return (
    <UpdateRow
      icon={meta.icon}
      title={meta.label}
      detail={
        <span className="inline-flex items-center gap-2 font-mono text-xs">
          <span>{c.installed}</span>
          <ArrowRight className="h-3 w-3" />
          <span className="rounded bg-primary/10 px-1.5 py-0.5 font-medium text-primary">{c.available}</span>
        </span>
      }
      severity={c.severity}
      action={<Button variant="outline" size="sm" onClick={onUpdate} disabled={applying}>Update</Button>}
    />
  );
}

function VersionRow({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value?: string }) {
  const shown = !value ? "–" : /^unknown\b/i.test(value) ? "Not reported" : value;
  return (
    <div className="flex items-center justify-between gap-4 px-6 py-3">
      <dt className="flex items-center gap-2.5 text-sm text-muted-foreground">
        <Icon className="h-4 w-4" /> {label}
      </dt>
      <dd className="truncate font-mono text-sm" title={shown}>{shown}</dd>
    </div>
  );
}

function relativeTime(iso: string | null | undefined): string | undefined {
  if (!iso) return undefined;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return undefined;
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 48) return `${h} h ago`;
  return new Date(t).toLocaleDateString("en-US", { dateStyle: "medium" });
}

function UpdateHero({
  status,
  pendingCount,
  applying,
  progress,
  progressLogRef,
  progressLogText,
  checking,
  checkFailed,
  onUpdateAll,
  onReboot,
}: {
  status: UpdateStatus | null;
  pendingCount: number;
  applying: boolean;
  progress: UpdateProgress | null;
  progressLogRef: React.RefObject<HTMLDivElement | null>;
  progressLogText: string;
  checking: boolean;
  checkFailed: boolean;
  onUpdateAll: () => void;
  onReboot: () => void;
}) {
  const needsReboot = !!progress?.reboot_required && progress.state === "success";
  const state: "applying" | "reboot" | "available" | "error" | "current" | "loading" | "unchecked" = applying
    ? "applying"
    : needsReboot
      ? "reboot"
      : pendingCount > 0
        ? "available"
        : checking
          ? "loading"
          : status?.error || checkFailed
            ? "error"
            : status
              ? "current"
              : "unchecked";
  const inst = status?.installed;
  const version = inst?.os_version && !/^unknown/i.test(inst.os_version) ? inst.os_version : undefined;
  const checked = relativeTime(status?.last_checked);

  const copy = {
    applying: { title: "Installing updates", body: `Step: ${progress?.phase || "starting"}. This page reconnects by itself if the manager restarts.` },
    reboot: { title: "Restart to finish", body: "The update is installed. Restart the device to start using it." },
    available: {
      title: `${pendingCount} ${pendingCount === 1 ? "update" : "updates"} available`,
      body: status?.available_os_version
        ? `Airwaves OS ${status.available_os_version} is ready to install.`
        : "Install them now, or one at a time below.",
    },
    error: { title: "Couldn't check for updates", body: "The update server didn't answer. Your device keeps working; try again in a while." },
    current: { title: "Airwaves OS is up to date", body: "You have the latest release for your channel." },
    loading: { title: "Checking for updates…", body: "Asking the update server what's new." },
    unchecked: { title: "Not checked yet", body: "Use Check now to ask the update server what's new." },
  }[state];

  const Icon = state === "applying" || state === "loading" ? Loader2 : state === "reboot" ? Power : state === "available" ? DownloadCloud : state === "error" ? AlertTriangle : state === "unchecked" ? RefreshCw : CheckCircle2;

  return (
    <Card className="relative gap-0 overflow-hidden py-0">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            state === "current"
              ? "radial-gradient(90% 140% at 0% 0%, hsl(152 70% 45% / 0.14), transparent 60%)"
              : state === "error" || state === "reboot"
                ? "radial-gradient(90% 140% at 0% 0%, hsl(38 92% 50% / 0.14), transparent 60%)"
                : "radial-gradient(80% 160% at 0% 0%, hsl(var(--sunset-4) / 0.22), transparent 60%), radial-gradient(70% 140% at 100% 100%, hsl(var(--sunset-2) / 0.16), transparent 60%)",
        }}
      />
      <div className="relative flex flex-col gap-6 p-6 md:flex-row md:items-center md:justify-between md:p-8">
        <div className="flex items-center gap-5">
          <div
            className={cn(
              "flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl shadow-lg",
              state === "current" && "bg-emerald-500 text-white shadow-emerald-500/25",
              (state === "error" || state === "reboot") && "bg-amber-500 text-white shadow-amber-500/25",
              (state === "available" || state === "applying") && "bg-sunset text-white shadow-primary/25",
              (state === "loading" || state === "unchecked") && "bg-muted text-muted-foreground",
            )}
          >
            <Icon className={cn("h-8 w-8", (state === "applying" || state === "loading") && "animate-spin")} />
          </div>
          <div className="min-w-0">
            <h2 className="text-2xl font-semibold tracking-tight">{copy.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{copy.body}</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {version && (
                <span>Running <span className="font-mono font-medium text-foreground">{version}</span></span>
              )}
              {inst?.channel && <span>{inst.channel.charAt(0).toUpperCase() + inst.channel.slice(1)} channel</span>}
              {checked && <span>Checked {checked}</span>}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          {state === "available" && <WhatsNewSheet status={status} />}
          {state === "available" && (
            <Button size="lg" onClick={onUpdateAll} className="gap-2 shadow-lg shadow-primary/20">
              <DownloadCloud className="h-4 w-4" /> {pendingCount === 1 ? "Install update" : "Install all"}
            </Button>
          )}
          {state === "reboot" && (
            <Button size="lg" onClick={onReboot} className="gap-2">
              <Power className="h-4 w-4" /> Restart now
            </Button>
          )}
        </div>
      </div>
      {state === "applying" && progress && (
        <div className="relative space-y-3 border-t border-border/60 px-6 py-5 md:px-8">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="capitalize">{progress.phase || progress.state}</span>
            <span className="tabular-nums">{Math.round(progress.percent)}%</span>
          </div>
          <Progress value={progress.percent} className="h-2" />
          {progressLogText && (
            <div ref={progressLogRef} className="max-h-56 overflow-auto rounded-lg border border-border/50 bg-zinc-950 p-3 text-xs text-zinc-100">
              <pre className="min-w-full whitespace-pre font-mono leading-relaxed">{progressLogText}</pre>
            </div>
          )}
        </div>
      )}
      {status?.error && state !== "error" && (
        <div className="relative flex items-center gap-2 border-t border-border/60 px-6 py-3 text-xs text-amber-600 md:px-8">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          Airwaves OS updates couldn't be checked; the list may be incomplete. <span className="font-mono text-muted-foreground">{status.error}</span>
        </div>
      )}
      {state === "error" && status?.error && (
        <div className="relative border-t border-border/60 px-6 py-3 font-mono text-xs text-muted-foreground md:px-8">{status.error}</div>
      )}
    </Card>
  );
}

/** Demo mode only: a device with a couple of updates waiting. */
const DEMO_STATUS: UpdateStatus = {
  installed: { os_version: "1.0.65", os_codename: "trixie", manager: "1.0.65", control_app: "1.0.65", compose: 18, catalog: 42, channel: "stable" },
  available_os_version: "1.0.66",
  components: [
    { name: "manager", installed: "1.0.65", available: "1.0.66", update_available: true, severity: "recommended", kind: "image" },
    { name: "gateway", installed: "1.0.65", available: "1.0.66", update_available: true, severity: "recommended", kind: "image" },
    { name: "catalog", installed: "42", available: "43", update_available: true, severity: "nice-to-have", kind: "file" },
  ],
  highest_severity: "recommended",
  update_available: true,
  os_packages_upgradable: 7,
  major_upgrade: null,
  last_checked: new Date(Date.now() - 4 * 60000).toISOString(),
  release_notes: [{
  "version": "1.0.66",
  "released": "2026-12-13",
  "title": "xng 0.38: drones, rail and a switch for its web interface",
  "summary": "xng 0.38.0 adds drone, Bluetooth and rail modes, the Updates page lists every change in an app since the version you run, and xng's own web interface can be turned off.",
  "changes": [
    {
      "area": "catalog",
      "text": "xng 0.38.0: finds drones (Remote ID, DJI DroneID, drone control links, FPV video) and Bluetooth devices with a HackRF, decodes FANET paragliders and the ITC rail radio, decodes ACARS, ADS-B, AIS, HFDL and Inmarsat Aero better with less CPU, and runs Iridium 13 times faster. It also links the stations it feeds to your Airframes account."
    },
    {
      "area": "manager",
      "text": "The new xng modes can be picked for a radio: ITC and FANET on any radio that tunes them, and the drone and Bluetooth modes on a HackRF of their own. A mode the installed xng doesn't have yet is refused with the version it needs."
    },
    {
      "area": "manager",
      "text": "xng can send the drones it finds to Airframes. It is off until you turn it on in xng's settings."
    },
    {
      "area": "manager",
      "text": "xng's own web interface on port 8090 has an on/off setting, on by default. Off keeps it off your network; Live messages, the Map and the other Airwaves OS pages keep showing xng's data."
    },
    {
      "area": "manager",
      "text": "When an update changes an app's version, the Updates page lists what changed in every version between the one you run and the new one, not just the version numbers."
    },
    {
      "area": "control",
      "text": "Feed Airframes shows xng's connection to Airframes: connected or not, the account it is linked to and the state of each feed with its radio's health."
    },
    {
      "area": "control",
      "text": "Feed Airframes has switches for xng's web interface and for feeding drones, and an Open xng button while the web interface is on."
    }
  ]
}],
  catalog_changes: [
    {
      id: "xng",
      name: "xng: Feed Airframes",
      change: "updated",
      from: "0.35.6",
      to: "0.38.0",
      installed: true,
      notes: [
  {
    "version": "0.38.0",
    "released": "2026-12-13",
    "changes": [
      "The Airframes connection now opens every feed as soon as it connects and reports each radio's real health (overflows, lost samples, noise floor), so Airframes can tell a quiet radio from a stopped one.",
      "Airwaves OS shows that connection on the Feed Airframes page: connected or not, the account it is linked to and the state of each feed.",
      "HFDL can also be sent in dumphfdl's format to HFDL Observer and other tools that read it.",
      "Rail ATCS decodes more real packets and Siemens code line groups."
    ]
  },
  {
    "version": "0.37.0",
    "released": "2026-12-12",
    "changes": [
      "New rail mode, ITC: the 220 MHz Positive Train Control radio (wayside status, base station beacons, time and slot control), with a rail view in the dashboard.",
      "Rail ATCS names 362 message types (was 53) and splits about 60 of them into fields; end-of-train decoding is stricter and reads the revised two-way layout.",
      "Iridium decodes a busy band 13 times faster and sheds work instead of dropping samples when it falls behind.",
      "One drone-link pass now also names Remote ID, Wi-Fi and Bluetooth drones.",
      "Drone detections are sent to Airframes only when you turn that on."
    ]
  },
  {
    "version": "0.36.0",
    "released": "2026-12-09",
    "changes": [
      "Drones: Remote ID over Wi-Fi and Bluetooth, DJI DroneID, encrypted drone control links, analog FPV video (with a live view) and RF fingerprinting, all in a new Drones view on the dashboard. These modes need a HackRF.",
      "Bluetooth LE, Bluetooth 5 long range and Bluetooth Classic receivers.",
      "FANET paragliders, gliders and weather stations, on LoRa and on the ADS-L channels; ADS-L on all three bands.",
      "Better decoding everywhere, measured against the usual decoders: ACARS, ADS-B, AIS (with much less CPU), APRS, HFDL and Inmarsat Aero on weak signals.",
      "Second-generation SARSAT beacons, real EPIRB decoding and VHF DSC channel 70; UAT weather graphics (FIS-B); more radiosonde types (iMet-4, MTS01, LMS6-1680).",
      "RTL-SDR radios start streaming cleanly on first read, and Airspy radios use less CPU.",
      "Each mode can feed several destinations at once."
    ]
  },
  {
    "version": "0.35.8",
    "released": "2026-12-08",
    "changes": [
      "Radiosondes: weak Meteomodem M10/M20, Graw DFM-09 and Lockheed LMS6 sondes decode where auto_rx loses them, and RS92-NGP is supported."
    ]
  },
  {
    "version": "0.35.7",
    "released": "2026-12-08",
    "changes": [
      "Once signed in to Airframes, xng links the stations it feeds to your account, and renames on the website follow."
    ]
  }
],
    },
    { id: "readsb", name: "readsb", change: "updated", from: "latest-build-763", to: "latest-build-770", installed: false },
  ],
};

export { severityBadge };
