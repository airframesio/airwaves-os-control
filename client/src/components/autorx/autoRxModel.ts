import type { SdrDevice } from "@/lib/api";

export const AUTORX_ID = "radiosonde-auto-rx";
export const SDR_KEYS = ["AUTORX_SDR_SERIAL", "AUTORX_SDR2_SERIAL", "AUTORX_SDR3_SERIAL"] as const;
const SDR_ID_ENV_PREFIX = "AIRWAVES_SDR_ID__";
/** The only APRS servers auto_rx sends to. */
export const APRS_SERVERS = ["radiosondy.info", "wettersonde.net"];

/** Everything the setup asks, as strings like the app env. */
export interface AutoRxSettings {
  radios: { serial: string; deviceId: string }[];
  gain: string;
  ppm: string;
  bias: boolean;
  minFreq: string;
  maxFreq: string;
  onlyScan: string;
  alwaysScan: string;
  neverScan: string;
  callsign: string;
  sondehub: boolean;
  sondehubEmail: string;
  aprs: boolean;
  aprsUser: string;
  aprsPass: string;
  aprsServer: string;
  aprsBeacon: boolean;
  summaryHost: string;
  summaryPort: string;
  email: boolean;
  emailTo: string;
  emailFrom: string;
  smtpServer: string;
  smtpPort: string;
  smtpSecurity: "TLS" | "SSL" | "None";
  smtpLogin: string;
  smtpPassword: string;
  emailLaunch: boolean;
  emailLanding: boolean;
  landingKm: string;
  rotator: boolean;
  rotatorHost: string;
  rotatorPort: string;
  rotatorAzOnly: boolean;
  rotatorHoming: boolean;
  homeAz: string;
  homeEl: string;
  webControl: boolean;
  webPassword: string;
}

const truthy = (v: string | undefined, fallback: boolean) =>
  v == null || v.trim() === "" ? fallback : ["true", "1", "yes", "on"].includes(v.trim().toLowerCase());

/** Settings from the catalog defaults with a recorded env on top. */
export function settingsFromEnv(env: Record<string, string>): AutoRxSettings {
  const g = (k: string, d = "") => (env[k] ?? "").trim() || d;
  const radios = SDR_KEYS.map((k) => ({ serial: g(k), deviceId: g(SDR_ID_ENV_PREFIX + k) })).filter((r) => r.serial);
  const sec = g("AUTORX_SMTP_SECURITY", "TLS").toUpperCase();
  return {
    radios,
    gain: g("AUTORX_GAIN", "-1"),
    ppm: g("AUTORX_PPM", "0"),
    bias: truthy(env.AUTORX_BIAS, false),
    minFreq: g("AUTORX_MIN_FREQ", "400.05"),
    maxFreq: g("AUTORX_MAX_FREQ", "406.0"),
    onlyScan: g("AUTORX_ONLY_SCAN"),
    alwaysScan: g("AUTORX_ALWAYS_SCAN"),
    neverScan: g("AUTORX_NEVER_SCAN"),
    callsign: g("AUTORX_CALLSIGN"),
    sondehub: truthy(env.AUTORX_SONDEHUB, false),
    sondehubEmail: g("AUTORX_SONDEHUB_EMAIL"),
    aprs: truthy(env.AUTORX_APRS, false),
    aprsUser: g("AUTORX_APRS_USER"),
    aprsPass: (env.AUTORX_APRS_PASS ?? "").trim(),
    aprsServer: APRS_SERVERS.includes(g("AUTORX_APRS_SERVER")) ? g("AUTORX_APRS_SERVER") : APRS_SERVERS[0],
    aprsBeacon: truthy(env.AUTORX_APRS_BEACON, false),
    summaryHost: g("AUTORX_SUMMARY_HOST"),
    summaryPort: g("AUTORX_SUMMARY_PORT", "55673"),
    email: truthy(env.AUTORX_EMAIL, false),
    emailTo: g("AUTORX_EMAIL_TO"),
    emailFrom: g("AUTORX_EMAIL_FROM"),
    smtpServer: g("AUTORX_SMTP_SERVER"),
    smtpPort: g("AUTORX_SMTP_PORT", "587"),
    smtpSecurity: sec === "SSL" ? "SSL" : sec === "NONE" ? "None" : "TLS",
    smtpLogin: g("AUTORX_SMTP_LOGIN"),
    // Passwords keep their spaces.
    smtpPassword: env.AUTORX_SMTP_PASSWORD ?? "",
    emailLaunch: truthy(env.AUTORX_EMAIL_LAUNCH, true),
    emailLanding: truthy(env.AUTORX_EMAIL_LANDING, true),
    landingKm: g("AUTORX_EMAIL_LANDING_KM", "30"),
    rotator: truthy(env.AUTORX_ROTATOR, false),
    rotatorHost: g("AUTORX_ROTATOR_HOST"),
    rotatorPort: g("AUTORX_ROTATOR_PORT", "4533"),
    rotatorAzOnly: truthy(env.AUTORX_ROTATOR_AZ_ONLY, false),
    rotatorHoming: truthy(env.AUTORX_ROTATOR_HOMING, false),
    homeAz: g("AUTORX_ROTATOR_HOME_AZ", "0"),
    homeEl: g("AUTORX_ROTATOR_HOME_EL", "0"),
    webControl: truthy(env.AUTORX_WEB_CONTROL, false),
    webPassword: env.AUTORX_WEB_PASSWORD ?? "",
  };
}

