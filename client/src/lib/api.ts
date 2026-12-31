/**
 * Airwaves OS API Client
 *
 * Provides typed access to the airwaves-manager REST API.
 * Surfaces manager errors to callers. Demo fixtures are opt-in elsewhere.
 */

import type { FeedRoute, RouteAction, RouteDetail, RoutePreview } from "./feedRoutes";
import { demoOnly } from "./demoMode";

const API_BASE = "/api/v1";
const API_HEALTH_GRACE_MS = 90_000;
const API_HEALTH_MISSES_BEFORE_OFFLINE = 3;
let lastApiOkAt = 0;
let consecutiveApiMisses = 0;

/** An error answer from the manager, with its HTTP status. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

/** True when the manager answered 404: the route is not in its version. */
export function isNotFound(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404;
}

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  // The public demo has no device behind it; fail fast without a request.
  if (demoOnly) throw new Error("Not available in the demo");
  const headers = new Headers(options?.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ error: response.statusText }));
    throw new ApiError(error.error || `API error: ${response.status}`, response.status);
  }

  return response.json();
}

// ---------- System ----------

export interface SystemInfo {
  hostname: string;
  os: string;
  os_codename: string;
  architecture: string;
  kernel: string;
  uptime: number;
  model: string;
  cpu_model: string;
  cpu_cores: number;
  airwaves_version: string;
  airwaves_codename: string;
  airwaves_build_date: string;
  airwaves_board: string;
}

export interface SystemStats {
  cpu_usage: number;
  memory_total: number;
  memory_used: number;
  memory_percent: number;
  disk_total: number;
  disk_used: number;
  disk_percent: number;
  temperature: number | null;
  load_average: [number, number, number];
}

export interface ExecResponse {
  exit_code: number;
  stdout: string;
  stderr: string;
}

export interface SystemOverview {
  info: SystemInfo;
  stats: SystemStats;
  containers: {
    total: number;
    running: number;
    stopped: number;
    airwaves_apps: number;
  };
  hardware: { sdr_devices: number; usb_devices: number };
}

export const systemApi = {
  getInfo: () => apiFetch<SystemInfo>("/system/info"),
  getStats: () => apiFetch<SystemStats>("/system/stats"),
  getOverview: () => apiFetch<SystemOverview>("/system/overview"),
  exec: (command: string) =>
    apiFetch<ExecResponse>("/system/exec", {
      method: "POST",
      body: JSON.stringify({ command }),
    }),
  // Privileged host control
  setHostname: (hostname: string) =>
    apiFetch<{ status: string; hostname: string }>("/system/hostname", {
      method: "POST",
      body: JSON.stringify({ hostname }),
    }),
  reboot: () =>
    apiFetch<{ status: string }>("/system/reboot", { method: "POST" }),
  shutdown: () =>
    apiFetch<{ status: string }>("/system/shutdown", { method: "POST" }),
  setTimezone: (timezone: string) =>
    apiFetch<{ status: string; timezone: string }>("/system/timezone", {
      method: "POST",
      body: JSON.stringify({ timezone }),
    }),
  restartService: (service: string) =>
    apiFetch<{ status: string; service: string }>("/system/service/restart", {
      method: "POST",
      body: JSON.stringify({ service }),
    }),
  getSsh: () => apiFetch<SshStatus>("/system/ssh"),
  setSsh: (enabled: boolean) =>
    apiFetch<SshStatus>("/system/ssh", {
      method: "PUT",
      body: JSON.stringify({ enabled }),
    }),
};

/** The host's OpenSSH server (ssh.service), as systemd reports it. */
export interface SshStatus {
  /** False when the device has no SSH server installed. */
  available: boolean;
  /** Starts at boot. */
  enabled: boolean;
  /** Running now. */
  active: boolean;
}

// ---------- System Updates ----------

export type Severity = "nice-to-have" | "recommended" | "required";

export interface InstalledVersions {
  os_version: string;
  os_codename: string;
  manager: string;
  control_app: string;
  compose: number;
  catalog: number;
  channel: string;
}

export interface ComponentUpdate {
  name: string; // manager | gateway | compose | catalog
  installed: string;
  available: string;
  update_available: boolean;
  severity: Severity;
  kind: string; // image | file | os
}

export interface MajorUpgrade {
  from: string;
  to: string;
  severity: Severity;
  guide_url?: string;
}

export interface UpdateStatus {
  installed: InstalledVersions;
  available_os_version: string | null;
  components: ComponentUpdate[];
  highest_severity: Severity | null;
  update_available: boolean;
  os_packages_upgradable: number | null;
  major_upgrade: MajorUpgrade | null;
  last_checked: string | null;
  error?: string;
  /** Notes for each version between the oldest installed component and the
   *  newest offered, newest first. Absent from managers before 1.0.57. */
  release_notes?: ReleaseNote[];
  /** Apps a pending catalog update adds, removes or changes the version of. */
  catalog_changes?: CatalogChange[];
}

export type ReleaseArea = "manager" | "control" | "catalog" | "system";

export interface ReleaseNote {
  version: string;
  /** YYYY-MM-DD, empty while unreleased. */
  released: string;
  title?: string;
  summary: string;
  changes: { area: ReleaseArea | string; text: string }[];
}

export interface CatalogChange {
  id: string;
  name: string;
  change: "added" | "removed" | "updated";
  from?: string;
  to?: string;
  installed: boolean;
  /** Updates: what every version after `from` up to `to` brings, newest first. */
  notes?: AppVersionNote[];
}

/** What changed in one version of a catalog app (catalog `changelog`). */
export interface AppVersionNote {
  version: string;
  /** YYYY-MM-DD. */
  released?: string;
  changes: string[];
}

export interface UpdateProgress {
  state: string; // idle | running | success | failed | rolled_back
  phase: string;
  percent: number;
  log: string[];
  reboot_required: boolean;
  error?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
}

export const updateApi = {
  getStatus: () => apiFetch<UpdateStatus>("/system/update/status"),
  check: () =>
    apiFetch<UpdateStatus>("/system/update/check", { method: "POST" }),
  apply: (components: string[]) =>
    apiFetch<{ status: string }>("/system/update/apply", {
      method: "POST",
      body: JSON.stringify({ components }),
    }),
  getProgress: () => apiFetch<UpdateProgress>("/system/update/progress"),
  setChannel: (channel: string) =>
    apiFetch<UpdateStatus>("/system/update/channel", {
      method: "POST",
      body: JSON.stringify({ channel }),
    }),
  // Force-refresh (repair) the system at its current release — no version bump.
  refresh: () =>
    apiFetch<{ status: string }>("/system/update/refresh", { method: "POST" }),
};

// ---------- Install to disk (live USB -> internal disk) ----------

export interface InstallDisk {
  device: string; // e.g. /dev/nvme0n1
  size: string; // e.g. 256G
  model: string;
}

export interface InstallProgress {
  state: string; // idle | running | success | failed
  phase: string;
  percent: number;
  target?: string | null;
  log: string[];
  reboot_required: boolean;
  error?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
}

export const installApi = {
  getDisks: () => apiFetch<InstallDisk[]>("/system/disks"),
  start: (device: string) =>
    apiFetch<{ status: string; device: string }>("/system/install", {
      method: "POST",
      body: JSON.stringify({ device }),
    }),
  getProgress: () => apiFetch<InstallProgress>("/system/install/progress"),
};

export const UPDATE_CHANNELS = ["stable", "beta", "dev"] as const;

// ---------- Containers ----------

export interface ContainerInfo {
  id: string;
  name: string;
  image: string;
  status: string;
  state: string;
  created: number;
  ports: Array<{
    container_port: number;
    host_port: number | null;
    protocol: string;
  }>;
}

export interface ContainerStats {
  id: string;
  name: string;
  cpu_percent: number;
  memory_used: number;
  memory_limit: number;
  network_rx_bytes: number;
  network_tx_bytes: number;
  block_read_bytes: number;
  block_write_bytes: number;
  pids: number;
}

export const containersApi = {
  list: () => apiFetch<ContainerInfo[]>("/containers"),
  stats: () => apiFetch<ContainerStats[]>("/containers/stats"),
  start: (id: string) =>
    apiFetch<{ status: string }>(
      `/containers/${encodeURIComponent(id)}/start`,
      { method: "POST" },
    ),
  stop: (id: string) =>
    apiFetch<{ status: string }>(`/containers/${encodeURIComponent(id)}/stop`, {
      method: "POST",
    }),
  restart: (id: string) =>
    apiFetch<{ status: string }>(
      `/containers/${encodeURIComponent(id)}/restart`,
      { method: "POST" },
    ),
  logs: (id: string, tail = 100) =>
    apiFetch<{ id: string; logs: string }>(
      `/containers/${encodeURIComponent(id)}/logs?tail=${tail}`,
    ),
};

// ---------- Hardware ----------

export interface UsbDevice {
  vendor_id: number;
  product_id: number;
  vendor_name: string | null;
  product_name: string | null;
  serial: string | null;
  bus: number;
  address: number;
}

export interface SdrDevice {
  id: string;
  name: string;
  device_type: string;
  vendor_id: number;
  product_id: number;
  serial: string | null;
  status: string;
  assigned_to: string | null;
  configured_name?: string | null;
  configured_serial?: string | null;
  /** Physical USB port (`1-1.4`); stays put across replugs. */
  usb_port?: string | null;
  /** Model id from the manager's SDR catalog (`airspy-mini`, `rtlsdr-v4`, ...). */
  model?: string | null;
}

