import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Loader2,
  Radio,
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Settings,
  SlidersHorizontal,
  Network,
} from "lucide-react";
import { useAppSources, useOptionalSources, useSdrDevices } from "@/hooks/useAirwavesApi";
import { SourcePicker } from "@/components/planewatch/PlaneWatchParts";
import {
  describeChoice,
  initialChoice,
  optionalChoice,
  optionalSourceEnv,
  optionalSourceProblem,
  sourceEnv,
  sourceProblem,
  type SourceChoice,
} from "@/components/planewatch/planeWatchModel";
import XngInstallWizard from "@/components/xng/XngInstallWizard";
import ReceiverInstallWizard from "@/components/planewatch/ReceiverInstallWizard";
import AutoRxInstallWizard from "@/components/autorx/AutoRxInstallWizard";
import type { AppSources, CatalogApp, ConfigField, SdrDevice } from "@/lib/api";

const SDR_ID_ENV_PREFIX = "AIRWAVES_SDR_ID__";
const sdrIdEnvKey = (fieldKey: string) => `${SDR_ID_ENV_PREFIX}${fieldKey}`;

const serialFromSdrValue = (value: string): string => {
  const serialPart = value
    .split(",")
    .map((part) => part.trim())
    .find((part) => part.toLowerCase().startsWith("serial="));
  return serialPart?.split("=").slice(1).join("=").trim() ?? "";
};

const hasRequiredValue = (field: ConfigField, value: string): boolean => {
  if (field.kind !== "sdr") return Boolean(value.trim());
  return field.format === "serial"
    ? Boolean(value.trim())
    : Boolean(serialFromSdrValue(value));
};

const serialCountsFor = (devices: SdrDevice[]) =>
  devices.reduce<Record<string, number>>((counts, device) => {
    const serial = device.serial?.toLowerCase();
    if (serial) counts[serial] = (counts[serial] ?? 0) + 1;
    return counts;
  }, {});

const assignedAppsFor = (device: SdrDevice) =>
  (device.assigned_to ?? "")
    .split(",")
    .map((app) => app.trim())
    .filter(Boolean);

const usbPathLabel = (deviceId: string) => {
  const match = deviceId.match(/-bus(\d+)-dev(\d+)$/);
  return match ? `USB ${match[1]}/${match[2]}` : "";
};

/**
 * Pre-install configuration wizard. For apps that declare `config_fields`
 * (e.g. acarsdec: SDR, frequencies, feed ID), this collects values and composes
 * the environment overrides passed to install. Only app settings can start feeds.
 */
interface WizardProps {
  app: CatalogApp | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  installing: boolean;
  onConfirm: (
    env: Record<string, string>,
    imageTag: string,
    /** Radios to take from apps that aren't using them (xng only). */
    reclaim?: string[],
  ) => void;
}

export default function AppInstallWizard(props: WizardProps) {
  // xng gets its own guided flow (radios, station, ATC audio).
  if (props.app?.id === "xng") {
    return (
      <XngInstallWizard
        app={props.app}
        open={props.open}
        onOpenChange={props.onOpenChange}
        installing={props.installing}
        onConfirm={(env, imageTag, reclaim) => props.onConfirm(env, imageTag, reclaim)}
      />
    );
  }
  // Plane.Watch: ADS-B source (xng first), API key and MLAT.
  if (props.app?.id === "plane-watch" && (props.app.requires?.length ?? 0) > 0) {
    return (
      <ReceiverInstallWizard
        app={props.app}
        open={props.open}
        onOpenChange={props.onOpenChange}
        installing={props.installing}
        onConfirm={(env, imageTag) => props.onConfirm(env, imageTag)}
      />
    );
  }
  // radiosonde_auto_rx: RTL-SDRs, scan range, opt-in uploads, extras.
  if (props.app?.id === "radiosonde-auto-rx") {
    return (
      <AutoRxInstallWizard
        app={props.app}
        open={props.open}
        onOpenChange={props.onOpenChange}
        installing={props.installing}
        onConfirm={(env, imageTag) => props.onConfirm(env, imageTag)}
      />
    );
  }
  return <GenericInstallWizard {...props} />;
}