/** The env the manager gets. Unused radio slots are cleared. */
export function envFromSettings(s: AutoRxSettings): Record<string, string> {
  const tf = (b: boolean) => (b ? "true" : "false");
  const env: Record<string, string> = {
    AUTORX_GAIN: s.gain.trim() || "-1",
    AUTORX_PPM: s.ppm.trim() || "0",
    AUTORX_BIAS: tf(s.bias),
    AUTORX_MIN_FREQ: s.minFreq.trim(),
    AUTORX_MAX_FREQ: s.maxFreq.trim(),
    AUTORX_ONLY_SCAN: s.onlyScan.trim(),
    AUTORX_ALWAYS_SCAN: s.alwaysScan.trim(),
    AUTORX_NEVER_SCAN: s.neverScan.trim(),
    AUTORX_CALLSIGN: s.callsign.trim().toUpperCase(),
    AUTORX_SONDEHUB: tf(s.sondehub),
    AUTORX_SONDEHUB_EMAIL: s.sondehubEmail.trim(),
    AUTORX_APRS: tf(s.aprs),
    AUTORX_APRS_USER: s.aprsUser.trim().toUpperCase(),
    AUTORX_APRS_PASS: s.aprsPass.trim(),
    AUTORX_APRS_SERVER: s.aprsServer,
    AUTORX_APRS_BEACON: tf(s.aprsBeacon),
    AUTORX_SUMMARY_HOST: s.summaryHost.trim(),
    AUTORX_SUMMARY_PORT: s.summaryPort.trim() || "55673",
    AUTORX_EMAIL: tf(s.email),
    AUTORX_EMAIL_TO: s.emailTo.trim(),
    AUTORX_EMAIL_FROM: s.emailFrom.trim(),
    AUTORX_SMTP_SERVER: s.smtpServer.trim(),
    AUTORX_SMTP_PORT: s.smtpPort.trim() || "587",
    AUTORX_SMTP_SECURITY: s.smtpSecurity,
    AUTORX_SMTP_LOGIN: s.smtpLogin.trim(),
    AUTORX_SMTP_PASSWORD: s.smtpPassword,
    AUTORX_EMAIL_LAUNCH: tf(s.emailLaunch),
    AUTORX_EMAIL_LANDING: tf(s.emailLanding),
    AUTORX_EMAIL_LANDING_KM: s.landingKm.trim() || "30",
    AUTORX_ROTATOR: tf(s.rotator),
    AUTORX_ROTATOR_HOST: s.rotatorHost.trim(),
    AUTORX_ROTATOR_PORT: s.rotatorPort.trim() || "4533",
    AUTORX_ROTATOR_AZ_ONLY: tf(s.rotatorAzOnly),
    AUTORX_ROTATOR_HOMING: tf(s.rotatorHoming),
    AUTORX_ROTATOR_HOME_AZ: s.homeAz.trim() || "0",
    AUTORX_ROTATOR_HOME_EL: s.homeEl.trim() || "0",
    AUTORX_WEB_CONTROL: tf(s.webControl),
    AUTORX_WEB_PASSWORD: s.webPassword,
  };
  SDR_KEYS.forEach((k, i) => {
    const r = s.radios[i];
    env[k] = r?.serial ?? "";
    env[SDR_ID_ENV_PREFIX + k] = r?.deviceId ?? "";
  });
  return env;
}