/** POST /hardware/sdr/serials: write serials to RTL-SDR EEPROMs. */
export interface WriteSerialsRequest {
  serials: { device_id: string; serial: string }[];
  /** Only check, and list the apps that would stop. */
  dry_run?: boolean;
}

export interface SerialWriteResult {
  device_id: string;
  usb_port?: string;
  old_serial: string | null;
  serial: string;
  /** replug: written, shows after the radio is plugged in again. */
  status: "unchanged" | "planned" | "written" | "replug" | "failed";
  message?: string;
  new_device_id?: string;
}

export interface WriteSerialsResponse {
  dry_run: boolean;
  results: SerialWriteResult[];
  apps_stopped: { id: string; name: string }[];
  apps_restarted: string[];
  warnings: string[];
}

/** Who uses a radio, as the xng setup sees it (manager xng_radios.rs). */
export interface XngRadioUsage {
  state: "free" | "xng" | "reclaimable" | "in_use" | "conflict" | "ambiguous" | "unsupported";
  app_id?: string;
  app_name?: string;
  /** For reclaimable radios. */
  reason?: "stopped" | "missing" | "idle" | "missing_airspyhf_driver";
}

/** A radio's model from the manager's SDR catalog. */
export interface XngRadioCapture {
  model: string;
  model_name: string;
  max_rate_msps: number;
  /** Widest spread of channels one capture holds (MHz). */
  usable_mhz: number;
  /** USB traffic at the max rate (MB/s). */
  usb_mbps: number;
}

/** One band of a signal check (manager signal_check.rs). */
export interface SignalBand {
  band: string;
  center_mhz: number;
  noise_floor_dbfs: number;
  peak_dbfs: number;
  signal_margin_db: number;
  /** Signals 50 kHz or wider standing 10 dB over the floor. */
  wide_signals: number;
  bursts_per_s: number;
  heard: boolean;
}

/** Does a radio hear anything? A quick antenna check. */
export interface SignalCheck {
  radio_id: string;
  status: "heard" | "quiet" | "unavailable";
  reason?: string;
  bands: SignalBand[];
  checked_at: string;
}

/** GET /hardware/sdr/models: one known SDR model. */
export interface SdrModel {
  id: string;
  name: string;
  driver: string;
  usb: [string, string][];
  rates_msps?: number[];
  rate_range_msps?: [number, number][];
  max_rate_msps: number;
  usable_mhz: number;
  tuning_mhz: [number, number][];
  bytes_per_sample: number;
  notes?: string;
  /** What can be set on the radio; the radio's settings panel offers these. */
  controls?: RadioControls;
}

/** One gain stage, by the name SoapySDR gives it (`LNA`, `IFGR`). */
export interface GainStage {
  name: string;
  label: string;
  min: number;
  max: number;
  step: number;
  /** The number takes gain away (SDRplay IF gain reduction, LNA state). */
  reduction?: boolean;
  help?: string;
}

export interface RadioControls {
  bias_tee: boolean;
  /** Has automatic gain, used when no stage is set. */
  agc: boolean;
  gains?: GainStage[];
  bandwidths_mhz?: number[];
  antennas?: string[];
  notches?: { key: string; label: string }[];
  defaults_note?: string;
}

/** A radio's settings; anything left out is the default. */
export interface RadioSettings {
  bias_tee?: boolean;
  gains?: Record<string, number>;
  bandwidth_mhz?: number;
  antenna?: string;
  notches?: Record<string, boolean>;
  /**
   * Frequency converter in front of the radio, MHz: positive for an
   * upconverter (SpyVerter 120, Ham It Up 125), negative for a downconverter.
   */
  offset_mhz?: number;
  /** Frequency correction for the radio's clock error, parts per million. */
  ppm?: number;
}

/** A common converter, offered as a preset. */
export interface ConverterPreset {
  name: string;
  offset_mhz: number;
}

export interface SdrplayLicense {
  accepted: boolean;
  url: string;
  /** First xng release that runs SDRplay radios. */
  min_xng: string;
  restarting?: string[];
}

/** GET /hardware/sdr/settings */
export interface SdrSettingsResponse {
  /** By serial (lowercase), else radio id. */
  radios: Record<string, RadioSettings>;
  sdrplay_license: SdrplayLicense;
  /** Managers from 1.0.69 on. */
  converter_presets?: ConverterPreset[];
  /** First xng that tunes through a converter, by radio kind. */
  offset_min_xng?: { airspy: string; other: string };
  /** Largest frequency correction, either sign. Managers from 1.0.81 on. */
  ppm_max?: number;
  /** First xng that applies a frequency correction on these radios. */
  ppm_min_xng?: { airspy: string; hackrf: string };
}

/** One feed on xng's Airframes connection (xng `/api/airframes`). */
export interface XngGatewayFeed {
  key: string;
  /** open, opening, refused, not_taken, disconnected */
  state: string;
  mode?: string;
  station_ident?: string;
  station_uuid?: string | null;
  decoded?: number;
  sent?: number;
  dropped?: number;
  /** The radio's health: ok, overflow, error or stopped. */
  sdr?: { state?: string; overflows?: number; reason?: string | null; dropped_samples_recent?: number };
  noise_db?: number | null;
  refused?: { code: string | number; message: string };
}

/** GET /apps/xng/airframes */
export interface XngGatewayResponse {
  /** ok, off (no gateway connection), unsupported (xng before 0.38) or unreachable */
  state: "ok" | "off" | "unsupported" | "unreachable";
  gateway?: {
    connected: boolean;
    endpoint?: string;
    transport?: string | null;
    connected_at?: string | number | null;
    account?: { id: string | number; username: string } | null;
    reconnects?: number;
    rtt_ms?: number | null;
    feeds: XngGatewayFeed[];
  };
}

/** GET /apps/xng/radios: one radio and what xng can do with it. */
export interface XngRadio {
  id: string;
  name: string;
  device_type: string;
  vendor_id: number;
  product_id: number;
  serial: string | null;
  /** The key xng settings use (serial, else the id). */
  key: string;
  usb?: string;
  /** Physical USB port (`1-1.4`), for ordering. */
  usb_port?: string;
  /** Modes this radio can tune. */
  modes: string[];
  /** The radio's model and capture width (manager SDR catalog). */
  capture?: XngRadioCapture;
  suggested_mode?: string;
  current?: { mode: string; gain?: number; channels: string[]; extra?: { mode: string; channels: string[] }[] };
  usage: XngRadioUsage;
}

export interface XngRadiosResponse {
  radios: XngRadio[];
  installed: boolean;
  counting_minutes: number;
  /** The host's resources (newer managers). */
  host?: { cpus: number; memory_mb: number; usbfs_memory_mb?: number };
  /** The xng image can run several modes on one radio (newer managers). */
  shared_radios?: boolean;
  /** Any app can take radios with `reclaim`, not just xng (newer managers). */
  any_app_reclaims?: boolean;
}

/** GET /hardware/usb/buses: one USB root hub and the radios below it. */
export interface UsbBus {
  bus: number;
  /** Root hub speed, Mbit/s (480 = USB 2.0). */
  speed_mbps: number;
  version: string;
  /** Host controller's sysfs name; two buses with the same one are halves of one xHCI. */
  controller: string;
  controller_name: string;
  ports: number;
  /** What the bus moves in practice (MB/s). */
  budget_mbps: number;
  /** Radio ids, as /hardware/sdr lists them. */
  radios: string[];
}

/** One radio's health as xng 0.32+ reports it. */
export interface SdrRadioHealth {
  sdr: string;
  serial?: string | null;
  driver: string;
  sample_rate: number;
  achieved_rate?: number | null;
  dropped_samples: number;
  dropped_samples_recent: number;
  overflows: number;
  overflows_recent: number;
  timeouts: number;
  errors: number;
  errors_recent: number;
  recent_seconds: number;
  last_error?: string | null;
  last_error_at?: string | null;
  cpu_percent?: number | null;
  signal?: {
    noise_floor_dbfs: number;
    peak_dbfs: number;
    signal_margin_db: number;
    wide_signals: number;
    bursts_per_s: number;
    clipped_percent: number;
    seconds: number;
    updated_at?: string | null;
  } | null;
}

export interface DiagIssue {
  level: "bad" | "warn" | "info";
  text: string;
}

export interface DiagBus extends UsbBus {
  load_mbps: number;
  load_percent: number;
  status: "ok" | "busy" | "over" | "empty";
  overflows_recent: number;
  issues: DiagIssue[];
  suggestions: string[];
}

export interface DiagRadio {
  id: string;
  name: string;
  key: string;
  device_type: string;
  model: string;
  model_name: string;
  serial?: string;
  usb_port?: string;
  bus?: number;
  /** free | xng | in_use | reclaimable | conflict | ambiguous | unsupported */
  used_by: string;
  app_name?: string;
  modes: { mode: string; channels: string[]; cpu_percent?: number; behind_samples: number }[];
  sample_rate_msps: number;
  /** The rate comes from xng (else it is the planned rate). */
  rate_live: boolean;
  max_rate_msps: number;
  usb_mbps: number;
  usable_mhz: number;
  span_mhz?: number;
  capture_used_percent?: number;
  cpu_percent?: number;
  health?: SdrRadioHealth;
  capacity: "over" | "ok" | "under" | "unused" | "unknown";
  status: "good" | "warn" | "bad" | "idle" | "unknown";
  issues: DiagIssue[];
  suggestions: string[];
}

