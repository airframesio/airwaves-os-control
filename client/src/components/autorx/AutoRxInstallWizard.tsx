import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Check, ChevronLeft, ChevronRight, Loader2, Radio } from "lucide-react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import type { CatalogApp } from "@/lib/api";
import { useAppCatalog, useSdrDevices } from "@/hooks/useAirwavesApi";
import { Section, locationSummary, useStationLocation } from "@/components/planewatch/PlaneWatchParts";
import {
  APRS_SERVERS,
  envFromSettings,
  extrasProblem,
  radioProblem,
  radiosProblem,
  scanProblem,
  settingsFromEnv,
  sharingProblem,
  type AutoRxSettings,
} from "./autoRxModel";

type StepId = "radios" | "scan" | "sharing" | "extras" | "review";
const STEPS: StepId[] = ["radios", "scan", "sharing", "extras", "review"];
const LABELS: Record<StepId, string> = {
  radios: "Radios",
  scan: "Scanning",
  sharing: "Station & sharing",
  extras: "Extras",
  review: "Review",
};

function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      {/* The label wraps its control, so the two are associated. */}
      <Label className="flex flex-col items-stretch gap-1.5 text-sm font-medium">
        {label}
        <span className="font-normal">{children}</span>
      </Label>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: React.ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-border/70 px-4 py-3.5">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

/**
 * radiosonde_auto_rx setup: RTL-SDRs (only free ones), scan range, station
 * name and the opt-in uploads (SondeHub, APRS), then the extras auto_rx
 * offers (ChaseMapper/OziMux, e-mail alerts, rotator, web control).
 */