// ---------- Radios ----------

export const assignedApps = (d: SdrDevice) =>
  (d.assigned_to ?? "")
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);

export const isRtl = (d: SdrDevice) => /rtl/i.test(String(d.device_type)) || /rtl/i.test(d.model ?? "");

/** Why auto_rx can't take this radio, or null when it can. */
export function radioProblem(d: SdrDevice, appNames: Record<string, string> = {}): string | null {
  if (!isRtl(d)) return "auto_rx works with RTL-SDRs only.";
  if (!d.serial) return "This RTL-SDR has no serial. Give it one on the Radios page first.";
  if (d.status === "conflict") return "Two apps claim this radio. Fix it on the Radios page first.";
  if (d.status === "ambiguous") return "Another RTL-SDR has the same serial. Give one of them a new serial on the Radios page.";
  const others = assignedApps(d).filter((a) => a !== AUTORX_ID);
  if (others.length) {
    const names = others.map((a) => appNames[a] ?? a).join(", ");
    return others.includes("xng")
      ? `xng uses it. Give it up in xng's radios (Feed Airframes) first. xng decodes sondes too, on radios set to sonde.`
      : `${names} uses it. Pick another radio, or free it in ${names} first.`;
  }
  return null;
}

// ---------- Checks (the manager checks the same) ----------

const num = (v: string) => (v.trim() === "" ? NaN : Number(v));
const HOST_RE = /^[A-Za-z0-9._:[\]-]{1,253}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PLACEHOLDER = ["", "CHANGEME", "N0CALL", "NOCALL", "MYCALL", "AUTO_RX"];

export function isAmateurCall(c: string): boolean {
  const call = c.trim().toUpperCase();
  const [base, ssid = "A"] = call.split("-", 2);
  return (
    base.length >= 3 &&
    base.length <= 6 &&
    /^[A-Z0-9]+$/.test(base) &&
    /\d/.test(base) &&
    /^[A-Z0-9]{1,2}$/.test(ssid) &&
    !PLACEHOLDER.includes(base)
  );
}

function freqListProblem(v: string, label: string): string | null {
  for (const part of v.split(/[,;\s]+/).filter(Boolean)) {
    const f = Number(part);
    if (!Number.isFinite(f) || f < 24 || f > 1800) return `${label}: "${part}" isn't a frequency in MHz, such as 401.500.`;
  }
  return null;
}

export function radiosProblem(s: AutoRxSettings): string | null {
  if (s.radios.length === 0) return "Pick the RTL-SDR auto_rx should use.";
  return null;
}

export function scanProblem(s: AutoRxSettings): string | null {
  const lo = num(s.minFreq);
  const hi = num(s.maxFreq);
  if (!(lo < hi) || lo < 24 || hi > 1800) return "The scan range needs a lowest frequency below the highest, in MHz.";
  const gain = num(s.gain);
  if (!Number.isFinite(gain) || gain < -1 || gain > 60) return "Gain is -1 (automatic) or 0 to 60 dB.";
  const ppm = num(s.ppm);
  if (!Number.isFinite(ppm) || Math.abs(ppm) > 200) return "Frequency correction is -200 to 200 ppm.";
  return (
    freqListProblem(s.onlyScan, "Only these frequencies") ??
    freqListProblem(s.alwaysScan, "Also check these frequencies") ??
    freqListProblem(s.neverScan, "Skip these frequencies")
  );
}

export function sharingProblem(s: AutoRxSettings, locationSet: boolean): string | null {
  const call = s.callsign.trim().toUpperCase();
  if (call && !/^[A-Z0-9_/-]{1,20}$/.test(call)) return "The callsign or station name can have letters, digits, - _ and /, up to 20 characters.";
  if (s.sondehub && PLACEHOLDER.includes(call)) return "SondeHub uploads need your callsign or a station name.";
  if (s.sondehub && s.sondehubEmail.trim() && !EMAIL_RE.test(s.sondehubEmail.trim())) return "The SondeHub contact e-mail doesn't look like an address.";
  if ((s.sondehub || s.aprs) && !locationSet) return "Set the station location in Settings first: uploads need it.";
  if (s.aprs) {
    const user = s.aprsUser.trim() || call;
    if (!isAmateurCall(user)) return "APRS needs an amateur radio callsign, such as KE7ABC-11.";
    if (s.aprsPass !== "__REDACTED__" && !/^\d{1,5}$/.test(s.aprsPass.trim())) return "APRS needs the APRS-IS passcode for your callsign (a number).";
  }
  return null;
}

