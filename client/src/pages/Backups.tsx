import { useEffect, useRef, useState } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  ExternalLink,
  FileArchive,
  KeyRound,
  Loader2,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  AIRFRAMES_BILLING_URL,
  backupsApi,
  type BackupsState,
  type CloudBackup,
  type CloudBackups,
  type CloudProblem,
  type StagedRestore,
} from "@/lib/api";

const MIN_PASSPHRASE = 10;
/** Storage use from which the page warns that old backups will make room. */
const NEARLY_FULL = 0.9;

function day(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: "long" });
}

/** The account holds more than its plan includes; nothing goes until removeAfter. */
function GraceNotice({ grace, included }: { grace: NonNullable<CloudBackups["grace"]>; included: boolean }) {
  return (
    <div
      className="flex gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm"
      role="status"
      data-testid="backup-grace"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
      <div className="space-y-1">
        <p className="font-medium">
          {included ? "Your backups are over your plan" : "Your plan no longer includes cloud backups"}
        </p>
        <p className="text-muted-foreground">
          Everything stays restorable until {day(grace.removeAfter)}.{" "}
          {included
            ? "After that, the oldest backups are removed until they fit. The newest backup of each device is kept."
            : "After that, these backups are removed."}{" "}
          To keep them, change your plan or remove backups you don't need.
        </p>
      </div>
    </div>
  );
}