/** GET /hardware/sdr/diagnostics */
export interface SdrDiagnostics {
  generated_at: string;
  summary: { radios: number; over: number; under: number; unused: number; with_issues: number; buses_over: number };
  xng: {
    installed: boolean;
    running: boolean;
    health: "radios" | "unsupported" | "unreachable";
    container_status?: string;
    cpu_percent?: number;
    restarts_last_hour: number;
    last_restart?: string;
  };
  host: { cpus: number; cpu_percent: number; load_average: [number, number, number]; usbfs_memory_mb?: number };
  buses: DiagBus[];
  radios: DiagRadio[];
  issues: DiagIssue[];
  suggestions: string[];
}

/** GET /hardware/sensors: one temperature, fan, voltage, power, current or humidity input. */
export type SensorStatus = "ok" | "warn" | "crit";
export type SensorKind = "temperature" | "fan" | "voltage" | "power" | "current" | "humidity";
export type SensorCategory = "cpu" | "gpu" | "storage" | "board" | "power" | "network" | "other";

export interface SensorReading {
  kind: SensorKind;
  label: string;
  /** null when the chip only raises alarms (Raspberry Pi under-voltage). */
  value: number | null;
  unit: string;
  min?: number;
  max?: number;
  crit?: number;
  /** Temperatures: where the status turns warn / crit. */
  warn_at?: number;
  crit_at?: number;
  /** warn_at / crit_at are Airwaves OS defaults, not the chip's own. */
  default_limits?: boolean;
  alarms?: string[];
  status: SensorStatus;
  note?: string;
}

export interface SensorChip {
  id: string;
  /** Driver name (coretemp, nvme, cpu_thermal). */
  name: string;
  title: string;
  category: SensorCategory;
  adapter?: string;
  readings: SensorReading[];
  status: SensorStatus;
}

export interface SensorThrottling {
  under_voltage_now: boolean;
  frequency_capped_now: boolean;
  throttled_now: boolean;
  soft_temperature_limit_now: boolean;
  under_voltage_since_boot: boolean;
  frequency_capped_since_boot: boolean;
  throttled_since_boot: boolean;
  soft_temperature_limit_since_boot: boolean;
}

export interface SensorsReport {
  /** lm-sensors (host), lm-sensors-container, sysfs or none */
  source: "lm-sensors" | "lm-sensors-container" | "sysfs" | "none";
  host_lm_sensors: boolean;
  arch: string;
  chips: SensorChip[];
  throttling?: SensorThrottling;
  summary: {
    cpu_temperature?: number;
    hottest?: { chip: string; label: string; value: number };
    temperatures: number;
    fans: number;
    voltages: number;
    warnings: number;
    critical: number;
    status: SensorStatus;
  };
  read_at: string;
}

/** POST /hardware/sensors/detect */
export interface SensorsDetectResult {
  status: "ok";
  /** sensors-detect (images 1.0.73+), modprobe (older x86) or device-tree (ARM: nothing to probe) */
  method: "sensors-detect" | "modprobe" | "device-tree";
  loaded: string[];
  sensors: SensorsReport;
}

/** One radio's sonde band scanner (xng `GET /api/sonde/scan`). */
export interface SondeScanner {
  watch_lo_hz: number;
  watch_hi_hz: number;
  band_lo_hz: number;
  band_hi_hz: number;
  noise_floor_db: number;
  threshold_db: number;
  uptime_s: number;
  spectra: number;
  peaks: { freq_hz: number; snr_db: number; width_hz: number }[];
  channels: {
    freq_hz: number;
    open_s: number;
    frames: number;
    /** Seconds since the last frame; null before the first. */
    last_frame_s: number | null;
    level_dbfs: number;
    kind: string | null;
    serial: string | null;
  }[];
  lockout: [number, number][];
  temp_lockouts: { freq_hz: number; remaining_s: number }[];
  opened: number;
  closed: number;
}

/** GET /hardware/sdr/sonde-scan */
export interface SondeScanResponse {
  /** ok, unsupported (xng without band scanning) or unreachable */
  state: "ok" | "unsupported" | "unreachable";
  scanners: SondeScanner[];
}