export function extrasProblem(s: AutoRxSettings): string | null {
  if (s.summaryHost.trim() && !HOST_RE.test(s.summaryHost.trim())) return "The ChaseMapper / OziMux address isn't a host name or IP address.";
  const port = (v: string) => Number.isInteger(num(v)) && num(v) > 0 && num(v) < 65536;
  if (s.summaryHost.trim() && !port(s.summaryPort)) return "The ChaseMapper / OziMux port is 1 to 65535.";
  if (s.email) {
    if (!s.emailTo.trim() || !s.emailTo.split(",").every((a) => EMAIL_RE.test(a.trim()))) return "Give the address the alerts go to.";
    if (!EMAIL_RE.test(s.emailFrom.trim())) return "Give the address the alerts come from.";
    if (!HOST_RE.test(s.smtpServer.trim())) return "Give the SMTP server that sends the alerts.";
    if (!port(s.smtpPort)) return "The SMTP port is 1 to 65535.";
    const km = num(s.landingKm);
    if (s.emailLanding && !(km >= 1 && km <= 1000)) return "The nearby landing distance is 1 to 1000 km.";
  }
  if (s.rotator) {
    if (!HOST_RE.test(s.rotatorHost.trim())) return "Give the address of the computer running rotctld.";
    if (!port(s.rotatorPort)) return "The rotctld port is 1 to 65535.";
    const az = num(s.homeAz);
    const el = num(s.homeEl);
    if (s.rotatorHoming && (!(az >= 0 && az <= 360) || !(el >= 0 && el <= 90))) return "The rotator's home is 0-360° azimuth and 0-90° elevation.";
  }
  if (s.webControl && s.webPassword.length < 6) return "Web control needs a password of at least 6 characters.";
  return null;
}

// ---------- Sondes ----------

export interface SondePrediction {
  source: "local" | "sondehub";
  made_at: string;
  landing_lat: number;
  landing_lon: number;
  landing_alt: number;
  landing_time?: string;
  burst_alt?: number;
  burst_lat?: number;
  burst_lon?: number;
  descent_rate?: number;
  path: [number, number, number][];
}

/** The prediction in a sonde's details, when there is one. */
export function predictionOf(details: Record<string, unknown> | undefined): SondePrediction | null {
  const p = details?.prediction as SondePrediction | undefined;
  return p && typeof p.landing_lat === "number" && typeof p.landing_lon === "number" && Array.isArray(p.path) ? p : null;
}

export const PHASE_LABELS: Record<string, string> = {
  ascending: "Climbing",
  descending: "Descending",
  floating: "Floating",
  landed: "Landed",
};

export function timeOf(iso: string | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const clock = new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const mins = Math.round((t - now) / 60000);
  if (Math.abs(mins) < 1) return `${clock} (now)`;
  if (mins > 0) return mins < 120 ? `${clock} (in ${mins} min)` : clock;
  return -mins < 120 ? `${clock} (${-mins} min ago)` : clock;
}

/** Detail keys the sonde panel shows itself (not in the generic list). */
export const SONDE_DETAIL_KEYS = new Set([
  "serial",
  "sonde_type",
  "subtype",
  "frame",
  "frequency",
  "altitude_m",
  "vel_v",
  "vel_h",
  "temp",
  "humidity",
  "pressure",
  "batt",
  "sats",
  "snr",
  "burst_timer",
  "encrypted",
  "max_alt_m",
  "frames",
  "first_heard",
  "last_heard",
  "burst",
  "phase",
  "prediction",
  "heard_by",
  "trail_alt_m",
]);

export const DECODER_NAMES: Record<string, string> = {
  [AUTORX_ID]: "radiosonde_auto_rx",
  xng: "xng",
};