export default function AutoRxInstallWizard({
  app,
  open,
  onOpenChange,
  installing,
  onConfirm,
  initialEnv,
  confirmLabel,
}: {
  app: CatalogApp;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  installing: boolean;
  onConfirm: (env: Record<string, string>, imageTag: string) => void;
  /** The installed app's env when changing settings. */
  initialEnv?: Record<string, string>;
  confirmLabel?: string;
}) {
  const { data: devices, isLoading: devicesLoading } = useSdrDevices();
  const { data: catalog } = useAppCatalog();
  const locQuery = useStationLocation(open);
  const loc = locQuery.data;
  const locationSet = !!loc?.set;

  const [step, setStep] = useState(0);
  const [s, setS] = useState<AutoRxSettings>(() => settingsFromEnv({ ...(app.env ?? {}), ...(initialEnv ?? {}) }));

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setS(settingsFromEnv({ ...(app.env ?? {}), ...(initialEnv ?? {}) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = <K extends keyof AutoRxSettings>(k: K, v: AutoRxSettings[K]) => setS((p) => ({ ...p, [k]: v }));
  const appNames = useMemo(
    () => Object.fromEntries((catalog ?? []).map((a) => [a.id, a.name])),
    [catalog],
  );
  const rtls = (devices ?? []).filter((d) => /rtl/i.test(String(d.device_type)) || /rtl/i.test(d.model ?? ""));
  const others = (devices ?? []).length - rtls.length;
  const missing = devicesLoading ? [] : s.radios.filter((r) => !rtls.some((d) => d.serial === r.serial));

  const toggleRadio = (serial: string, deviceId: string) =>
    setS((p) => {
      const has = p.radios.some((r) => r.serial === serial);
      if (has) return { ...p, radios: p.radios.filter((r) => r.serial !== serial) };
      if (p.radios.length >= 3) return p;
      return { ...p, radios: [...p.radios, { serial, deviceId }] };
    });

  const current = STEPS[Math.min(step, STEPS.length - 1)];
  const problems: Record<StepId, string | null> = {
    radios: radiosProblem(s),
    scan: scanProblem(s),
    sharing: sharingProblem(s, locationSet),
    extras: extrasProblem(s),
    review: null,
  };
  problems.review = problems.radios ?? problems.scan ?? problems.sharing ?? problems.extras;
  const problem = problems[current];
  const last = step >= STEPS.length - 1;
  const env = useMemo(() => envFromSettings(s), [s]);

  const shareLabel = !locationSet
    ? "No location set"
    : loc?.sharing.feeders === "approximate"
      ? "Approximate (as set for feeders in Settings)"
      : loc?.sharing.feeders === "hidden"
        ? "Hidden: uploads send no station position"
        : "Exact";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="space-y-2 border-b border-border/60 px-5 pb-6 pt-8 text-left sm:px-8">
          <DialogTitle className="text-2xl font-semibold tracking-tight">
            {initialEnv ? "radiosonde_auto_rx settings" : "Set up radiosonde_auto_rx"}
          </DialogTitle>
          <DialogDescription className="max-w-2xl text-sm">
            Find and track weather balloons (radiosondes). Sondes it hears show on the Map with their track and
            predicted landing spot.
          </DialogDescription>
          <ol className="flex flex-wrap items-center gap-2 pt-4" aria-label="Steps">
            {STEPS.map((id, i) => {
              const done = i < step;
              const active = i === step;
              return (
                <li key={id} className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={i > step}
                    onClick={() => setStep(i)}
                    className={cn(
                      "flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm transition-colors",
                      active
                        ? "bg-primary/10 text-primary"
                        : done
                          ? "text-foreground hover:bg-muted"
                          : "text-muted-foreground",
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
                    {LABELS[id]}
                  </button>
                  {i < STEPS.length - 1 && <span className="h-px w-5 bg-border" aria-hidden />}
                </li>
              );
            })}
          </ol>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-7 sm:px-8">
          {current === "radios" && (
            <Section
              title="Which RTL-SDRs should it use?"
              description="auto_rx needs RTL-SDRs of its own, with a serial each. With two or three it can track several sondes at once while still scanning."
            >
              {devicesLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Looking for radios…
                </div>
              ) : rtls.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                  No RTL-SDR is plugged in. Plug one in, then come back.
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {rtls.map((d) => {
                    const why = radioProblem(d, appNames);
                    const picked = !!d.serial && s.radios.some((r) => r.serial === d.serial);
                    const full = !picked && s.radios.length >= 3;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        disabled={(!!why && !picked) || full}
                        onClick={() => d.serial && toggleRadio(d.serial, d.id)}
                        className={cn(
                          "flex flex-col items-start gap-1.5 rounded-xl border px-4 py-3.5 text-left transition-colors",
                          picked
                            ? "border-primary bg-primary/5 ring-1 ring-primary"
                            : "border-border/70 hover:border-foreground/30",
                          (why || full) && !picked && "cursor-not-allowed opacity-60 hover:border-border/70",
                        )}
                      >
                        <span className="flex w-full items-center gap-2">
                          <Radio className="h-4 w-4 text-muted-foreground" />
                          <span className="font-medium">{d.configured_name || d.name}</span>
                          {picked && (
                            <Badge className="ml-auto" variant="secondary">
                              Radio {s.radios.findIndex((r) => r.serial === d.serial) + 1}
                            </Badge>
                          )}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          Serial {d.serial ?? "none"}
                          {d.assigned_to ? ` · used by ${d.assigned_to}` : ""}
                        </span>
                        {why && !picked && <span className="text-xs text-amber-600 dark:text-amber-400">{why}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
              {/* Picked radios that aren't plugged in now stay until removed. */}
              {missing.map((r) => (
                <div
                  key={r.serial}
                  className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-amber-500/50 px-4 py-3 text-sm"
                >
                  <span>
                    Radio {s.radios.findIndex((x) => x.serial === r.serial) + 1}, serial{" "}
                    <span className="font-mono">{r.serial}</span>, isn't plugged in.
                  </span>
                  <Button variant="outline" size="sm" onClick={() => toggleRadio(r.serial, r.deviceId)}>
                    Remove
                  </Button>
                </div>
              ))}
              {others > 0 && (
                <p className="text-sm text-muted-foreground">
                  {others === 1 ? "One other radio isn't" : `${others} other radios aren't`} listed: auto_rx works with
                  RTL-SDRs only. xng can decode sondes on any radio.
                </p>
              )}
              <p className="text-sm text-muted-foreground">
                Serials and radio names are on the{" "}
                <Link href="/devices" className="text-primary underline-offset-2 hover:underline">
                  Radios
                </Link>{" "}
                page.
              </p>
            </Section>
          )}

          {current === "scan" && (
            <div className="space-y-8">
              <Section
                title="What to scan"
                description="auto_rx sweeps this range for sonde signals and starts a decoder for each one it finds. Most sondes fly at 400-406 MHz."
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Lowest frequency (MHz)">
                    <Input inputMode="decimal" value={s.minFreq} onChange={(e) => set("minFreq", e.target.value)} />
                  </Field>
                  <Field label="Highest frequency (MHz)">
                    <Input inputMode="decimal" value={s.maxFreq} onChange={(e) => set("maxFreq", e.target.value)} />
                  </Field>
                  <Field
                    label="Only these frequencies"
                    hint="Skip scanning and listen only here. Comma-separated MHz, empty to scan."
                    className="sm:col-span-2"
                  >
                    <Input value={s.onlyScan} placeholder="402.500, 403.010" onChange={(e) => set("onlyScan", e.target.value)} />
                  </Field>
                  <Field label="Also check these" hint="Checked on every pass, even if the scan misses them.">
                    <Input value={s.alwaysScan} onChange={(e) => set("alwaysScan", e.target.value)} />
                  </Field>
                  <Field label="Skip these" hint="Local interference that looks like a sonde.">
                    <Input value={s.neverScan} onChange={(e) => set("neverScan", e.target.value)} />
                  </Field>
                </div>
              </Section>
              <Section title="Radio settings" description="These apply to every radio auto_rx uses.">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Gain (dB)" hint="-1 lets the radio pick.">
                    <Input inputMode="decimal" value={s.gain} onChange={(e) => set("gain", e.target.value)} />
                  </Field>
                  <Field label="Frequency correction (ppm)" hint="0 for TCXO radios such as the RTL-SDR Blog V3/V4.">
                    <Input inputMode="decimal" value={s.ppm} onChange={(e) => set("ppm", e.target.value)} />
                  </Field>
                </div>
                <Toggle
                  label="Bias tee"
                  hint="Powers a preamp or filter on the antenna cable. Leave off unless you have one."
                  checked={s.bias}
                  onChange={(v) => set("bias", v)}
                />
              </Section>
            </div>
          )}

          {current === "sharing" && (
            <div className="space-y-8">
              <Section
                title="Station"
                description="The station location from Settings is used for landing distances and, only if you turn uploads on, sent with them."
              >
                <dl className="divide-y divide-border/60 rounded-xl border border-border/70 text-sm">
                  <div className="flex flex-wrap justify-between gap-3 px-5 py-3.5">
                    <dt className="text-muted-foreground">Location</dt>
                    <dd className="text-right font-medium">{locationSummary(loc)}</dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-3 px-5 py-3.5">
                    <dt className="text-muted-foreground">Shared with uploads</dt>
                    <dd className="text-right font-medium">{shareLabel}</dd>
                  </div>
                </dl>
                {!locationSet && (
                  <p className="text-sm text-muted-foreground">
                    Set it in{" "}
                    <Link href="/settings" className="text-primary underline-offset-2 hover:underline">
                      Settings
                    </Link>{" "}
                    to see landing distances and to upload.
                  </p>
                )}
                <Field label="Callsign or station name" hint="Shown with your uploads. Letters, digits, - _ and /.">
                  <Input value={s.callsign} placeholder="KE7ABC" onChange={(e) => set("callsign", e.target.value.toUpperCase())} />
                </Field>
              </Section>

              <Section
                title="Uploads"
                description="Off by default. Nothing leaves this device unless you turn one on."
              >
                <Toggle
                  label="Upload to SondeHub"
                  hint="The worldwide community map of sondes. Helps recovery and gives better landing predictions back."
                  checked={s.sondehub}
                  onChange={(v) => set("sondehub", v)}
                />
                {s.sondehub && (
                  <Field label="Contact e-mail (optional)" hint="SondeHub uses it only to reach you about your uploads.">
                    <Input value={s.sondehubEmail} onChange={(e) => set("sondehubEmail", e.target.value)} />
                  </Field>
                )}
                <Toggle
                  label="Upload to APRS"
                  hint="Needs an amateur radio license. Goes to radiosondy.info or wettersonde.net."
                  checked={s.aprs}
                  onChange={(v) => set("aprs", v)}
                />
                {s.aprs && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="APRS callsign" hint="Empty uses the callsign above.">
                      <Input value={s.aprsUser} onChange={(e) => set("aprsUser", e.target.value.toUpperCase())} />
                    </Field>
                    <Field label="APRS-IS passcode">
                      <Input type="password" value={s.aprsPass} onChange={(e) => set("aprsPass", e.target.value)} />
                    </Field>
                    <Field label="Server">
                      <Select value={s.aprsServer} onValueChange={(v) => set("aprsServer", v)}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {APRS_SERVERS.map((a) => (
                            <SelectItem key={a} value={a}>
                              {a}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    <div className="flex items-end">
                      <Toggle
                        label="Station beacon"
                        hint="Also put this station on the APRS map."
                        checked={s.aprsBeacon}
                        onChange={(v) => set("aprsBeacon", v)}
                      />
                    </div>
                  </div>
                )}
              </Section>
            </div>
          )}

          {current === "extras" && (
            <div className="space-y-8">
              <Section
                title="Chase tools"
                description="Send each sonde's position to ChaseMapper or OziMux on your network, for chasing a sonde by car."
              >
                <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
                  <Field label="ChaseMapper / OziMux address" hint="Empty turns it off.">
                    <Input value={s.summaryHost} placeholder="192.168.1.50" onChange={(e) => set("summaryHost", e.target.value)} />
                  </Field>
                  <Field label="Port">
                    <Input inputMode="numeric" value={s.summaryPort} onChange={(e) => set("summaryPort", e.target.value)} />
                  </Field>
                </div>
              </Section>

              <Section title="E-mail alerts" description="auto_rx can e-mail you when it hears a new sonde or one lands nearby.">
                <Toggle label="Send e-mail alerts" checked={s.email} onChange={(v) => set("email", v)} />
                {s.email && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Send to" hint="Several addresses: separate with commas.">
                      <Input value={s.emailTo} onChange={(e) => set("emailTo", e.target.value)} />
                    </Field>
                    <Field label="From address">
                      <Input value={s.emailFrom} onChange={(e) => set("emailFrom", e.target.value)} />
                    </Field>
                    <Field label="SMTP server">
                      <Input value={s.smtpServer} placeholder="smtp.example.com" onChange={(e) => set("smtpServer", e.target.value)} />
                    </Field>
                    <div className="grid grid-cols-2 gap-4">
                      <Field label="Port">
                        <Input inputMode="numeric" value={s.smtpPort} onChange={(e) => set("smtpPort", e.target.value)} />
                      </Field>
                      <Field label="Security">
                        <Select value={s.smtpSecurity} onValueChange={(v) => set("smtpSecurity", v as AutoRxSettings["smtpSecurity"])}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="TLS">STARTTLS</SelectItem>
                            <SelectItem value="SSL">SSL</SelectItem>
                            <SelectItem value="None">None</SelectItem>
                          </SelectContent>
                        </Select>
                      </Field>
                    </div>
                    <Field label="SMTP login (optional)">
                      <Input value={s.smtpLogin} onChange={(e) => set("smtpLogin", e.target.value)} />
                    </Field>
                    <Field label="SMTP password (optional)">
                      <Input type="password" value={s.smtpPassword} onChange={(e) => set("smtpPassword", e.target.value)} />
                    </Field>
                    <Toggle label="When a new sonde is heard" checked={s.emailLaunch} onChange={(v) => set("emailLaunch", v)} />
                    <Toggle label="When one lands nearby" checked={s.emailLanding} onChange={(v) => set("emailLanding", v)} />
                    {s.emailLanding && (
                      <Field label="Nearby means within (km)">
                        <Input inputMode="decimal" value={s.landingKm} onChange={(e) => set("landingKm", e.target.value)} />
                      </Field>
                    )}
                  </div>
                )}
              </Section>

              <Section
                title="Antenna rotator"
                description="Point a directional antenna at the sonde through rotctld (Hamlib) on your network."
              >
                <Toggle label="Control a rotator" checked={s.rotator} onChange={(v) => set("rotator", v)} />
                {s.rotator && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="rotctld address">
                      <Input value={s.rotatorHost} onChange={(e) => set("rotatorHost", e.target.value)} />
                    </Field>
                    <Field label="Port">
                      <Input inputMode="numeric" value={s.rotatorPort} onChange={(e) => set("rotatorPort", e.target.value)} />
                    </Field>
                    <Toggle label="Azimuth only" checked={s.rotatorAzOnly} onChange={(v) => set("rotatorAzOnly", v)} />
                    <Toggle label="Go home when idle" checked={s.rotatorHoming} onChange={(v) => set("rotatorHoming", v)} />
                    {s.rotatorHoming && (
                      <>
                        <Field label="Home azimuth (°)">
                          <Input inputMode="decimal" value={s.homeAz} onChange={(e) => set("homeAz", e.target.value)} />
                        </Field>
                        <Field label="Home elevation (°)">
                          <Input inputMode="decimal" value={s.homeEl} onChange={(e) => set("homeEl", e.target.value)} />
                        </Field>
                      </>
                    )}
                  </div>
                )}
              </Section>

              <Section
                title="auto_rx web page"
                description="auto_rx's own page opens under App sites. Web control lets that page start and stop decoders."
              >
                <Toggle label="Allow web control" checked={s.webControl} onChange={(v) => set("webControl", v)} />
                {s.webControl && (
                  <Field label="Web control password" hint="At least 6 characters.">
                    <Input type="password" value={s.webPassword} onChange={(e) => set("webPassword", e.target.value)} />
                  </Field>
                )}
              </Section>
            </div>
          )}

          {current === "review" && (
            <Section
              title={initialEnv ? "Save these settings" : "Ready to install"}
              description="You can change all of this later on the Radiosondes page."
            >
              <dl className="divide-y divide-border/60 rounded-xl border border-border/70 text-sm">
                {[
                  ["Radios", s.radios.map((r) => r.serial).join(", ") || "None"],
                  [
                    "Scanning",
                    s.onlyScan.trim() ? `Only ${s.onlyScan.trim()} MHz` : `${s.minFreq}-${s.maxFreq} MHz`,
                  ],
                  ["Station", s.callsign.trim() || "No name"],
                  ["Location", locationSummary(loc)],
                  ["SondeHub", s.sondehub ? `On, position ${shareLabel.toLowerCase()}` : "Off"],
                  ["APRS", s.aprs ? `On, ${s.aprsServer}` : "Off"],
                  ["ChaseMapper / OziMux", s.summaryHost.trim() ? `${s.summaryHost.trim()}:${s.summaryPort}` : "Off"],
                  ["E-mail alerts", s.email ? s.emailTo : "Off"],
                  ["Rotator", s.rotator ? `${s.rotatorHost}:${s.rotatorPort}` : "Off"],
                  ["Web control", s.webControl ? "On" : "Off"],
                ].map(([k, v]) => (
                  <div key={k} className="flex flex-wrap justify-between gap-3 px-5 py-3.5">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="text-right font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/20 px-5 py-5 sm:px-8">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {problem && <span className="max-w-md text-sm text-muted-foreground">{problem}</span>}
            {step > 0 && (
              <Button variant="outline" onClick={() => setStep((n) => n - 1)}>
                <ChevronLeft className="mr-1 h-4 w-4" /> Back
              </Button>
            )}
            {last ? (
              <Button onClick={() => onConfirm(env, app.version ?? "")} disabled={!!problem || installing}>
                {installing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {confirmLabel ?? "Install radiosonde_auto_rx"}
              </Button>
            ) : (
              <Button onClick={() => setStep((n) => n + 1)} disabled={!!problem}>
                Next <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