export const hardwareApi = {
  /** Temperatures, fans and voltages. Older managers answer 404. */
  sensors: () => apiFetch<SensorsReport>("/hardware/sensors"),
  /** Load more sensor drivers on the host (x86: sensors-detect). */
  detectSensors: () => apiFetch<SensorsDetectResult>("/hardware/sensors/detect", { method: "POST" }),
  /** Older managers answer 404. */
  usbBuses: () => apiFetch<{ buses: UsbBus[] }>("/hardware/usb/buses"),
  /** Older managers answer 404. */
  sdrDiagnostics: () => apiFetch<SdrDiagnostics>("/hardware/sdr/diagnostics"),
  /** Older managers answer 404. */
  sondeScan: () => apiFetch<SondeScanResponse>("/hardware/sdr/sonde-scan"),
  listDevices: () => apiFetch<UsbDevice[]>("/hardware/devices"),
  listSdr: () => apiFetch<SdrDevice[]>("/hardware/sdr"),
  updateSdr: (
    id: string,
    config: { name?: string | null; serial?: string | null },
  ) =>
    apiFetch<SdrDevice>(`/hardware/sdr/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(config),
    }),
  /** Sample a free radio for a few seconds: does it hear anything? */
  signalCheck: (id: string) =>
    apiFetch<SignalCheck>(`/hardware/sdr/${encodeURIComponent(id)}/signal-check`, { method: "POST" }),
  signalChecks: () => apiFetch<{ checks: SignalCheck[] }>("/hardware/sdr/signal-checks"),
  /** Pick the model of a radio USB can't tell apart (Airspy Mini or R2); null = automatic. */
  setSdrModel: (id: string, model: string | null) =>
    apiFetch<SdrDevice>(`/hardware/sdr/${encodeURIComponent(id)}/model`, {
      method: "PUT",
      body: JSON.stringify({ model }),
    }),
  sdrModels: () =>
    apiFetch<{ version: number; models: SdrModel[]; fallbacks: Record<string, string> }>("/hardware/sdr/models"),
  sdrSettings: () => apiFetch<SdrSettingsResponse>("/hardware/sdr/settings"),
  /** Save a radio's settings (the whole set); xng restarts with them. */
  setSdrSettings: (id: string, settings: RadioSettings) =>
    apiFetch<{ key: string; model: string; settings: RadioSettings; restarting: string[] }>(
      `/hardware/sdr/${encodeURIComponent(id)}/settings`,
      { method: "PUT", body: JSON.stringify(settings) },
    ),
  /** Accept (or withdraw) SDRplay's API license. */
  setSdrplayLicense: (accepted: boolean) =>
    apiFetch<SdrplayLicense>("/hardware/sdrplay-license", {
      method: "PUT",
      body: JSON.stringify({ accepted }),
    }),
  writeSerials: (req: WriteSerialsRequest) =>
    apiFetch<WriteSerialsResponse>("/hardware/sdr/serials", {
      method: "POST",
      body: JSON.stringify(req),
    }),
};

// ---------- Network ----------

export interface NetworkInterface {
  name: string;
  mac_address: string;
  ip_addresses: string[];
  is_up: boolean;
  interface_type: string;
}

export const networkApi = {
  listInterfaces: () => apiFetch<NetworkInterface[]>("/network/interfaces"),
};

// ---------- WiFi ----------

export interface WifiNetwork {
  ssid: string;
  signal: number;
  security: string;
  frequency: string;
  connected: boolean;
}

export interface WifiStatus {
  enabled: boolean;
  connected: boolean;
  ssid: string | null;
  ip: string | null;
  interface: string;
}

export const wifiApi = {
  getStatus: () => apiFetch<WifiStatus>("/wifi/status"),
  scan: () => apiFetch<WifiNetwork[]>("/wifi/scan"),
  connect: (ssid: string, password?: string) =>
    apiFetch<{ status: string }>("/wifi/connect", {
      method: "POST",
      body: JSON.stringify({ ssid, password }),
    }),
};

// ---------- App Proxy ----------

export interface AppProxy {
  app_id: string;
  name: string;
  path: string;
  target: string;
  running: boolean;
}

export const proxyApi = {
  list: () => apiFetch<AppProxy[]>("/proxy/list"),
  generate: () =>
    apiFetch<{ status: string; app_count: number }>("/proxy/generate", {
      method: "POST",
    }),
};

// ---------- Config ----------

export interface AirwavesConfig {
  version: number;
  device: {
    id: string;
    name: string;
    hostname: string;
  };
  station: {
    latitude: number;
    longitude: number;
    altitude_m: number;
    operator: string;
    source?: LocationSource | "";
    accuracy_m?: number | null;
    sharing?: LocationSharing;
  };
  network: {
    mode: string;
  };
  services: Record<string, { enabled: boolean }>;
  aggregators: Record<string, unknown>;
  apps: Record<string, unknown>;
  hardware?: Record<string, unknown>;
  preferences?: { theme?: "light" | "dark" | "system"; [k: string]: unknown };
}

export interface SystemBackup {
  version: string;
  timestamp: string;
  config: AirwavesConfig;
  catalog: unknown;
}

export const configApi = {
  get: () => apiFetch<AirwavesConfig>("/config"),
  update: (config: AirwavesConfig) =>
    apiFetch<{ status: string }>("/config", {
      method: "PUT",
      body: JSON.stringify(config),
    }),
  backup: () => apiFetch<SystemBackup>("/config/backup"),
  restore: (backup: SystemBackup) =>
    apiFetch<{ status: string }>("/config/restore", {
      method: "POST",
      body: JSON.stringify(backup),
    }),
};

// ---------- Location ----------

export type ShareLevel = "precise" | "approximate" | "hidden";
export type LocationSource = "browser" | "ip" | "search" | "map" | "manual" | "netinstall";

export interface LocationSharing {
  /** Station registration and ATC feed on Airframes. */
  airframes: ShareLevel;
  /** Feeder apps for other networks; never hidden. */
  feeders: ShareLevel;
  /** Grid size of approximate positions, km. */
  approx_km: number;
}

export interface SharedPosition {
  level: ShareLevel;
  latitude: number | null;
  longitude: number | null;
}

export interface StationLocation {
  set: boolean;
  latitude: number | null;
  longitude: number | null;
  altitude_m: number;
  source: LocationSource | "";
  accuracy_m: number | null;
  sharing: LocationSharing;
  shared: { airframes: SharedPosition; feeders: SharedPosition };
  mlat: {
    /** Installed apps with MLAT on that use this location. */
    apps: { id: string; name: string }[];
    /** Why the location is not good enough for MLAT; empty when it is. */
    problems: string[];
    max_accuracy_m: number;
  };
  /** Apps being re-created with the new position (after a save). */
  restarting?: string[];
}

export interface LocationUpdate {
  latitude?: number;
  longitude?: number;
  altitude_m?: number;
  source?: LocationSource;
  accuracy_m?: number | null;
  sharing?: LocationSharing;
}

export interface DetectedLocation {
  latitude: number;
  longitude: number;
  accuracy_m: number;
  city: string | null;
  region: string | null;
  country: string | null;
  provider: string;
}

export const locationApi = {
  get: () => apiFetch<StationLocation>("/location", { cache: "no-store" }),
  update: (body: LocationUpdate) =>
    apiFetch<StationLocation>("/location", { method: "PUT", body: JSON.stringify(body) }),
  detect: () => apiFetch<DetectedLocation>("/location/detect"),
};

// ---------- Feeds ----------

export interface FeedConfig {
  id: string;
  name: string;
  feed_type: string;
  protocol: string;
  host: string;
  port: number;
  enabled: boolean;
  api_key?: string;
  app_id?: string;
}

export const feedsApi = {
  list: () => apiFetch<FeedConfig[]>("/feeds"),
  upsert: (feed: FeedConfig) =>
    apiFetch<{ status: string }>("/feeds", {
      method: "POST",
      body: JSON.stringify(feed),
    }),
  delete: (id: string) =>
    apiFetch<{ status: string }>(`/feeds/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
};

// ---------- App Catalog ----------

export interface ConfigField {
  key: string;
  label: string;
  help?: string;
  /** "text" | "number" | "select" | "sdr" */
  kind: string;
  /**
   * For kind "sdr": "soapy" (driver=..,serial=..) or "serial" (bare serial).
   * "uuid": the value must be a UUID (checked by the manager).
   */
  format?: string;
  default: string;
  options: string[];
  required: boolean;
}

export interface CatalogApp {
  id: string;
  name: string;
  description: string;
  long_description?: string;
  version: string;
  category: string;
  image: string;
  icon: string | null;
  ports: Array<{
    container_port: number;
    host_port: number | null;
    protocol: string;
  }>;
  requires_sdr: boolean;
  sdr_types: string[];
  /** Signals it decodes with a radio of its own (xng mode ids); guided setup offers it for them. */
  decodes?: string[];
  /** Default environment variables (merged with wizard overrides at install). */
  env?: Record<string, string>;
  /** Fields the pre-install wizard should prompt for. */
  config_fields?: ConfigField[];
  /** Human install guidance shown before confirmation. */
  install_notes?: string[];
  /** Data/UI capabilities produced by this app. */
  outputs?: Array<{
    kind: "messages" | "tracking" | "audio" | "web" | "metrics" | "raw";
    label: string;
    description?: string;
    protocol?: string;
    port?: number;
  }>;
  /** Optional feed templates offered during install. */
  suggested_feeds?: Array<{
    id: string;
    name: string;
    feed_type: string;
    protocol: string;
    host: string;
    port: number;
    enabled?: boolean;
    description?: string;
  }>;
  /** First-class internal pages that are useful only when the app is installed. */
  value_page?: {
    label: string;
    path: string;
    description?: string;
  };
  /** Built-in control-app features unlocked/provided by this app. */
  bundled_features?: Array<{
    id: string;
    /**
     * control_page: a native Airwaves OS screen in this control app (adds a
     * nav item while installed). web_app: the app's own web UI, served by its
     * container on `port`. See docs/APP-SDK.md in airwaves-os.
     */
    kind: "control_page" | "web_app" | "nav_item" | "feed_template";
    label: string;
    path?: string;
    description?: string;
    entrypoint?: string;
    port?: number;
  }>;
  /** Links surfaced on the app detail page. */
  links?: Array<{
    label: string;
    url: string;
  }>;
  /** Screenshots shown as a filmstrip and gallery on the app detail page. */
  screenshots?: AppScreenshot[];
  /** Data this app needs from another app (an ADS-B source for a feeder). */
  requires?: AppRequirement[];
  /** Data this app can also use when a source is picked, such as UAT (978 MHz). */
  optional_inputs?: AppRequirement[];
  /** Data this app serves to other apps on the device. */
  provides?: Array<{ kind: string; port: number }>;
  /** In-memory mounts (Docker --tmpfs form). */
  tmpfs?: string[];
}

/** Something an app needs another app to serve. See docs/APP-SDK.md. */
export interface AppRequirement {
  /** "beast": Mode S / ADS-B in Beast format; "uat", "uat_json": 978 MHz in dump978's formats. */
  kind: string;
  label: string;
  description?: string;
  /** Env key that gets the source host (airwaves-<id> or a typed host). */
  host_key: string;
  /** Env key that gets the source port. */
  port_key?: string;
  /** Apps that can serve it, best first. */
  providers: string[];
  /** A source elsewhere on the network may be typed in. */
  allow_custom: boolean;
}

/** One app that could serve a requirement, as the manager sees it now. */
export interface SourceCandidate {
  app_id: string;
  name: string;
  host: string;
  port: number;
  installed: boolean;
  running: boolean;
  /** Can be picked now. */
  ready: boolean;
  /** Older managers mark xng; not shown, since no decoder is favored. */
  recommended?: boolean;
  /** What keeps it from being picked, or what happens when it is. */
  note?: string;
  /** "install" (not installed) or "configure" (needs a setting first). */
  action?: "install" | "configure";
  action_path?: string;
}

export interface AppSources extends AppRequirement {
  candidates: SourceCandidate[];
  /** What the installed app uses now. */
  current?: { host: string; port?: string; app_id?: string };
}

/** GET /apps/airplanes-live/status */
export interface AirplanesLiveStatus {
  receiver_revision?: string;
  installed: boolean;
  state?: string;
  source?: { reachable: boolean };
  network?: { adsb_connected: boolean; mlat_connected: boolean };
  network_error?: string;
  checked_at?: string;
  mlat_enabled: boolean;
}

/** GET /apps/plane-watch/status */
export interface PlaneWatchStatus {
  receiver_revision?: string;
  installed: boolean;
  state?: string;
  api_key_set: boolean;
  source?: { host: string; port: number; app_id?: string; reachable: boolean };
  /** What Plane.Watch reports for this feeder's key. */
  network?: {
    adsb: { connected: boolean; last_seen?: string };
    mlat: { connected: boolean; last_seen?: string };
  };
  network_error?: string;
  checked_at?: string;
  mlat_enabled: boolean;
  mlat_problems: string[];
}

/** A label and value shown on an ADS-B network card. */
export interface NetworkFact {
  label: string;
  value: string;
}

/** Where a datalink network takes one mode. */
export interface DatalinkEndpoint {
  host: string;
  port: number;
  protocol: string;
}

export type DatalinkMode = "acars" | "vdl2" | "hfdl";

/** One mode of a datalink network, as the station file xng runs has it. */
export interface DatalinkModeStatus {
  mode: DatalinkMode;
  /** A radio runs this mode in xng. */
  decoding: boolean;
  /** xng's station file sends this mode to the network. */
  sending: boolean;
  /** What xng decoded on this mode in the last hour, on this device. */
  messages_last_hour: number;
}

/** A network besides Airframes that takes ACARS, VDL2 and HFDL (GET /datalink-networks). */
export interface DatalinkNetwork {
  id: string;
  name: string;
  website: string;
  summary: string;
  feeds: Partial<Record<DatalinkMode, DatalinkEndpoint>>;
  check_url?: string | null;
  identified_by: string;
  data_use: string;
  /** Picked in xng's settings. */
  chosen: boolean;
  modes: DatalinkModeStatus[];
  /** The other decoders that can supply it. Absent on older managers. */
  decoders?: DatalinkSupply[];
}

/** What one decoder (not xng) sends one network. */
export interface DatalinkSupply {
  app_id: string;
  chosen: boolean;
  modes: { mode: DatalinkMode; sent_last_hour: number; error?: string }[];
}

/** A decoder other than xng that can supply datalink networks. */
export interface DatalinkDecoder {
  app_id: string;
  name: string;
  modes: DatalinkMode[];
  installed: boolean;
  running: boolean;
  /** Can be picked now. */
  ready: boolean;
  note?: string;
}

export interface DatalinkNetworksOverview {
  xng: {
    installed: boolean;
    /** The xng image can send to other networks (0.37+). */
    supported: boolean;
    feeds_airframes: boolean;
    station_id: string | null;
  };
  /** The ID the other decoders' messages are sent under. */
  station_id?: string | null;
  decoders?: DatalinkDecoder[];
  networks: DatalinkNetwork[];
}

/** The xng setting that lists the datalink networks, by id. */
export const DATALINK_NETWORKS_KEY = "XNG_DATALINK_NETWORKS";

export const datalinkNetworksApi = {
  overview: (signal?: AbortSignal) =>
    apiFetch<DatalinkNetworksOverview>("/datalink-networks", { cache: "no-store", signal }),
  /** Which decoders (not xng) supply a network. None turns them off. */
  setDecoders: (network: string, decoders: string[], stationId?: string) =>
    apiFetch<DatalinkNetworksOverview>(`/datalink-networks/${encodeURIComponent(network)}/decoders`, {
      method: "PUT",
      body: JSON.stringify({ decoders, station_id: stationId }),
    }),
};

/** One ADS-B network and its state on this device (GET /adsb-networks). */
export interface AdsbNetwork {
  id: string;
  name: string;
  website: string;
  summary: string;
  /** "relay": fed by the ADS-B Networks Feeder. "app": has its own app. */
  feed: "relay" | "app";
  app_id?: string;
  beast?: { host: string; port: number } | null;
  mlat?: { host: string; port: number } | null;
  operator: "community" | "nonprofit" | "commercial" | string;
  account: "none" | "optional" | "required" | string;
  /** "from_site": the network hands out the feeder ID and needs it.
   *  "site_optional": it can hand one out (for an account or perks); the manager makes one otherwise.
   *  "registered": the station is registered from the setup dialog, and the network answers with
   *  its key (the feeder ID) and its own Beast port (AussieADSB). */
  feeder_id?: "from_site" | "site_optional" | "registered" | string;
  feeder_id_format?: "uuid" | string;
  region: string;
  /** Link templates; `links` holds them filled in for this device. */
  check_url?: string;
  stats_url?: string;
  claim_url?: string;
  signup_url?: string;
  privacy_url?: string;
  data_use: string;
  claim_note?: string;
  network_status?: string;
  client_status?: string;
  enabled: boolean;
  app_installed: boolean;
  state?: string;
  status: "off" | "stopped" | "starting" | "connected" | "disconnected" | "sending" | "unknown";
  status_text: string;
  connected_for_s?: number;
  mlat_enabled: boolean;
  /** MLAT as mlat-client or the network reports it. */
  mlat_state?: AdsbMlatState;
  sent_bytes_per_s?: number;
  details: NetworkFact[];
  identity: NetworkFact[];
  links: { label: string; url: string }[];
  network_check?: { feed?: boolean; mlat?: boolean; checked_at: string; error?: string };
  uptime_24h?: number;
  history: { start: string; uptime: number | null; sent_bytes_per_s: number | null }[];
  problems: string[];
}

/** A network's MLAT state (the network's `mlat` is the server address). */
export interface AdsbMlatState {
  connected: boolean;
  peers?: number;
  sync_percent?: number;
  bad_sync_percent?: number;
  outlier_percent?: number;
  message?: string;
  updated_at?: string;
}

export interface AdsbNetworksOverview {
  sampled_at?: string;
  totals: {
    available: number;
    enabled: number;
    connected: number;
    mlat_in_sync: number;
    sent_bytes_per_s?: number;
  };
  relay: {
    installed: boolean;
    state?: string;
    source?: { host: string; port: number; app_id?: string; reachable: boolean };
    /** The UAT (978 MHz) source, when one is picked. */
    uat_source?: { host: string; port: number; app_id?: string; reachable: boolean } | null;
    sent_bytes_per_s?: number;
    messages_per_s?: number;
    aircraft?: number;
    aircraft_with_position?: number;
    feeder_name?: string;
    networks: string[];
    mlat_networks: string[];
    mlat_problems: string[];
  };
  networks: AdsbNetwork[];
}

/** Where an AIS network's copy goes (registry entry; templates not filled in). */
export interface AisOutput {
  /** "udp": NMEA to host:port. "http": upload. "hub": AIS-catcher's community hub. */
  type: "udp" | "http" | "hub" | string;
  host?: string;
  port?: number;
  url?: string;
  id?: string;
  userpwd?: string;
  protocol?: string;
  interval?: number;
  gzip: boolean;
}

/** A setting a network needs: the port it hands out, a station name, a key. */
export interface AisField {
  name: "port" | "host" | "key" | "station" | "callsign" | string;
  label: string;
  required: boolean;
  help: string;
}

/** One ship tracking network and its state on this device (GET /ais-networks). */
export interface AisNetwork {
  id: string;
  name: string;
  website: string;
  summary: string;
  output: AisOutput;
  fields: AisField[];
  operator: "community" | "nonprofit" | "commercial" | string;
  account: "none" | "optional" | "required" | string;
  region: string;
  /** Link templates; `links` holds them filled in for this device. */
  stats_url?: string;
  signup_url?: string;
  privacy_url?: string;
  data_use: string;
  setup_note?: string;
  enabled: boolean;
  /** The AIS Networks Feeder is installed. */
  app_installed: boolean;
  state?: string;
  status: "off" | "stopped" | "starting" | "connected" | "disconnected" | "sending" | "waiting" | "unknown";
  status_text: string;
  /** "xng": Airframes gets this device's AIS from xng directly. */
  fed_by?: string;
  sent_bytes_per_s?: number;
  messages_per_min?: number;
  /** Fields with a value. Secret values are never sent back. */
  saved: { name: string; value?: string; secret: boolean }[];
  details: NetworkFact[];
  identity: NetworkFact[];
  links: { label: string; url: string }[];
  uptime_24h?: number;
  history: { start: string; uptime: number | null; sent_bytes_per_s: number | null }[];
  problems: string[];
}

export interface AisNetworksOverview {
  sampled_at?: string;
  totals: {
    available: number;
    enabled: number;
    connected: number;
    sent_bytes_per_s?: number;
  };
  relay: {
    installed: boolean;
    state?: string;
    source?: { host: string; port: number; app_id?: string; reachable: boolean };
    messages_per_min?: number;
    vessels?: number;
    sent_bytes_per_s?: number;
    networks: string[];
    problems: string[];
  };
  networks: AisNetwork[];
}

/** One radiosonde_auto_rx telemetry frame (GET /apps/radiosonde-auto-rx/status). */
export interface AutoRxFrame {
  id: string;
  serial: string;
  sonde_type?: string;
  frame: number;
  time: string;
  lat: number;
  lon: number;
  /** Meters. */
  alt: number;
  vel_v?: number;
  vel_h?: number;
  temp?: number;
  humidity?: number;
  pressure?: number;
  batt?: number;
  sats?: number;
  freq?: string;
  snr?: number;
}

/** GET /apps/radiosonde-auto-rx/status */
export interface AutoRxStatus {
  installed: boolean;
  state?: string;
  /** The manager reads auto_rx's web interface. */
  reachable: boolean;
  version?: string;
  latest_version?: string;
  error?: string;
  radios: { sdr: string; task: "scanning" | "decoding" | "idle"; freq_mhz?: number; sonde_type?: string }[];
  /** Sondes in the Map's shape (details carry telemetry and the prediction). */
  sondes: Vehicle[];
  /** Newest first. */
  frames: AutoRxFrame[];
  settings: {
    radios: string[];
    scan_min_mhz?: number;
    scan_max_mhz?: number;
    only_scan: string;
    callsign: string;
    sondehub: boolean;
    aprs: boolean;
    aprs_server: string;
    summary_target?: string;
    email: boolean;
    rotator?: string;
    web_control: boolean;
    /** exact | approximate | hidden | not uploaded */
    position_shared: string;
  };
  also_heard_by_xng: number;
  xng_decodes_sondes: boolean;
  sondehub_checked?: string;
  sondehub_error?: string;
  station_set: boolean;
}

/**
 * One catalog screenshot. `src` is served by the control app
 * (`/app-screenshots/<app>/<file>`) or is an https URL.
 */
export interface AppScreenshot {
  src: string;
  caption: string;
  alt?: string;
  /** Id of the bundled feature (screen or web app) this shows. */
  feature?: string;
  width?: number;
  height?: number;
}

export interface AppUpdateResult {
  app_id: string;
  outcome: "updated" | "up_to_date" | "skipped" | "failed";
  from_image?: string;
  to_image?: string;
  error?: string;
}

export interface AutoUpdateStatus {
  pending?: CatalogChange[];
  enabled: boolean;
  check_interval_hours: number;
  running: boolean;
  last_run: {
    started_at: string;
    finished_at: string;
    results: AppUpdateResult[];
  } | null;
}

export const appsApi = {
  catalog: () => apiFetch<CatalogApp[]>("/apps/catalog"),
  getAutoUpdate: () => apiFetch<AutoUpdateStatus>("/apps/auto-update"),
  setAutoUpdate: (settings: { enabled?: boolean; check_interval_hours?: number }) =>
    apiFetch<AutoUpdateStatus>("/apps/auto-update", {
      method: "PUT",
      body: JSON.stringify(settings),
    }),
  runAutoUpdate: () =>
    apiFetch<AutoUpdateStatus>("/apps/auto-update/run", { method: "POST" }),
  /** Install an app, optionally with env overrides and a pinned image tag. */
  install: (
    appId: string,
    env?: Record<string, string>,
    imageTag?: string,
    reclaim?: string[],
    receiverRevision?: string,
  ) =>
    apiFetch<ContainerInfo>("/apps/install", {
      method: "POST",
      body: JSON.stringify({
        app_id: appId,
        ...(env && Object.keys(env).length ? { env } : {}),
        ...(imageTag && imageTag.trim() ? { image_tag: imageTag.trim() } : {}),
        ...(reclaim && reclaim.length ? { reclaim } : {}),
        ...(receiverRevision ? { receiver_revision: receiverRevision } : {}),
      }),
    }),
  /** Radios for the xng setup: modes, suggestions and who uses each. */
  xngRadios: () => apiFetch<XngRadiosResponse>("/apps/xng/radios"),
  /** xng's Airframes connection (xng 0.38+). Older managers answer 404. */
  xngAirframes: () => apiFetch<XngGatewayResponse>("/apps/xng/airframes"),
  /** Sources an app can take its required data from (an ADS-B source). */
  sources: (appId: string) =>
    apiFetch<AppSources[]>(`/apps/${encodeURIComponent(appId)}/sources`),
  /** Sources for data an app can do without (a UAT source). Older managers answer 404. */
  optionalSources: (appId: string) =>
    apiFetch<AppSources[]>(`/apps/${encodeURIComponent(appId)}/optional-sources`),
  /** Whether Plane.Watch receives this device's feed. */
  airplanesLiveStatus: () => apiFetch<AirplanesLiveStatus>("/apps/airplanes-live/status", { cache: "no-store" }),
  planeWatchStatus: () => apiFetch<PlaneWatchStatus>("/apps/plane-watch/status", { cache: "no-store" }),
  /** radiosonde_auto_rx: radios, sondes in the air and recent frames. */
  autoRxStatus: () => apiFetch<AutoRxStatus>("/apps/radiosonde-auto-rx/status"),
  /** Update an installed app's config and recreate its container. */
  updateConfig: (
    appId: string,
    env?: Record<string, string>,
    imageTag?: string,
    reclaim?: string[],
    receiverRevision?: string,
  ) =>
    apiFetch<ContainerInfo>(`/apps/${encodeURIComponent(appId)}/config`, {
      method: "PUT",
      body: JSON.stringify({
        ...(env && Object.keys(env).length ? { env } : {}),
        ...(imageTag && imageTag.trim() ? { image_tag: imageTag.trim() } : {}),
        ...(reclaim && reclaim.length ? { reclaim } : {}),
        ...(receiverRevision ? { receiver_revision: receiverRevision } : {}),
      }),
    }),
  uninstall: (appId: string) =>
    apiFetch<{ status: string }>(`/apps/${encodeURIComponent(appId)}`, {
      method: "DELETE",
    }),
};

/** Every ADS-B network, with what this device sends to each. */
export const adsbNetworksApi = {
  overview: () => apiFetch<AdsbNetworksOverview>("/adsb-networks", { cache: "no-store" }),
  /** Registration and lookup require explicit agreement to unencrypted transmission. */
  registerAussieAdsb: (details: AussieAdsbDetails & { mlat: boolean; consent: true }) =>
    apiFetch<RegisteredStation>("/adsb-networks/aussieadsb/register", {
      method: "POST",
      body: JSON.stringify(details),
    }),
  /** The feed port and name of a station registered with AussieADSB before. */
  lookupAussieAdsb: (key: string, consent: true) =>
    apiFetch<RegisteredStation>("/adsb-networks/aussieadsb/lookup", {
      method: "POST",
      body: JSON.stringify({ key, consent }),
    }),
};

export interface AussieAdsbDetails {
  suburb: string;
  postcode: string;
  name: string;
  email: string;
}

/** A station a network registered: its key, the Beast port it feeds and its name there. */
export interface RegisteredStation {
  key: string;
  port: number;
  name: string;
  connected?: boolean;
}

/** Every ship tracking network, with what this device sends to each. */
export const aisNetworksApi = {
  overview: () => apiFetch<AisNetworksOverview>("/ais-networks", { cache: "no-store" }),
};

// ---------- Airframes account (device sign-in) ----------

export interface AirframesAccount {
  signed_in: boolean;
  username: string | null;
  pending: boolean;
}

export interface AirframesSigninStart {
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string | null;
  expires_in: number;
  interval: number;
}

export type AirframesSigninStatus =
  | "pending"
  | "signed_in"
  | "denied"
  | "expired"
  | "none";

export interface DeviceEntitlements {
  plan: string;
  paid: boolean;
  backups: {
    enabled: boolean;
    quotaBytes: number;
    maxPerDevice: number;
    retentionDays: number;
    maxBackupBytes: number;
    logDays: number;
  };
  remote: { enabled: boolean; fleet: boolean };
  analytics: { historyDays: number; export?: boolean };
  alerts: { offline: boolean; all: boolean; webhooks: boolean };
}

export interface AirframesLinkedStation {
  id: number;
  uuid: string;
  ident: string;
  status: string | null;
  lastReportAt: string | null;
}

export interface AirframesDeviceFeed {
  app?: string;
  target?: string;
  ident?: string;
  state?: string;
}

/** GET /airframes/device: the device's link to an Airframes account. */
export interface AirframesDevice {
  linked: boolean;
  revoked?: boolean;
  error?: string;
  device_id?: string;
  device?: {
    id: string;
    name: string;
    state: string;
    osVersion: string | null;
    lastHeartbeatAt: string | null;
    station: AirframesLinkedStation | null;
    heartbeat: { feeds?: AirframesDeviceFeed[] } | null;
  };
  account?: { username: string | null };
  entitlements?: DeviceEntitlements;
  stations?: AirframesLinkedStation[];
}

/** Where plans are managed: Airframes billing (no purchases on the device). */
export const AIRFRAMES_BILLING_URL = "https://app.airframes.io/user/settings/billing";
/** The device's analytics history on airframes.io. */
export const airframesAnalyticsUrl = (deviceId: string) =>
  `https://app.airframes.io/user/devices/${encodeURIComponent(deviceId)}/analytics`;

// ---------- Device analytics (sent to Airframes on paid plans) ----------

export interface DeviceAnalyticsStatus {
  linked: boolean;
  /** The plan keeps device analytics. */
  available: boolean;
  history_days: number;
  /** The owner's switch; on by default. */
  upload: boolean;
  queued: number;
  last_sent_at: string | null;
  last_error: string | null;
  sent: number;
}

export const deviceAnalyticsApi = {
  status: () => apiFetch<DeviceAnalyticsStatus>("/analytics/status"),
  setUpload: (upload: boolean) =>
    apiFetch<DeviceAnalyticsStatus>("/analytics/settings", {
      method: "PUT",
      body: JSON.stringify({ upload }),
    }),
};

/** GET /remote: remote control from the owner's Airframes account. */
export interface RemoteAction {
  at: string;
  method: string;
  path: string;
  status: number;
  username: string | null;
  client: string;
}

export interface RemoteStatus {
  enabled: boolean;
  linked: boolean;
  connected: boolean;
  connected_at: string | null;
  /** Why the last connection attempt failed. */
  error: "plan" | "unauthorized" | "unreachable" | null;
  session: { active: boolean; last_at: string; username: string | null; client: string } | null;
  recent: RemoteAction[];
}

export const remoteApi = {
  get: () => apiFetch<RemoteStatus>("/remote"),
  set: (enabled: boolean) =>
    apiFetch<RemoteStatus>("/remote", {
      method: "PUT",
      body: JSON.stringify({ enabled }),
    }),
};

export interface GlobalDnsStatus {
  linked: boolean;
  available: boolean;
  domains: string[];
  label: string | null;
  selected: string[];
  address: string | null;
  status: "disabled" | "pending" | "active" | "error" | "expired";
  error: string | null;
}

export interface GlobalDnsSettings {
  label: string;
  domains: string[];
}

export const globalDnsApi = {
  get: () => apiFetch<GlobalDnsStatus>("/airframes/dns"),
  save: ({ label, domains }: GlobalDnsSettings) =>
    apiFetch<GlobalDnsStatus>("/airframes/dns", {
      method: "PUT",
      body: JSON.stringify({ label, domains }),
    }),
  disable: () => apiFetch<GlobalDnsStatus>("/airframes/dns", { method: "DELETE" }),
};

export const airframesApi = {
  account: () => apiFetch<AirframesAccount>("/airframes/account"),
  device: (refresh = false) =>
    apiFetch<AirframesDevice>(`/airframes/device${refresh ? "?refresh=1" : ""}`),
  startSignin: () =>
    apiFetch<AirframesSigninStart>("/airframes/signin/start", {
      method: "POST",
    }),
  pollSignin: () =>
    apiFetch<{ status: AirframesSigninStatus; username?: string | null }>(
      "/airframes/signin/poll",
      { method: "POST" },
    ),
  signOut: () =>
    apiFetch<{ signed_out: boolean }>("/airframes/account", {
      method: "DELETE",
    }),
  /** The Airframes ATC frequency directory, through the manager. */
  atcFrequencies: (params: Record<string, string>) =>
    apiFetch<{ data: AtcFrequency[]; total: number }>(
      `/airframes/atc/frequencies?${new URLSearchParams(params)}`,
    ),
  /** Tell Airframes about a channel the directory is missing. */
  reportFrequency: (report: FrequencyReport) =>
    apiFetch<FrequencyReportResult>("/airframes/atc/frequency-reports", {
      method: "POST",
      body: JSON.stringify(report),
    }),
};

export interface FrequencyReport {
  frequency_mhz: number;
  label?: string;
  service?: string;
  facility?: string;
  lat?: number;
  lon?: number;
}

export interface FrequencyReportResult {
  /** known: the directory already has it nearby; received: kept for review. */
  status: "known" | "received";
  frequencyMhz: number;
  known: { id: string; name: string | null; facilityId: string; distanceKm: number }[];
}

export interface AtcFrequency {
  id: string;
  facilityId: string;
  facility: { id: string; type: string; ident: string; name: string | null; country: string | null };
  frequencyMhz: number;
  channel: string | null;
  band: string;
  service: string;
  services: string[];
  name: string | null;
  callsign: string | null;
  receiveOnly: boolean;
  streamable: boolean;
  streamPolicyReason: string | null;
  liveFeedCount: number;
  distanceKm?: number;
  distanceNm?: number;
}

// ---------- Backups ----------

export type BackupEncryption = "account" | "passphrase";

export interface BackupManifest {
  format?: number;
  created_at?: string;
  kind?: string;
  hostname?: string;
  os_version?: string;
  agent_version?: string;
  board?: string;
  apps?: string[];
  log_days?: number;
  files?: number;
  uncompressed_bytes?: number;
}

export interface CloudBackup {
  id: string;
  deviceId: string;
  deviceName: string | null;
  thisDevice: boolean;
  sizeBytes: number;
  sha256: string;
  /** manual | scheduled | pre_update */
  kind: string;
  encryption: BackupEncryption;
  manifest: BackupManifest;
  createdAt: string;
}

export interface CloudBackups {
  available: boolean;
  configured: boolean;
  limits: DeviceEntitlements["backups"];
  usage: { bytes: number; count: number };
  /**
   * Set when the account holds more than its plan includes (usually after a
   * plan change): everything stays restorable until removeAfter, then what
   * the plan does not include is removed.
   */
  grace?: { overLimitSince: string; removeAfter: string } | null;
  backups: CloudBackup[];
  error?: string;
  /**
   * Set (manager 1.0.54+) when Airframes could not be asked just now and this
   * is the last list the device got: why, and when it tries again.
   */
  stale?: CloudProblem | null;
}

export type CloudProblemCode = "rate_limited" | "refused" | "unreachable";

export interface CloudProblem {
  message: string;
  code?: CloudProblemCode;
  /** Seconds until the device asks Airframes again (rate limited only). */
  retry_after?: number | null;
}

export interface CloudError {
  error: string;
  code?: CloudProblemCode;
  retry_after?: number | null;
}

export interface BackupJob {
  running: boolean;
  kind: string;
  stage: string;
  started_at: string | null;
  finished_at: string | null;
  ok: boolean | null;
  message: string | null;
  size_bytes: number | null;
}

export interface StagedRestore {
  token: string;
  manifest: BackupManifest;
  config_files: number;
  host_files: string[];
  log_files: number;
  apps: string[];
}

export interface BackupsState {
  linked: boolean;
  settings: { encryption: BackupEncryption; schedule: boolean };
  passphrase_set: boolean;
  job: BackupJob;
  cloud: CloudBackups | CloudError | null;
  previous_available?: boolean;
  staged: StagedRestore | null;
}

export interface RestoreResult {
  restored: boolean;
  config_files: number;
  host_files: number;
  apps: string[];
  errors: string[];
}

export const backupsApi = {
  /** `refresh` asks Airframes now instead of the list the device reuses for a minute. */
  get: (refresh = false) => apiFetch<BackupsState>(refresh ? "/backups?refresh=true" : "/backups"),
  setSettings: (s: { encryption?: BackupEncryption; passphrase?: string; schedule?: boolean }) =>
    apiFetch<{ settings: BackupsState["settings"] }>("/backups/settings", {
      method: "PUT",
      body: JSON.stringify(s),
    }),
  startCloud: () => apiFetch<{ status: string }>("/backups/cloud", { method: "POST" }),
  deleteCloud: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/backups/cloud/${id}`, { method: "DELETE" }),
  /** Builds a passphrase-encrypted file and returns it with its file name. */
  downloadLocal: async (passphrase: string, logDays = 7) => {
    const response = await fetch(`${API_BASE}/backups/local`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passphrase, log_days: logDays }),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: response.statusText }));
      throw new Error(error.error || `API error: ${response.status}`);
    }
    const disposition = response.headers.get("Content-Disposition") ?? "";
    const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? "airwaves-backup.awb";
    return { blob: await response.blob(), name };
  },
  restoreLocal: (file: File, passphrase: string) =>
    apiFetch<StagedRestore>("/backups/restore/local", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", "X-Backup-Passphrase": passphrase },
      body: file,
    }),
  restoreCloud: (id: string, passphrase?: string) =>
    apiFetch<StagedRestore>(`/backups/restore/cloud/${id}`, {
      method: "POST",
      body: JSON.stringify(passphrase ? { passphrase } : {}),
    }),
  previewPrevious: () =>
    apiFetch<StagedRestore>("/backups/restore/previous", { method: "POST" }),
  applyRestore: (token: string) =>
    apiFetch<RestoreResult>("/backups/restore/apply", {
      method: "POST",
      body: JSON.stringify({ token, confirm_station: true }),
    }),
  discardRestore: () => apiFetch<{ discarded: boolean }>("/backups/restore", { method: "DELETE" }),
};

// ---------- Tracking ----------

export interface Vehicle {
  id: string;
  callsign: string;
  /** "aircraft", "ship", "sonde", "beacon", "mesh" or "iridium". Altitudes are in feet. */
  vehicle_type: string;
  lat: number;
  lng: number;
  altitude: number;
  speed: number;
  heading: number;
  source: string;
  /** Ships: MMSI (its leading digits say what kind of station it is). */
  mmsi?: string;
  /** Ships: AIS ship and cargo type code, when known. */
  ship_type?: number;
  /** Ships: length in meters, when known. */
  length?: number;
  /** Aircraft: ADS-B emitter category (A1 to C7), when known. */
  category?: string;
  /** Aircraft: ICAO type designator, when known. */
  aircraft_type?: string;
  /**
   * The kind within vehicle_type: beacon mode ("sarsat", "dsc"), "ads-l",
   * mesh protocol ("meshtastic", "meshcore") or Iridium message type.
   */
  subtype?: string;
  /** Aircraft: registration, when known. */
  registration?: string;
  /** Aircraft: transponder code, when sent. */
  squawk?: string;
  /** Signal strength in dBFS, when the decoder reports it. */
  rssi?: number;
  /** Seconds since the last message, when the decoder reports it. */
  seen?: number;
  /** Recent positions as [lat, lng], oldest first. */
  trail?: [number, number][];
  /** Other fields worth showing (mesh hardware and hops, message counts, ...). */
  details?: Record<string, unknown>;
}

export interface TrackingResponse {
  vehicles: Vehicle[];
  station: { lat: number; lng: number };
  sources: Array<{
    name: string;
    source_type: string;
    vehicle_count: number;
    status?: string;
    available: boolean;
  }>;
}

export const trackingApi = {
  getVehicles: () => apiFetch<TrackingResponse>("/tracking/vehicles"),
};

// ---------- Message Forwarding ----------

export interface DecodedMessage {
  id: string;
  timestamp: string;
  source_node: string;
  decoder: string;
  message_type: string;
  frequency: string | null;
  signal_level: number | null;
  raw: string;
  metadata: unknown;
}

export interface ForwardingConfig {
  persist_queue?: boolean;
  enabled: boolean;
  target_ip: string;
  target_port: number;
  mode: "all" | "selective" | "disabled";
  decoders: string[];
}

export interface ForwardingStats {
  messages_forwarded: number;
  messages_received: number;
  messages_failed: number;
  last_forwarded: string | null;
  last_received: string | null;
  connected_peers: number;
}

/** Message counts from GET /messages/stats (manager 1.0.45+). */
export interface MessageCounts {
  total: number;
  by_decoder: Record<string, number>;
  by_type: Record<string, number>;
}

export interface MessageStats {
  /** When the manager started counting (RFC 3339). */
  since: string;
  bucket_minutes: number;
  /** Oldest first, zero-filled. */
  series: { t: string; total: number; by_decoder: Record<string, number> }[];
  /** Messages per minute over the last few complete minutes. */
  per_minute: MessageCounts;
  this_minute: MessageCounts;
  window: MessageCounts;
}

export const forwardingApi = {
  getMessages: () => apiFetch<DecodedMessage[]>("/messages"),
  getMessageStats: (minutes = 1440, bucket = 60, signal?: AbortSignal) =>
    apiFetch<MessageStats>(`/messages/stats?minutes=${minutes}&bucket=${bucket}`,
      signal ? { signal, cache: "no-store" } : undefined),
  getConfig: () => apiFetch<ForwardingConfig>("/forwarding/config"),
  setConfig: (config: ForwardingConfig) =>
    apiFetch<{ status: string }>("/forwarding/config", {
      method: "PUT",
      body: JSON.stringify(config),
    }),
  getStats: () => apiFetch<ForwardingStats>("/forwarding/stats"),
};

// ---------- Fleet ----------

export interface FleetNode {
  poll_ms?: number;
  link?: { direct: boolean; relay_region: string; rx_bytes?: number; tx_bytes?: number; online?: boolean };
  vpn_id?: string;
  id: string;
  name: string;
  hostname: string;
  ip: string;
  status: string;
  role: string;
  mode: string;
  forwarding_target?: string;
  last_seen: string;
  /** The node's /system/overview, when it answered. */
  overview?: SystemOverview;
  /** Decoded messages per minute over the last few minutes. */
  messages_per_minute?: number;
  /** Messages per 5 minutes over the last hour, oldest first. */
  message_series?: number[];
}

export interface FleetStatus {
  managed_role?: "primary" | "secondary" | null;
  vpn?: {
    backend?: string;
    online?: boolean;
    queued?: number;
    dropped_since_poll?: number;
    role: "primary" | "secondary" | "unconfigured";
    node_id: string;
    primary: string;
    ready: boolean;
    paused?: boolean;
  } | null;
  local_node: FleetNode;
  peers: FleetNode[];
}

export interface DiscoveredNode {
  hostname: string;
  ip: string;
  port: number;
  /** What to pair with: the IP, plus the port when it isn't 80 (manager 1.0.63+). */
  address?: string;
  already_paired: boolean;
}

export const fleetApi = {
  checkpoint: (enabled: boolean) => apiFetch<ForwardingConfig>("/fleet/vpn/checkpoint", {
    method: "PUT", body: JSON.stringify(enabled),
  }),
  managed: (approval: string, action: string, code: string, node: string) =>
    apiFetch<{ accepted: boolean; code?: string }>("/fleet/vpn/managed", {
      method: "POST", headers: { "X-Fleet-Approval": approval },
      body: JSON.stringify({ action, code, node }), cache: "no-store",
    }),
  getStatus: () => apiFetch<FleetStatus>("/fleet"),
  setPaused: (paused: boolean) => apiFetch<{ paused: boolean }>(
    `/fleet/vpn/${paused ? "pause" : "resume"}`, { method: "POST" }
  ),
  discover: () => apiFetch<DiscoveredNode[]>("/fleet/discover"),
  pair: (ip: string, name?: string) =>
    apiFetch<FleetNode>("/fleet/pair", {
      method: "POST",
      body: JSON.stringify({ ip, name }),
    }),
  unpair: (id: string) =>
    apiFetch<{ status: string; secondary_paused?: boolean | null }>(`/fleet/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
};

// ---------- WebSocket ----------

export type WsEvent =
  | {
      type: "ContainerStatusChanged";
      data: { id: string; name: string; status: string };
    }
  | { type: "SystemStats"; data: SystemStats }
  | { type: "SdrDeviceChanged"; data: { action: string; device_id: string } }
  | { type: "AppInstalled"; data: { app_id: string; container_id: string } }
  | { type: "AppUninstalled"; data: { app_id: string } }
  | {
      type: "UpdateAvailable";
      data: { severity: Severity; os_version: string | null };
    };

// The shared connection lives in lib/managerSocket.ts (useManagerEvents).

// ---------- Health check ----------

export async function isApiAvailable(): Promise<boolean> {
  if (demoOnly) return false;
  try {
    // Probe a real manager route behind the gateway's /api/ proxy. (The
    // manager's own /health is gateway-local; via the proxy it would map to
    // /api/health on the manager, which doesn't exist.) system/info is a
    // long-stable, lightweight endpoint that confirms the manager is up.
    const response = await fetch(`${API_BASE}/system/info`, {
      signal: AbortSignal.timeout(2000),
    });
    if (response.ok) {
      lastApiOkAt = Date.now();
      consecutiveApiMisses = 0;
      return true;
    }
  } catch {
    // handled below
  }

  consecutiveApiMisses += 1;
  const withinGrace = lastApiOkAt > 0 && Date.now() - lastApiOkAt < API_HEALTH_GRACE_MS;
  if (withinGrace && consecutiveApiMisses < API_HEALTH_MISSES_BEFORE_OFFLINE) {
    return true;
  }

  return false;
}

// ---------- Hardware profiling (opt-in) ----------

export interface ProfilingResult {
  at: string;
  ok: boolean;
  status?: number;
  error?: string;
}

export interface ProfilingStatus {
  enabled: boolean;
  interval_hours: number;
  attach_device: boolean;
  profile_id: string | null;
  enabled_at: string | null;
  last_sent_at: string | null;
  intervals: number[];
  /** Where reports go. */
  endpoint: string;
  /** The device is linked to an account (a report can be attached to it). */
  linked: boolean;
  collecting_since: string | null;
  samples: number;
  sample_seconds: number;
  next_report_at: string | null;
  last_result: ProfilingResult | null;
}

export interface ProfilingSettingsUpdate {
  enabled?: boolean;
  interval_hours?: number;
  attach_device?: boolean;
}

export const profilingApi = {
  status: () => apiFetch<ProfilingStatus>("/profiling"),
  update: (settings: ProfilingSettingsUpdate) =>
    apiFetch<ProfilingStatus>("/profiling", { method: "PUT", body: JSON.stringify(settings) }),
  /** The exact JSON the next report would send. */
  preview: () => apiFetch<Record<string, unknown>>("/profiling/preview"),
  sendNow: () =>
    apiFetch<{ result: ProfilingResult; status: ProfilingStatus }>("/profiling/send", { method: "POST" }),
  /** Delete the reports already sent and start over with a new profile id. */
  forget: () =>
    apiFetch<{ deleted: number; status: ProfilingStatus }>("/profiling/forget", { method: "POST" }),
};

// ---------- Military (local) ----------

export type MilitaryReason = "watchlist" | "decoder" | "address_block" | "callsign";

export interface MilitaryOrbit {
  /** "holding" is a small, quick pattern (under 15 NM long, laps under 12 min). */
  kind: "orbit" | "holding";
  shape: "circle" | "racetrack";
  direction: "right" | "left";
  laps: number;
  /** Unix seconds. */
  started: number;
  ended: number;
  duration_minutes: number;
  center_lat: number;
  center_lng: number;
  length_nm: number;
  width_nm: number;
  /** Compass bearing of the long axis, 0-179. */
  axis_bearing: number;
  /** Feet. */
  altitude_min?: number | null;
  altitude_max?: number | null;
  altitude_median?: number | null;
  /** Knots. */
  ground_speed?: number | null;
  /** [lat, lng], at most 200 points. */
  path: [number, number][];
}

export interface MilitaryAircraft {
  id: string;
  callsign: string;
  registration?: string | null;
  aircraft_type?: string | null;
  country?: string | null;
  role: string;
  reason?: MilitaryReason | null;
  watch_label?: string | null;
  lat: number;
  lng: number;
  altitude: number;
  speed: number;
  heading: number;
  squawk?: string | null;
  distance_nm?: number | null;
  first_seen: number;
  last_seen: number;
  /** [lat, lng, feet], oldest first. */
  track: [number, number, number][];
  orbit?: MilitaryOrbit | null;
}

export interface MilitaryVessel {
  mmsi: string;
  name: string;
  country?: string | null;
  lat: number;
  lng: number;
  speed: number;
  heading: number;
  length?: number | null;
  distance_nm?: number | null;
  first_seen: number;
  last_seen: number;
  track: [number, number, number][];
}

export interface MilitaryOrbitSighting extends MilitaryOrbit {
  id: string;
  callsign: string;
  aircraft_type?: string | null;
  role: string;
  active: boolean;
}

export interface MilitarySighting {
  kind: "aircraft" | "vessel";
  id: string;
  callsign: string;
  callsigns: string[];
  registration?: string | null;
  aircraft_type?: string | null;
  country?: string | null;
  role?: string | null;
  reason?: MilitaryReason | null;
  first_seen: number;
  last_seen: number;
  max_altitude?: number | null;
  closest_nm?: number | null;
  orbits: number;
  current: boolean;
}

export interface MilitaryWatchEntry {
  hex: string;
  label: string;
}

export interface MilitaryResponse {
  generated_at: number;
  sampled_at: number;
  station?: [number, number] | null;
  aircraft_source: boolean;
  ais_source: boolean;
  aircraft: MilitaryAircraft[];
  vessels: MilitaryVessel[];
  orbits: MilitaryOrbitSighting[];
  recent: MilitarySighting[];
  watchlist: MilitaryWatchEntry[];
}

export const militaryApi = {
  get: () => apiFetch<MilitaryResponse>("/military"),
  saveWatchlist: (entries: MilitaryWatchEntry[]) =>
    apiFetch<MilitaryWatchEntry[]>("/military/watchlist", {
      method: "PUT",
      body: JSON.stringify({ entries }),
    }),
};

export const feedRoutesApi = {
  list: (signal: AbortSignal) => apiFetch<FeedRoute[]>("/feed-routes", { signal }),
  inspect: (id: string, signal: AbortSignal) =>
    apiFetch<RouteDetail>("/feed-routes/" + encodeURIComponent(id), { signal }),
  preview: (id: string, action: RouteAction, signal: AbortSignal) =>
    apiFetch<RoutePreview>("/feed-routes/" + encodeURIComponent(id) + "/preview", {
      method: "POST", body: JSON.stringify({ action }), signal,
    }),
  apply: (id: string, action: RouteAction, revision: string, signal: AbortSignal) =>
    apiFetch<FeedRoute | null>("/feed-routes/" + encodeURIComponent(id) + "/apply", {
      method: "POST", body: JSON.stringify({ action, revision }), signal,
    }),
};