function GenericInstallWizard({
  app,
  open,
  onOpenChange,
  installing,
  onConfirm,
}: WizardProps) {
  // Apps that take data from another app (an ADS-B feeder's Beast source)
  // pick it on a step of its own; its host and port fields are filled from it.
  const requires = app?.requires ?? [];
  const sources = useAppSources(app?.id, open && requires.length > 0);
  // Data the app can do without (UAT): off until a source is picked. If the
  // list can't be read, the plain host and port fields stay on Settings.
  const optional = useOptionalSources(app?.id, open && (app?.optional_inputs?.length ?? 0) > 0).data ?? [];
  const sourceKeys = new Set([...requires, ...optional].flatMap((r) => [r.host_key, r.port_key ?? ""]).filter(Boolean));
  const fields: ConfigField[] = (app?.config_fields ?? []).filter((f) => !sourceKeys.has(f.key));
  const sdrFields = fields.filter((f) => f.kind === "sdr");
  const configFields = fields.filter((f) => f.kind !== "sdr");
  const { data: sdrDevices } = useSdrDevices();
  const [choices, setChoices] = useState<Record<string, SourceChoice | null>>({});
  const choiceFor = (hostKey: string) => {
    const req = sources.data?.find((r) => r.host_key === hostKey);
    return hostKey in choices ? choices[hostKey] : initialChoice(req);
  };
  // The catalog says which sources the app needs; the device's answer has to
  // cover each one, or the install would go out without it.
  const unlisted = sources.data ? requires.filter((r) => !sources.data?.some((s) => s.host_key === r.host_key)) : [];
  // Form state keyed by field key; initialized from field defaults.
  const initial = useMemo(() => {
    const m: Record<string, string> = {};
    for (const f of fields) m[f.key] = f.default ?? "";
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app?.id]);
  const [values, setValues] = useState<Record<string, string>>(initial);
  // Image tag/version to install (defaults to the catalog version, e.g. latest).
  const [imageTag, setImageTag] = useState<string>(app?.version ?? "latest");
  const [stepIndex, setStepIndex] = useState(0);

  // Reset only when a different app is opened. A catalog refetch (every
  // install or config save triggers one) returns new array identities for
  // the same app and must not wipe what the user has typed.
  useEffect(() => {
    setValues(initial);
    setImageTag(app?.version ?? "latest");
    setStepIndex(0);
    setChoices({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app?.id]);

  // An optional source typed on Settings before the list arrived is kept.
  const optionalFor = (req: AppSources) =>
    req.host_key in choices ? choices[req.host_key] : optionalChoice(req, values);

  // A failed refresh blocks too: older source data may no longer be true.
  const sourceProblems = requires.length
    ? sources.data && !sources.isError
      ? [
          ...sources.data.map((r) => sourceProblem(r, choiceFor(r.host_key))).filter((p): p is string => !!p),
          ...optional.map((r) => optionalSourceProblem(r, optionalFor(r))).filter((p): p is string => !!p),
          ...(unlisted.length ? ["This device didn't list a source for " + unlisted.map((r) => r.host_key).join(", ") + ". Update Airwaves OS or try again."] : []),
        ]
      : [sources.isError ? "Could not read this app's sources. Install it from Feeds or try again." : "Checking sources on this device…"]
    : [];

  // Settle on the suggested source once it is known, so a later refresh of
  // the sources can't change what the Source step showed.
  useEffect(() => {
    const reqs = sources.data;
    if (!reqs) return;
    setChoices((prev) => {
      const missing = reqs.filter((r) => !(r.host_key in prev));
      if (!missing.length) return prev;
      return { ...prev, ...Object.fromEntries(missing.map((r) => [r.host_key, initialChoice(r)])) };
    });
  }, [sources.data, app?.id]);

  const set = (k: string, v: string) => setValues((p) => ({ ...p, [k]: v }));

  const missingRequired = fields
    .filter((f) => f.required && !hasRequiredValue(f, values[f.key] ?? ""))
    .map((f) => f.label);

  const steps = useMemo(() => {
    const base = [{ id: "basics", label: "Basics", icon: Settings }];
    if (requires.length > 0)
      base.push({ id: "source", label: "Source", icon: Network });
    if (app?.requires_sdr || sdrFields.length > 0)
      base.push({ id: "sdr", label: "SDR", icon: Radio });
    if (configFields.length > 0)
      base.push({ id: "settings", label: "Settings", icon: SlidersHorizontal });
    base.push({ id: "confirm", label: "Confirm", icon: Check });
    return base;
  }, [
    app?.requires_sdr,
    requires.length,
    sdrFields.length,
    configFields.length,
  ]);

  const activeStep =
    steps[Math.min(stepIndex, steps.length - 1)]?.id ?? "basics";
  const isLastStep = stepIndex >= steps.length - 1;
  const requiredMissing =
    activeStep === "source"
      ? sourceProblems.length > 0
      : activeStep === "sdr"
      ? sdrFields.some(
          (f) => f.required && !hasRequiredValue(f, values[f.key] ?? ""),
        )
      : activeStep === "settings"
        ? configFields.some(
            (f) => f.required && !hasRequiredValue(f, values[f.key] ?? ""),
          )
        : false;

  const submit = () => {
    // Only send non-empty values as overrides; the backend merges over defaults.
    const env: Record<string, string> = {};
    for (const f of fields) {
      const v = (values[f.key] ?? "").trim();
      if (v) env[f.key] = v;
      const sdrId = (values[sdrIdEnvKey(f.key)] ?? "").trim();
      if (v && sdrId) env[sdrIdEnvKey(f.key)] = sdrId;
    }
    for (const req of sources.data ?? []) {
      const choice = choiceFor(req.host_key);
      if (choice) Object.assign(env, sourceEnv(req, choice));
    }
    for (const req of optional) Object.assign(env, optionalSourceEnv(req, optionalFor(req)));
    onConfirm(env, (imageTag ?? "").trim());
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Install {app?.name}</DialogTitle>
          <DialogDescription>
            Confirm the app, link radios when needed, and review settings.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-2">
          {steps.map((step, index) => {
            const Icon = step.icon;
            const active = index === stepIndex;
            const done = index < stepIndex;
            return (
              <div
                key={step.id}
                className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold ${
                  active
                    ? "border-primary bg-primary/10 text-primary"
                    : done
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                      : "border-border text-muted-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {step.label}
              </div>
            );
          })}
        </div>

        <div className="max-h-[62vh] overflow-y-auto pr-1">
          {activeStep === "basics" && (
            <div className="space-y-5">
              <div className="rounded-lg border border-border/60 bg-card/70 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{app?.name}</h3>
                    <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                      {app?.description}
                    </p>
                  </div>
                  <Badge variant="secondary" className="capitalize">
                    {app?.category}
                  </Badge>
                </div>
                {app?.outputs && app.outputs.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {app.outputs.map((output) => (
                      <Badge
                        key={`${output.kind}-${output.label}`}
                        variant="outline"
                        className="capitalize"
                      >
                        {output.kind}: {output.label}
                      </Badge>
                    ))}
                  </div>
                )}
                {app?.bundled_features && app.bundled_features.length > 0 && (
                  <div className="mt-4 rounded-md border border-primary/25 bg-primary/5 p-3">
                    <div className="text-sm font-semibold text-primary">
                      Comes with
                    </div>
                    <div className="mt-2 space-y-1">
                      {app.bundled_features.map((feature) => (
                        <p key={feature.id} className="text-sm">
                          <span className="font-medium">{feature.label}</span>
                          {feature.description && (
                            <span className="text-muted-foreground">
                              {" "}
                              - {feature.description}
                            </span>
                          )}
                        </p>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {app?.install_notes && app.install_notes.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-sm font-semibold">Before installing</h4>
                  <ul className="space-y-2 text-sm text-muted-foreground">
                    {app.install_notes.map((note) => (
                      <li key={note} className="flex gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                        <span>{note}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Version</label>
                <Input
                  value={imageTag}
                  onChange={(e) => setImageTag(e.target.value)}
                  placeholder="latest"
                />
                <p className="text-xs text-muted-foreground">
                  Image tag to install. Use <code>latest</code> unless you need
                  a pinned version.
                </p>
              </div>
            </div>
          )}

          {activeStep === "sdr" && (
            <div className="space-y-4">
              <div>
                <h3 className="font-semibold">Link an SDR</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Pick the radio this app should use. Leaving a non-required
                  field blank lets the container auto-select a device.
                </p>
              </div>
              {sdrFields.length === 0 && app?.requires_sdr && (
                <div className="rounded-md border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
                  This app requires USB SDR access, but the catalog does not
                  declare a specific device variable.
                </div>
              )}
              {sdrFields.map((f) => (
                <FieldEditor
                  key={f.key}
                  field={f}
                  value={values[f.key] ?? ""}
                  sdrDevices={sdrDevices}
                  currentAppId={app?.id}
                  selectedSdrId={values[sdrIdEnvKey(f.key)] ?? ""}
                  onSdrDeviceChange={(deviceId) =>
                    set(sdrIdEnvKey(f.key), deviceId)
                  }
                  onChange={(v) => set(f.key, v)}
                />
              ))}
              {sdrDevices && sdrDevices.length > 0 && (
                <div className="rounded-md border border-border/60 bg-muted/20 p-3 text-xs text-muted-foreground">
                  {sdrDevices.length} SDR device
                  {sdrDevices.length === 1 ? "" : "s"} detected.
                </div>
              )}
            </div>
          )}

          {activeStep === "source" && (
            <div className="space-y-6">
              {(sources.data ?? []).map((req) => (
                <div key={req.host_key} className="space-y-3">
                  <div>
                    <h3 className="font-semibold">{req.label}</h3>
                    {req.description && (
                      <p className="mt-1 text-sm text-muted-foreground">{req.description}</p>
                    )}
                  </div>
                  <SourcePicker
                    req={req}
                    choice={choiceFor(req.host_key)}
                    onChange={(c) => setChoices((p) => ({ ...p, [req.host_key]: c }))}
                  />
                </div>
              ))}
              {optional.map((req) => (
                <div key={req.host_key} className="space-y-3">
                  <div>
                    <h3 className="font-semibold">{req.label} (optional)</h3>
                    {req.description && (
                      <p className="mt-1 text-sm text-muted-foreground">{req.description.replace(/^Optional\. /, "")}</p>
                    )}
                  </div>
                  <SourcePicker
                    req={req}
                    choice={optionalFor(req)}
                    onChange={(c) => setChoices((p) => ({ ...p, [req.host_key]: c }))}
                    onNone={() => setChoices((p) => ({ ...p, [req.host_key]: null }))}
                  />
                </div>
              ))}
              {sourceProblems.length > 0 && (
                <p className="flex items-center gap-1.5 text-sm text-amber-600">
                  <AlertTriangle className="h-4 w-4" /> {sourceProblems[0]}
                </p>
              )}
            </div>
          )}

          {activeStep === "settings" && (
            <div className="space-y-4">
              <div>
                <h3 className="font-semibold">Key settings</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Configure the settings most likely to matter at install time.
                  Advanced details remain visible on the app detail page.
                </p>
              </div>
              {configFields.map((f) => (
                <FieldEditor
                  key={f.key}
                  field={f}
                  value={values[f.key] ?? ""}
                  onChange={(v) => set(f.key, v)}
                />
              ))}
            </div>
          )}

          {activeStep === "confirm" && (
            <div className="space-y-4">
              <h3 className="font-semibold">Confirm install</h3>
              <div className="rounded-lg border border-border/60 bg-card/70 p-4">
                <dl className="grid gap-3 text-sm">
                  <SummaryRow label="App" value={app?.name ?? ""} />
                  <SummaryRow
                    label="Image tag"
                    value={imageTag || "catalog default"}
                  />
                  <SummaryRow
                    label="Container"
                    value={app ? `airwaves-${app.id}` : ""}
                  />
                  {(sources.data ?? []).map((req) => (
                    <SummaryRow
                      key={req.host_key}
                      label={req.label}
                      value={describeChoice(req, choiceFor(req.host_key))}
                    />
                  ))}
                  {optional.map((req) => (
                    <SummaryRow
                      key={req.host_key}
                      label={req.label}
                      value={optionalFor(req) ? describeChoice(req, optionalFor(req)) : "None"}
                    />
                  ))}
                  {fields
                    .filter((f) => values[f.key])
                    .map((f) => (
                      <SummaryRow
                        key={f.key}
                        label={f.label}
                        value={values[f.key]}
                      />
                    ))}
                </dl>
              </div>
            </div>
          )}

          {missingRequired.length > 0 && (
            <div className="mt-4 text-xs text-amber-600 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              Required: {missingRequired.join(", ")}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={installing}
          >
            Cancel
          </Button>
          <div className="flex flex-1 justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              disabled={installing || stepIndex === 0}
            >
              <ChevronLeft className="mr-2 h-4 w-4" /> Back
            </Button>
            {!isLastStep ? (
              <Button
                onClick={() =>
                  setStepIndex((i) => Math.min(steps.length - 1, i + 1))
                }
                disabled={requiredMissing}
              >
                Next <ChevronRight className="ml-2 h-4 w-4" />
              </Button>
            ) : (
              <Button
                onClick={submit}
                disabled={
                  installing || missingRequired.length > 0 || sourceProblems.length > 0
                }
              >
                {installing ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />{" "}
                    Installing...
                  </>
                ) : (
                  "Install"
                )}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FieldEditor({
  field,
  value,
  sdrDevices,
  currentAppId,
  selectedSdrId,
  onSdrDeviceChange,
  onChange,
}: {
  field: ConfigField;
  value: string;
  sdrDevices?: SdrDevice[];
  currentAppId?: string;
  selectedSdrId?: string;
  onSdrDeviceChange?: (deviceId: string) => void;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium flex items-center gap-1.5">
        {field.kind === "sdr" && <Radio className="w-3.5 h-3.5 text-primary" />}
        {field.label}
        {field.required && <span className="text-red-500">*</span>}
      </label>

      {field.kind === "sdr" ? (
        <SdrSelect
          value={value}
          devices={sdrDevices}
          format={field.format ?? "soapy"}
          currentAppId={currentAppId}
          selectedDeviceId={selectedSdrId}
          onDeviceChange={onSdrDeviceChange}
          onChange={onChange}
        />
      ) : field.kind === "select" ? (
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger>
            <SelectValue placeholder="Select…" />
          </SelectTrigger>
          <SelectContent>
            {field.options.map((o: string) => (
              <SelectItem key={o} value={o}>
                {o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input
          type={field.kind === "number" ? "number" : "text"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.default}
        />
      )}

      {field.help && (
        <p className="text-xs text-muted-foreground">{field.help}</p>
      )}
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <div className="flex justify-between gap-4">
        <dt className="text-muted-foreground">{label}</dt>
        <dd className="font-mono text-right break-all">{value || "-"}</dd>
      </div>
      <Separator />
    </>
  );
}

/**
 * SDR picker that composes a SoapySDR device string. When a device with a
 * serial is chosen we pin to it (driver=rtlsdr,serial=…) so the assignment is
 * stable across reboots and unambiguous when multiple SDRs are present.
 */
function SdrSelect({
  value,
  devices,
  format,
  currentAppId,
  selectedDeviceId,
  onDeviceChange,
  onChange,
}: {
  value: string;
  devices: SdrDevice[] | undefined;
  /** "soapy" → "driver=rtlsdr,serial=…"; "serial" → bare serial. */
  format: string;
  currentAppId?: string;
  selectedDeviceId?: string;
  onDeviceChange?: (deviceId: string) => void;
  onChange: (v: string) => void;
}) {
  const list = devices ?? [];
  if (list.length === 0) {
    return (
      <div className="text-xs text-muted-foreground rounded-md border border-dashed border-border/60 px-3 py-2">
        No SDR devices detected. Plug one in and reopen this dialog, or install
        and assign later.
      </div>
    );
  }

  const driverFor = (t: string) =>
    t?.toLowerCase().includes("airspy") ? "airspy" : "rtlsdr";

  // Encode the picked device into the env value the app expects: a SoapySDR
  // device string, or (for readsb/dump978-style apps) the bare serial.
  const encode = (d: SdrDevice): string => {
    if (format === "serial") return d.serial ?? "";
    const driver = driverFor(d.device_type as unknown as string);
    return d.serial
      ? `driver=${driver},serial=${d.serial}`
      : `driver=${driver}`;
  };

  const serialCounts = serialCountsFor(list);
  const selectedById = list.find((device) => device.id === selectedDeviceId);
  const valueSerial =
    format === "serial" ? value.trim() : serialFromSdrValue(value);
  const selectedByValue =
    selectedById ??
    list.find(
      (device) =>
        device.serial &&
        valueSerial &&
        device.serial.toLowerCase() === valueSerial.toLowerCase() &&
        serialCounts[device.serial.toLowerCase()] === 1,
    );
  const selectValue = selectedByValue?.id ?? (value ? "__manual" : "__auto");

  return (
    <Select
      value={selectValue}
      onValueChange={(next) => {
        if (next === "__auto") {
          onDeviceChange?.("");
          onChange("");
          return;
        }
        if (next === "__manual") return;
        const device = list.find((d) => d.id === next);
        if (!device) return;
        onDeviceChange?.(device.id);
        onChange(encode(device));
      }}
    >
      <SelectTrigger>
        <SelectValue placeholder="Select an SDR…" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__auto">Auto-select</SelectItem>
        {value && !selectedByValue && (
          <SelectItem value="__manual" disabled>
            Current: {value}
          </SelectItem>
        )}
        {list.map((d) => {
          const assignedApps = assignedAppsFor(d);
          const assignedElsewhere =
            assignedApps.length > 0 &&
            (!currentAppId || !assignedApps.includes(currentAppId));
          const duplicateSerial =
            !!d.serial && serialCounts[d.serial.toLowerCase()] > 1;
          const path = usbPathLabel(d.id);
          return (
            <SelectItem
              key={d.id}
              value={d.id}
              disabled={assignedElsewhere || d.status === "conflict"}
            >
              {d.name}
              {d.serial ? ` · ${d.serial}` : ""}
              {path ? ` · ${path}` : ""}
              {assignedElsewhere ? ` (in use by ${assignedApps.join(", ")})` : ""}
              {duplicateSerial ? " (exact USB path pinned)" : ""}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
