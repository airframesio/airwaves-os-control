import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Hash,
  Layers,
  Loader2,
  Plug,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useWriteSerials } from "@/hooks/useAirwavesApi";
import { systemApi, type SerialWriteResult, type WriteSerialsResponse } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  DEFAULT_OPTIONS,
  FUNCTIONS,
  MAX_SERIAL_LENGTH,
  buildRows,
  functionForMode,
  generateSerials,
  initiallyIncluded,
  isWritable,
  portLabel,
  type Row,
  type SchemeOptions,
  type SerialRadio,
} from "./serialModel";

type StepId = "plan" | "review" | "done";
const STEPS: { id: StepId; label: string }[] = [
  { id: "plan", label: "Choose serials" },
  { id: "review", label: "Review" },
  { id: "done", label: "Write" },
];

/**
 * Give RTL-SDRs serials of their own: numbered (001, 002, ...) or by
 * function (ACARS-01, VDL2-01, ... or 101, 201, ...), handed out in USB port
 * order. Any generated serial can be typed over. The manager stops the apps
 * using the radios, writes each EEPROM, and starts them again.
 */
export default function SerialWizard({
  open,
  onOpenChange,
  radios,
  modes,
  onWritten,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  radios: SerialRadio[];
  /** What each radio does now (xng mode by radio id), to suggest functions. */
  modes?: Record<string, string | undefined>;
  /** Old radio id to new id, for radios that re-enumerated. */
  onWritten?: (renamed: Record<string, string>) => void;
}) {
  const [step, setStep] = useState<StepId>("plan");
  const [options, setOptions] = useState<SchemeOptions>(DEFAULT_OPTIONS);
  const [included, setIncluded] = useState<Set<string>>(new Set());
  const [functions, setFunctions] = useState<Record<string, string>>({});
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [result, setResult] = useState<WriteSerialsResponse | null>(null);
  // Radios as they were when written (their ids change with the serial).
  const [written, setWritten] = useState<SerialRadio[]>([]);
  const check = useWriteSerials();
  const write = useWriteSerials();

  // Start fresh each time it opens (radios as they are now).
  useEffect(() => {
    if (!open) return;
    setStep("plan");
    setOptions(DEFAULT_OPTIONS);
    setIncluded(initiallyIncluded(radios));
    setFunctions(Object.fromEntries(radios.map((r) => [r.id, functionForMode(modes?.[r.id])])));
    setOverrides({});
    setResult(null);
    check.reset();
    write.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const generated = useMemo(
    () => generateSerials(radios, included, functions, options),
    [radios, included, functions, options],
  );
  const rows = useMemo(() => buildRows(radios, included, generated, overrides), [radios, included, generated, overrides]);
  const changes = rows.filter((r) => r.changed);
  const others = radios.filter((r) => !isWritable(r));
  const problem = rows.some((r) => r.included && r.problem)
    ? "Fix the highlighted serials first."
    : changes.length === 0
      ? "No serials to change."
      : null;

  const request = () => ({ serials: changes.map((r) => ({ device_id: r.radio.id, serial: r.serial })) });
  const review = () => {
    check.mutate({ ...request(), dry_run: true });
    setStep("review");
  };
  const run = () => {
    setWritten(radios);
    write.mutate(request(), {
      onSuccess: (data) => {
        setResult(data);
        setStep("done");
        const renamed: Record<string, string> = {};
        for (const r of data.results) if (r.new_device_id && r.new_device_id !== r.device_id) renamed[r.device_id] = r.new_device_id;
        onWritten?.(renamed);
      },
    });
  };

  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const writing = write.isPending;

  return (
    <Dialog open={open} onOpenChange={(v) => !writing && onOpenChange(v)}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="space-y-2 border-b border-border/60 px-5 pb-6 pt-8 text-left sm:px-8">
          <DialogTitle className="text-2xl font-semibold tracking-tight">Set radio serials</DialogTitle>
          <DialogDescription className="max-w-2xl text-sm">
            RTL-SDRs often leave the factory with the same serial. A serial of their own lets every app find the same
            radio after a reboot or a replug, whichever USB port it ends up in.
          </DialogDescription>
          <ol className="flex flex-wrap items-center gap-2 pt-4" aria-label="Steps">
            {STEPS.map((s, i) => {
              const done = i < stepIndex;
              const active = i === stepIndex;
              return (
                <li key={s.id} className="flex items-center gap-2">
                  <span
                    className={cn(
                      "flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm",
                      active ? "bg-primary/10 text-primary" : done ? "text-foreground" : "text-muted-foreground",
                    )}
                    aria-current={active ? "step" : undefined}
                  >
                    <span
                      className={cn(
                        "flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold",
                        active
                          ? "bg-primary text-primary-foreground"
                          : done
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                            : "bg-muted text-muted-foreground",
                      )}
                    >
                      {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                    </span>
                    {s.label}
                  </span>
                  {i < STEPS.length - 1 && <span className="h-px w-6 bg-border" aria-hidden />}
                </li>
              );
            })}
          </ol>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-7 sm:px-8">
          {step === "plan" && (
            <PlanStep
              rows={rows}
              others={others}
              options={options}
              setOptions={setOptions}
              functions={functions}
              setFunction={(id, f) => setFunctions((prev) => ({ ...prev, [id]: f }))}
              setIncluded={(id, on) =>
                setIncluded((prev) => {
                  const next = new Set(prev);
                  if (on) next.add(id);
                  else next.delete(id);
                  return next;
                })
              }
              setOverride={(id, v) => setOverrides((prev) => ({ ...prev, [id]: v }))}
              resetOverride={(id) =>
                setOverrides((prev) => {
                  const next = { ...prev };
                  delete next[id];
                  return next;
                })
              }
            />
          )}
          {step === "review" && (
            <ReviewStep changes={changes} checking={check.isPending} check={check.data} checkError={check.error} writing={writing} />
          )}
          {step === "done" && result && <DoneStep result={result} radios={written} />}
          {write.error && (
            <div className="mt-6 flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>{write.error.message}</div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/20 px-5 py-5 sm:px-8">
          {step === "done" ? (
            <span />
          ) : (
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={writing}>
              Cancel
            </Button>
          )}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {step === "plan" && (
              <>
                {problem && <span className="text-sm text-muted-foreground">{problem}</span>}
                <Button onClick={review} disabled={!!problem}>
                  Continue <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              </>
            )}
            {step === "review" && (
              <>
                <Button variant="outline" onClick={() => setStep("plan")} disabled={writing}>
                  <ChevronLeft className="mr-1 h-4 w-4" /> Back
                </Button>
                <Button onClick={run} disabled={writing || check.isPending || !!check.error}>
                  {writing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {writing ? "Writing…" : `Write ${changes.length} serial${changes.length === 1 ? "" : "s"}`}
                </Button>
              </>
            )}
            {step === "done" && <Button onClick={() => onOpenChange(false)}>Done</Button>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SchemeCard({
  active,
  onClick,
  icon: Icon,
  title,
  example,
  description,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  example: string;
  description: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex flex-1 items-start gap-3 rounded-xl border p-4 text-left transition-colors",
        active ? "border-primary/60 bg-primary/5 ring-1 ring-primary/30" : "border-border/70 hover:bg-muted/40",
      )}
    >
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
          active ? "bg-primary/12 text-primary" : "bg-muted text-muted-foreground",
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="mt-0.5 block font-mono text-xs text-muted-foreground">{example}</span>
        <span className="mt-1.5 block text-xs text-muted-foreground">{description}</span>
      </span>
    </button>
  );
}

function PlanStep({
  rows,
  others,
  options,
  setOptions,
  functions,
  setFunction,
  setIncluded,
  setOverride,
  resetOverride,
}: {
  rows: Row[];
  others: SerialRadio[];
  options: SchemeOptions;
  setOptions: (o: SchemeOptions) => void;
  functions: Record<string, string>;
  setFunction: (id: string, f: string) => void;
  setIncluded: (id: string, on: boolean) => void;
  setOverride: (id: string, v: string) => void;
  resetOverride: (id: string) => void;
}) {
  const set = (patch: Partial<SchemeOptions>) => setOptions({ ...options, ...patch });
  const byFunction = options.scheme === "function";

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        No RTL-SDRs are plugged in. Other radios keep the serial they were made with.
      </div>
    );
  }

  return (
    <div className="space-y-7">
      <section className="space-y-3">
        <h3 className="text-base font-semibold">How should they be numbered?</h3>
        <div className="flex flex-col gap-3 sm:flex-row">
          <SchemeCard
            active={!byFunction}
            onClick={() => set({ scheme: "numbered" })}
            icon={Hash}
            title="In order"
            example="001, 002, 003"
            description="One count across all radios, in USB port order."
          />
          <SchemeCard
            active={byFunction}
            onClick={() => set({ scheme: "function" })}
            icon={Layers}
            title="By function"
            example={options.style === "range" ? "101, 102, 201" : "ACARS-01, ACARS-02, VDL2-01"}
            description="Each function counts up on its own, so the serial says what the radio is for."
          />
        </div>

        {byFunction ? (
          <div className="flex flex-wrap items-end gap-4 pt-1">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Style</Label>
              <Select value={options.style} onValueChange={(v) => set({ style: v as SchemeOptions["style"] })}>
                <SelectTrigger className="h-9 w-[300px] max-w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="prefix">Name and number (ACARS-01)</SelectItem>
                  <SelectItem value="range">Number ranges (ACARS 101, VDL2 201)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-4 pt-1">
            <div className="space-y-1.5">
              <Label htmlFor="serial-prefix" className="text-xs text-muted-foreground">
                Prefix (optional)
              </Label>
              <Input
                id="serial-prefix"
                value={options.prefix}
                onChange={(e) => set({ prefix: e.target.value.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 10) })}
                placeholder="SDR-"
                className="h-9 w-[140px] font-mono"
                autoComplete="off"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="serial-start" className="text-xs text-muted-foreground">
                Start at
              </Label>
              <Input
                id="serial-start"
                type="number"
                min={0}
                value={options.start}
                onChange={(e) => set({ start: Math.max(0, Number(e.target.value) || 0) })}
                className="h-9 w-[100px] font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Digits</Label>
              <Select value={String(options.digits)} onValueChange={(v) => set({ digits: Number(v) })}>
                <SelectTrigger className="h-9 w-[110px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 8].map((d) => (
                    <SelectItem key={d} value={String(d)}>
                      {d === 1 ? "No padding" : `${d} (${"0".repeat(d - 1)}1)`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div>
          <h3 className="text-base font-semibold">Radios</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Listed by USB port. Type over any serial to choose your own; up to {MAX_SERIAL_LENGTH} letters, digits, - and _.
          </p>
        </div>
        <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70">
          {rows.map((row) => (
            <RadioRow
              key={row.radio.id}
              row={row}
              byFunction={byFunction}
              fn={functions[row.radio.id] ?? "other"}
              onFunction={(f) => setFunction(row.radio.id, f)}
              onInclude={(on) => setIncluded(row.radio.id, on)}
              onSerial={(v) => setOverride(row.radio.id, v)}
              onReset={() => resetOverride(row.radio.id)}
            />
          ))}
        </div>
        {others.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {others.map((r) => r.name).join(", ")} {others.length === 1 ? "keeps its" : "keep their"} factory serial
            {others.length === 1 ? "" : "s"}; only RTL-SDR serials can be changed.
          </p>
        )}
      </section>
    </div>
  );
}

function RadioRow({
  row,
  byFunction,
  fn,
  onFunction,
  onInclude,
  onSerial,
  onReset,
}: {
  row: Row;
  byFunction: boolean;
  fn: string;
  onFunction: (f: string) => void;
  onInclude: (on: boolean) => void;
  onSerial: (v: string) => void;
  onReset: () => void;
}) {
  const r = row.radio;
  const port = portLabel(r);
  return (
    <div className={cn("grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center", !row.included && "bg-muted/20")}>
      <div className="flex min-w-0 items-start gap-3">
        <Checkbox
          id={`serial-use-${r.id}`}
          checked={row.included}
          onCheckedChange={(v) => onInclude(v === true)}
          className="mt-0.5"
          aria-label={`Change the serial of ${r.name}`}
        />
        <label htmlFor={`serial-use-${r.id}`} className="min-w-0 cursor-pointer">
          <span className="block truncate text-sm font-medium">{r.name}</span>
          <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {port && <span>{port}</span>}
            <span>
              Now <span className="font-mono">{r.serial || "none"}</span>
            </span>
          </span>
          {!row.included && row.problem && (
            <span className="mt-1 flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-3 w-3" /> {row.problem}
            </span>
          )}
        </label>
      </div>
      {row.included && (
        <div className="flex flex-wrap items-start gap-2 pl-7 sm:justify-end sm:pl-0">
          {byFunction && (
            <Select value={fn} onValueChange={onFunction}>
              <SelectTrigger className="h-9 w-[140px]" aria-label={`Function of ${r.name}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FUNCTIONS.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <div className="space-y-1">
            <div className="relative">
              <Input
                value={row.serial}
                onChange={(e) => onSerial(e.target.value.replace(/\s/g, ""))}
                maxLength={MAX_SERIAL_LENGTH}
                className={cn(
                  "h-9 w-[170px] pr-9 font-mono",
                  row.problem && "border-destructive focus-visible:ring-destructive/40",
                )}
                aria-label={`New serial for ${r.name}`}
                aria-invalid={!!row.problem}
                autoComplete="off"
                spellCheck={false}
              />
              {row.edited && (
                <button
                  type="button"
                  onClick={onReset}
                  className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                  title={`Back to ${row.generated}`}
                  aria-label={`Back to ${row.generated}`}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="h-4 text-xs">
              {row.problem ? (
                <span className="text-destructive">{row.problem}</span>
              ) : row.edited ? (
                <span className="text-muted-foreground">Your own</span>
              ) : !row.changed ? (
                <span className="text-muted-foreground">No change</span>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ReviewStep({
  changes,
  checking,
  check,
  checkError,
  writing,
}: {
  changes: Row[];
  checking: boolean;
  check?: WriteSerialsResponse;
  checkError: Error | null;
  writing: boolean;
}) {
  const apps = check?.apps_stopped ?? [];
  const seconds = Math.max(10, changes.length * 8);
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h3 className="text-base font-semibold">
          {changes.length} new serial{changes.length === 1 ? "" : "s"}
        </h3>
        <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70">
          {changes.map((row) => (
            <div key={row.radio.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{row.radio.name}</div>
                <div className="text-xs text-muted-foreground">{portLabel(row.radio)}</div>
              </div>
              <div className="flex items-center gap-2 font-mono text-sm">
                <span className="text-muted-foreground line-through decoration-muted-foreground/50">
                  {row.radio.serial || "none"}
                </span>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
                <span className="font-semibold">{row.serial}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border/70 bg-muted/20 p-4 text-sm">
        <div className="font-medium">What happens</div>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-muted-foreground">
          <li>
            {checking ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking which apps use these radios…
              </span>
            ) : apps.length > 0 ? (
              <>
                {listNames(apps.map((a) => a.name))} {apps.length === 1 ? "stops" : "stop"} while the serials are written
                and {apps.length === 1 ? "starts" : "start"} again with settings that follow the new serials.
              </>
            ) : (
              "No running app uses these radios, so nothing has to stop."
            )}
          </li>
          <li>Each radio is reset so the new serial takes effect. This takes about {seconds} seconds in all.</li>
          <li>Keep the radios plugged in until it finishes. Some hubs need a replug afterwards; you'll be told which.</li>
        </ul>
      </section>

      {checkError && (
        <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>{checkError.message}</div>
        </div>
      )}
      {writing && (
        <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm text-primary">
          <Loader2 className="h-4 w-4 animate-spin" />
          Writing serials. Don't unplug any radios.
        </div>
      )}
    </div>
  );
}

const STATUS: Record<SerialWriteResult["status"], { label: string; className: string; icon: typeof CheckCircle2 }> = {
  written: { label: "Written", className: "text-emerald-600 dark:text-emerald-400", icon: CheckCircle2 },
  unchanged: { label: "No change", className: "text-muted-foreground", icon: CheckCircle2 },
  planned: { label: "Planned", className: "text-muted-foreground", icon: CheckCircle2 },
  replug: { label: "Replug", className: "text-amber-600 dark:text-amber-400", icon: Plug },
  failed: { label: "Failed", className: "text-destructive", icon: XCircle },
};

function DoneStep({ result, radios }: { result: WriteSerialsResponse; radios: SerialRadio[] }) {
  const [rebooting, setRebooting] = useState(false);
  const replug = result.results.filter((r) => r.status === "replug");
  const failed = result.results.filter((r) => r.status === "failed");
  const written = result.results.filter((r) => r.status === "written");
  const name = (id: string) => radios.find((r) => r.id === id)?.name ?? id;
  const reboot = async () => {
    setRebooting(true);
    try {
      await systemApi.reboot();
    } catch {
      setRebooting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        {failed.length === 0 && replug.length === 0 ? (
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-500" />
        ) : (
          <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-amber-500" />
        )}
        <div>
          <h3 className="text-lg font-semibold">
            {failed.length === 0 && replug.length === 0
              ? `${written.length} serial${written.length === 1 ? "" : "s"} written`
              : failed.length > 0
                ? `${failed.length} radio${failed.length === 1 ? "" : "s"} couldn't be changed`
                : "Almost done"}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {result.apps_restarted.length > 0
              ? `${listNames(result.apps_restarted)} ${result.apps_restarted.length === 1 ? "is" : "are"} running again with the new serials.`
              : "App settings now name the new serials."}
          </p>
        </div>
      </div>

      <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70">
        {result.results.map((r) => {
          const s = STATUS[r.status];
          const Icon = s.icon;
          return (
            <div key={r.device_id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{name(r.device_id)}</div>
                <div className="font-mono text-xs text-muted-foreground">
                  {r.old_serial || "none"} → {r.serial}
                </div>
                {r.message && <div className={cn("mt-1 text-xs", s.className)}>{r.message}</div>}
              </div>
              <Badge variant="outline" className={cn("gap-1", s.className)}>
                <Icon className="h-3 w-3" /> {s.label}
              </Badge>
            </div>
          );
        })}
      </div>

      {replug.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm">
          <div className="flex items-start gap-3">
            <Plug className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <div className="font-medium">
                Unplug and replug {replug.length === 1 ? "this radio" : "these radios"}, or restart the device
              </div>
              <div className="text-muted-foreground">
                The new serial is stored, but the USB port didn't pick it up yet. Apps find the radio by its new serial
                once it's back.
              </div>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={reboot} disabled={rebooting}>
            {rebooting && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
            {rebooting ? "Restarting…" : "Restart device"}
          </Button>
        </div>
      )}

      {result.warnings.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-border/70 p-4 text-sm">
          <div className="font-medium">Worth a look</div>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            {result.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