function size(n: number | null | undefined): string {
  if (!n) return "0 MB";
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function when(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

const KIND_LABEL: Record<string, string> = {
  manual: "Manual",
  scheduled: "Daily",
  pre_update: "Before update",
};

const STAGE_LABEL: Record<string, string> = {
  collecting: "Collecting settings and logs",
  compressing: "Compressing and encrypting",
  uploading: "Uploading",
  finishing: "Finishing",
};

function cloudOf(s: BackupsState | undefined): CloudBackups | null {
  const c = s?.cloud;
  return c && "backups" in c ? c : null;
}

/**
 * What went wrong reaching Airframes, in words for people. Older managers
 * (1.0.53 and before) pass Airframes' raw text, such as "Bad request:
 * ThrottlerException: Too Many Requests", so that is recognised here too.
 */
function describeCloudProblem(p: CloudProblem): { title: string; detail: string; busy: boolean } {
  const raw = p.message.replace(/^(Bad request|Internal error):\s*/i, "");
  const busy = p.code === "rate_limited" || /too many requests|throttl|rate limit/i.test(raw);
  if (busy) {
    return {
      title: "Airframes is busy right now",
      detail:
        "This device asked Airframes for its backups too often. Your backups are safe, and nightly backups are not affected.",
      busy,
    };
  }
  if (p.code === "unreachable" || /unreachable|timed out|dns|connect/i.test(raw)) {
    return {
      title: "Airframes could not be reached",
      detail: "Check this device's internet connection. Your backups are safe.",
      busy,
    };
  }
  return { title: "Airframes could not list your backups", detail: raw, busy };
}

/**
 * Seconds left of `start`, counting down once a second; null when none.
 * A new `round` starts it again even when `start` is the same as before.
 */
function useCountdown(start: number | null | undefined, round: number): number | null {
  const [left, setLeft] = useState<number | null>(start ?? null);
  useEffect(() => {
    setLeft(start ?? null);
    if (!start) return;
    const t = setInterval(() => setLeft((s) => (s && s > 1 ? s - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [start, round]);
  return left;
}

/** A plain-words problem reaching Airframes, with a Retry button. */
function CloudProblemNotice({ problem, stale }: { problem: CloudProblem; stale?: boolean }) {
  const qc = useQueryClient();
  const { title, detail, busy } = describeCloudProblem(problem);
  // Each answer to a retry starts the countdown again, even with the same wait.
  const [round, setRound] = useState(0);
  const left = useCountdown(problem.retry_after, round);
  const retry = useMutation({
    mutationFn: () => backupsApi.get(true),
    // A retry refreshes only the remote list. Its snapshot of local state
    // may predate a preview, cancellation or a completed restore.
    onSuccess: (s) => qc.setQueryData<BackupsState>(["backups"], (old) =>
      old ? { ...old, cloud: s.cloud } : old,
    ),
    onSettled: () => setRound((r) => r + 1),
  });
  // Ask again by itself once Airframes' wait is over.
  useEffect(() => {
    if (left === 0 && !retry.isPending) retry.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);
  const waiting = !!left && left > 0;
  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center gap-3 rounded-md border p-3 text-sm ${
        busy ? "border-amber-500/30 bg-amber-500/5" : "border-border/60 bg-muted/30"
      }`}
      data-testid="cloud-problem"
    >
      <CloudOff className={`h-4 w-4 shrink-0 ${busy ? "text-amber-500" : "text-muted-foreground"}`} />
      <div className="flex-1 space-y-0.5">
        <p className="font-medium">{title}</p>
        <p className="text-muted-foreground">
          {detail}
          {stale ? " The list below is the last one this device got." : ""}
          {waiting ? ` Trying again in ${left} s.` : ""}
        </p>
        {retry.isError && (
          <p className="text-destructive" data-testid="cloud-retry-error">
            Retry failed: {retry.error instanceof Error ? retry.error.message : String(retry.error)}
          </p>
        )}
      </div>
      <Button
        size="sm"
        variant="outline"
        className="self-start sm:self-center"
        onClick={() => retry.mutate()}
        disabled={retry.isPending || waiting}
      >
        {retry.isPending ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="mr-2 h-3.5 w-3.5" />}
        Retry
      </Button>
    </div>
  );
}

/** Ask for a passphrase (create one, or enter one to open a backup). */
function PassphraseDialog({
  open,
  title,
  description,
  confirm,
  action,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  description: string;
  confirm: boolean;
  action: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (passphrase: string) => void;
}) {
  const [pass, setPass] = useState("");
  const [again, setAgain] = useState("");
  const short = pass.length < (confirm ? MIN_PASSPHRASE : 1);
  const mismatch = confirm && pass !== again;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setPass("");
          setAgain("");
          onClose();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!short && !mismatch) onSubmit(pass);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="pass">Passphrase</Label>
            <Input id="pass" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} />
            {confirm && <p className="text-xs text-muted-foreground">At least {MIN_PASSPHRASE} characters. Nobody can recover it for you.</p>}
          </div>
          {confirm && (
            <div className="space-y-1.5">
              <Label htmlFor="again">Type it again</Label>
              <Input id="again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
              {again && mismatch && <p className="text-xs text-destructive">The passphrases are different.</p>}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={short || mismatch || busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RestorePreview({
  staged,
  busy,
  onApply,
  onDiscard,
}: {
  staged: StagedRestore;
  busy: boolean;
  onApply: () => void;
  onDiscard: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const m = staged.manifest;
  return (
    <Card className="border-primary/40 bg-primary/5" data-testid="restore-preview">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <RotateCcw className="h-4 w-4" /> Ready to restore
        </CardTitle>
        <CardDescription>
          From {m.hostname || "a device"}, {when(m.created_at)}
          {m.os_version ? `, Airwaves OS ${m.os_version}` : ""}
          {m.board ? ` on ${m.board}` : ""}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <div className="text-muted-foreground">Settings files</div>
            <div className="font-medium">{staged.config_files}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Wi-Fi, SSH and time zone</div>
            <div className="font-medium">{staged.host_files.length} files</div>
          </div>
          <div>
            <div className="text-muted-foreground">Logs (kept in the backup only)</div>
            <div className="font-medium">{staged.log_files} files</div>
          </div>
        </div>
        {!!staged.apps.length && (
          <div>
            <div className="mb-2 text-muted-foreground">Apps that will be installed</div>
            <div className="flex flex-wrap gap-2">
              {staged.apps.map((a) => (
                <Badge key={a} variant="secondary" className="font-normal">{a}</Badge>
              ))}
            </div>
          </div>
        )}
        <p className="text-muted-foreground">
          Restoring replaces this device's settings and apps with the backup's. A copy of the current settings is kept on
          the device first. Apps not in the backup are removed.
        </p>
        <label className="flex items-start gap-2 rounded-lg border p-3">
          <input type="checkbox" className="mt-1" checked={confirmed} disabled={busy}
            onChange={(event) => setConfirmed(event.target.checked)} />
          <span>I want this receiver to use the saved station identity and restart its feeds.
            I’ve stopped any duplicate feeds on the old receiver.</span>
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button onClick={onApply} disabled={busy || !confirmed}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-2 h-4 w-4" />} Restore now
          </Button>
          <Button variant="ghost" onClick={onDiscard} disabled={busy}>Cancel</Button>
        </div>
      </CardContent>
    </Card>
  );
}

function CloudRow({
  b,
  onRestore,
  onDelete,
  busy,
}: {
  b: CloudBackup;
  onRestore: () => void;
  onDelete: () => void;
  busy: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/60 p-3 sm:flex-row sm:items-center" data-testid="cloud-backup">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 font-medium">
          {when(b.createdAt)}
          <Badge variant="outline" className="font-normal">{KIND_LABEL[b.kind] ?? b.kind}</Badge>
          {b.encryption === "passphrase" && (
            <Badge variant="outline" className="font-normal">
              <KeyRound className="mr-1 h-3 w-3" /> Passphrase
            </Badge>
          )}
        </div>
        <div className="text-sm text-muted-foreground">
          {b.thisDevice ? "This device" : b.deviceName ?? "Another device"} · {size(b.sizeBytes)}
          {b.manifest.os_version ? ` · Airwaves OS ${b.manifest.os_version}` : ""}
        </div>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={onRestore} disabled={busy}>
          <RotateCcw className="mr-2 h-3.5 w-3.5" /> Restore
        </Button>
        <Button variant="ghost" size="sm" onClick={onDelete} disabled={busy} aria-label="Delete backup">
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

function CloudCard({
  state,
  onError,
  onStaged,
}: {
  state: BackupsState;
  onError: (e: unknown) => void;
  onStaged: (s: StagedRestore) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const cloud = cloudOf(state);
  const [askPass, setAskPass] = useState<string | null>(null);
  const [setPass, setSetPass] = useState(false);
  const invalidate = () => qc.invalidateQueries({ queryKey: ["backups"] });

  const start = useMutation({ mutationFn: backupsApi.startCloud, onSuccess: invalidate, onError });
  const settings = useMutation({
    mutationFn: backupsApi.setSettings,
    onSuccess: () => {
      setSetPass(false);
      invalidate();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: backupsApi.deleteCloud,
    onSuccess: () => {
      toast({ title: "Backup deleted" });
      invalidate();
    },
    onError,
  });
  const restoring = useIsMutating({ mutationKey: ["station-restore"] }) > 0;
  const restore = useMutation({
    mutationKey: ["station-restore"],
    mutationFn: ({ id, passphrase }: { id: string; passphrase?: string }) => backupsApi.restoreCloud(id, passphrase),
    onSuccess: (s) => {
      setAskPass(null);
      return onStaged(s);
    },
    onError,
  });

  if (!state.linked) {
    return (
      <Card className="bg-card/50 backdrop-blur-sm border-border/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Cloud className="h-4 w-4" /> Cloud backups
          </CardTitle>
          <CardDescription>
            With an Airframes paid plan, this device backs itself up every night and before each update, and you can restore
            it onto new hardware in one click. Optional: local backup files below work without an account.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" size="sm" asChild>
            <Link href="/account">Link an Airframes account</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!cloud) {
    const err = state.cloud && !("backups" in state.cloud) ? state.cloud : null;
    return (
      <Card className="bg-card/50 backdrop-blur-sm border-border/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Cloud className="h-4 w-4" /> Cloud backups
          </CardTitle>
          {!err && <CardDescription>Loading.</CardDescription>}
        </CardHeader>
        {err && (
          <CardContent>
            <CloudProblemNotice
              problem={{ message: err.error, code: err.code, retry_after: err.retry_after }}
            />
          </CardContent>
        )}
      </Card>
    );
  }

  if (!cloud.available) {
    return (
      <Card className="bg-card/50 backdrop-blur-sm border-border/50">
        <CardHeader className="flex flex-col sm:flex-row sm:items-start sm:justify-between space-y-0 gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Cloud className="h-4 w-4" /> Cloud backups
              <Badge variant="outline" className="text-muted-foreground">Paid plans</Badge>
            </CardTitle>
            <CardDescription>
              {cloud.configured
                ? "Nightly encrypted backups of settings, Wi-Fi, SSH keys and logs, kept by Airframes and restorable onto new hardware. Local backup files below stay free."
                : "Cloud backups are not open yet. Local backup files below work today."}
            </CardDescription>
          </div>
          {cloud.configured && (
            <Button variant="outline" size="sm" className="self-start" asChild>
              <a href={AIRFRAMES_BILLING_URL} target="_blank" rel="noreferrer">
                See plans <ExternalLink className="ml-2 h-3.5 w-3.5" />
              </a>
            </Button>
          )}
        </CardHeader>
        {!!cloud.backups.length && (
          <CardContent className="space-y-2">
            {cloud.grace ? (
              <GraceNotice grace={cloud.grace} included={false} />
            ) : (
              <p className="text-sm text-muted-foreground">Backups from when your plan included them can still be restored.</p>
            )}
            {cloud.backups.map((b) => (
              <CloudRow
                key={b.id}
                b={b}
                busy={restoring || remove.isPending}
                onRestore={() => (b.encryption === "passphrase" ? setAskPass(b.id) : restore.mutate({ id: b.id }))}
                onDelete={() => remove.mutate(b.id)}
              />
            ))}
          </CardContent>
        )}
      </Card>
    );
  }

  const l = cloud.limits;
  const job = state.job;
  const used = cloud.usage.bytes / Math.max(1, l.quotaBytes);
  const usedPct = Math.min(100, used * 100);
  const encryption = state.settings.encryption;

  return (
    <Card className="bg-card/50 backdrop-blur-sm border-border/50">
      <CardHeader className="flex flex-col sm:flex-row sm:items-start sm:justify-between space-y-0 gap-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Cloud className="h-4 w-4" /> Cloud backups
            <Badge variant="outline" className="bg-emerald-500/10 text-emerald-500 border-emerald-500/30">Included</Badge>
          </CardTitle>
          <CardDescription>
            Settings, Wi-Fi, SSH keys and {l.logDays} days of logs, compressed and encrypted on this device before upload.
            Kept {l.retentionDays} days, up to {l.maxPerDevice} per device and {size(l.maxBackupBytes)} each.
          </CardDescription>
        </div>
        <Button size="sm" className="self-start" onClick={() => start.mutate()} disabled={job.running || start.isPending}>
          {job.running ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Archive className="mr-2 h-3.5 w-3.5" />}
          Back up now
        </Button>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        {cloud.stale && <CloudProblemNotice problem={cloud.stale} stale />}
        {cloud.grace && <GraceNotice grace={cloud.grace} included />}
        {job.running && (
          <div className="space-y-1" data-testid="backup-job">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> {STAGE_LABEL[job.stage] ?? "Working"}
            </div>
          </div>
        )}
        {!job.running && job.finished_at && job.ok === false && (
          <p className="text-destructive">Last backup failed: {job.message}</p>
        )}

        <div className="space-y-1.5">
          <div className="flex justify-between text-muted-foreground">
            <span>Storage used</span>
            <span>
              {size(cloud.usage.bytes)} of {size(l.quotaBytes)} · {cloud.usage.count} backups
            </span>
          </div>
          <Progress
            value={usedPct}
            className="h-2"
            indicatorClassName={used >= NEARLY_FULL ? "bg-amber-500" : undefined}
            aria-label="Cloud backup storage used"
          />
          <p className={used >= NEARLY_FULL ? "text-xs text-amber-600 dark:text-amber-400" : "text-xs text-muted-foreground"}>
            {used >= NEARLY_FULL ? "Nearly full. " : ""}
            When space runs out, the oldest backups are removed. The newest backup of each device and the newest from before
            an update are always kept.
          </p>
        </div>

        <div className="space-y-2">
          {cloud.backups.length ? (
            cloud.backups.map((b) => (
              <CloudRow
                key={b.id}
                b={b}
                busy={restoring || remove.isPending}
                onRestore={() => (b.encryption === "passphrase" ? setAskPass(b.id) : restore.mutate({ id: b.id }))}
                onDelete={() => remove.mutate(b.id)}
              />
            ))
          ) : (
            <p className="text-muted-foreground">No cloud backups yet. The first one runs tonight, or now with Back up now.</p>
          )}
        </div>

        <div className="space-y-4 border-t border-border/50 pt-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Label className="text-sm">Back up every night</Label>
              <p className="text-muted-foreground">At a quiet time between 1 and 5 AM. Backups before updates always run.</p>
            </div>
            <Switch
              checked={state.settings.schedule}
              onCheckedChange={(v) => settings.mutate({ schedule: v })}
              aria-label="Back up every night"
            />
          </div>
          <div className="space-y-2">
            <Label className="text-sm">Encryption</Label>
            <RadioGroup
              value={encryption}
              onValueChange={(v) => {
                if (v === "passphrase" && !state.passphrase_set) setSetPass(true);
                else settings.mutate({ encryption: v as "account" | "passphrase" });
              }}
              className="gap-3"
            >
              <label className="flex items-start gap-3 rounded-lg border border-border/60 p-3">
                <RadioGroupItem value="account" className="mt-0.5" />
                <span>
                  <span className="font-medium">Your account's key</span> (recommended)
                  <span className="block text-muted-foreground">Restore onto any device linked to your account in one click.</span>
                </span>
              </label>
              <label className="flex items-start gap-3 rounded-lg border border-border/60 p-3">
                <RadioGroupItem value="passphrase" className="mt-0.5" />
                <span>
                  <span className="font-medium">Passphrase only</span>
                  <span className="block text-muted-foreground">
                    Airframes can't open your backups. You need the passphrase to restore on new hardware, and a lost
                    passphrase can't be recovered.
                  </span>
                  {encryption === "passphrase" && (
                    <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setSetPass(true)}>
                      Change passphrase
                    </Button>
                  )}
                </span>
              </label>
            </RadioGroup>
          </div>
        </div>
      </CardContent>

      <PassphraseDialog
        open={setPass}
        title="Set a backup passphrase"
        description="New cloud backups are encrypted with this passphrase only. It is kept on this device so nightly backups can run."
        confirm
        action="Save"
        busy={settings.isPending}
        onClose={() => setSetPass(false)}
        onSubmit={(p) => settings.mutate({ encryption: "passphrase", passphrase: p })}
      />
      <PassphraseDialog
        open={askPass !== null}
        title="Enter the backup passphrase"
        description="This backup was encrypted with a passphrase only."
        confirm={false}
        action="Open backup"
        busy={restoring}
        onClose={() => setAskPass(null)}
        onSubmit={(p) => askPass && restore.mutate({ id: askPass, passphrase: p })}
      />
    </Card>
  );
}

function LocalCard({ onError, onStaged }: { onError: (e: unknown) => void; onStaged: (s: StagedRestore) => void }) {
  const [mode, setMode] = useState<"download" | "restore" | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const download = useMutation({
    mutationFn: (p: string) => backupsApi.downloadLocal(p),
    onSuccess: ({ blob, name }) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
      setMode(null);
      toast({ title: "Backup downloaded", description: `${name}, ${size(blob.size)}` });
    },
    onError,
  });
  const restoring = useIsMutating({ mutationKey: ["station-restore"] }) > 0;
  const upload = useMutation({
    mutationKey: ["station-restore"],
    mutationFn: ({ f, p }: { f: File; p: string }) => backupsApi.restoreLocal(f, p),
    onSuccess: (s) => {
      setMode(null);
      setFile(null);
      return onStaged(s);
    },
    onError,
  });

  return (
    <Card className="bg-card/50 backdrop-blur-sm border-border/50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FileArchive className="h-4 w-4" /> Backup file
          <Badge variant="outline" className="font-normal">Free</Badge>
        </CardTitle>
        <CardDescription>
          A single encrypted file with this device's settings, Wi-Fi, SSH keys and the last 7 days of logs. Keep it
          anywhere. No account needed.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 sm:flex-row">
        <Button variant="outline" onClick={() => setMode("download")}>
          <Download className="mr-2 h-4 w-4" /> Download backup
        </Button>
        <Button variant="outline" disabled={restoring} onClick={() => input.current?.click()}>
          <Upload className="mr-2 h-4 w-4" /> Restore from file
        </Button>
        <input
          ref={input}
          type="file"
          accept=".awb,application/octet-stream"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) {
              setFile(f);
              setMode("restore");
            }
          }}
        />
      </CardContent>
      <PassphraseDialog
        open={mode === "download"}
        title="Choose a passphrase"
        description="The file is encrypted with it. You need it to restore, and nobody can recover it for you."
        confirm
        action="Download"
        busy={download.isPending}
        onClose={() => setMode(null)}
        onSubmit={(p) => download.mutate(p)}
      />
      <PassphraseDialog
        open={mode === "restore"}
        title="Enter the file's passphrase"
        description={file ? `${file.name}, ${size(file.size)}` : ""}
        confirm={false}
        action="Open backup"
        busy={restoring}
        onClose={() => {
          setMode(null);
          setFile(null);
        }}
        onSubmit={(p) => file && upload.mutate({ f: file, p })}
      />
    </Card>
  );
}

export default function Backups() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const query = useQuery({
    queryKey: ["backups"],
    queryFn: () => backupsApi.get(),
    refetchInterval: (q) => (q.state.data?.job.running ? 2000 : 30_000),
  });
  const [done, setDone] = useState<{ apps: string[]; errors: string[] } | null>(null);
  const onError = (e: unknown) =>
    toast({ title: "Something went wrong", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
  const [localPreview, setLocalPreview] = useState<StagedRestore | null>(null);
  const onStaged = async (s: StagedRestore) => {
    await qc.cancelQueries({ queryKey: ["backups"] });
    qc.setQueryData<BackupsState>(["backups"], (old) => (old ? { ...old, staged: s } : old));
    if (!qc.getQueryData(["backups"])) {
      // Local restore also works when the first status request failed.
      setLocalPreview(s);
      void qc.invalidateQueries({ queryKey: ["backups"] });
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const restoring = useIsMutating({ mutationKey: ["station-restore"] }) > 0;
  const previous = useMutation({
    mutationKey: ["station-restore"],
    mutationFn: backupsApi.previewPrevious,
    onSuccess: onStaged,
    onError,
  });
  const apply = useMutation({
    mutationKey: ["station-restore"],
    mutationFn: backupsApi.applyRestore,
    onSuccess: (r) => {
      setLocalPreview(null);
      setDone({ apps: r.apps, errors: r.errors });
      qc.invalidateQueries();
    },
    onError,
  });
  const discard = useMutation({
    mutationKey: ["station-restore"],
    mutationFn: backupsApi.discardRestore,
    onSuccess: () => {
      setLocalPreview(null);
      return qc.invalidateQueries({ queryKey: ["backups"] });
    },
    onError,
  });

  const state = query.data;
  const staged = state ? state.staged : localPreview;
  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-10">
      <div>
        <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">
          Backups
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Everything needed to bring this device back after a failed SD card or onto new hardware: settings, apps, Wi-Fi,
          SSH keys and recent logs.
        </p>
      </div>

      {done && (
        <Card className="border-emerald-500/40 bg-emerald-500/5">
          <CardContent className="space-y-1 py-4 text-sm">
            <div className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" /> Restored
              {done.apps.length ? `, with ${done.apps.length} apps reinstalled` : ""}.
            </div>
            {done.errors.map((e) => (
              <p key={e} className="text-amber-500">{e}</p>
            ))}
          </CardContent>
        </Card>
      )}

      {query.isError && (
        <Card className="border-destructive/40">
          <CardContent className="py-4 text-sm">The device's manager could not be reached: {String(query.error)}</CardContent>
        </Card>
      )}

      {state?.previous_available && !state.staged && (
        <Card>
          <CardHeader>
            <CardTitle>Previous settings</CardTitle>
            <CardDescription>Review the safety copy made before your last restore. Previewing it changes nothing.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" disabled={restoring} onClick={() => previous.mutate()}>
              Preview previous settings
            </Button>
          </CardContent>
        </Card>
      )}

      {staged && (
        <RestorePreview
          key={staged.token}
          staged={staged}
          busy={restoring}
          onApply={() => apply.mutate(staged.token)}
          onDiscard={() => discard.mutate()}
        />
      )}

      {state && <CloudCard state={state} onError={onError} onStaged={onStaged} />}
      <LocalCard onError={onError} onStaged={onStaged} />
    </div>
  );
}
