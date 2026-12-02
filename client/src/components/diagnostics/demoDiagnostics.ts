import type { DiagRadio, SdrDiagnostics, SdrRadioHealth, SondeScanResponse } from "@/lib/api";

/** Demo mode only: eight RTL-SDRs and an Airspy Mini on one USB 2.0 bus. */
function health(serial: string, rate: number, overflows: number, opts: Partial<SdrRadioHealth> = {}): SdrRadioHealth {
  return {
    sdr: `driver=rtlsdr,serial=${serial}`,
    serial,
    driver: "soapy",
    sample_rate: rate,
    achieved_rate: rate * (overflows > 0 ? 0.96 : 1),
    dropped_samples: overflows * 2_000_000,
    dropped_samples_recent: overflows * 16_384,
    overflows: overflows * 40,
    overflows_recent: overflows,
    timeouts: 0,
    errors: 0,
    errors_recent: 0,
    recent_seconds: 60,
    cpu_percent: 14,
    signal: {
      noise_floor_dbfs: -48.2,
      peak_dbfs: -21.5,
      signal_margin_db: 26.7,
      wide_signals: 2,
      bursts_per_s: 4.1,
      clipped_percent: 0,
      seconds: 10,
      updated_at: new Date().toISOString(),
    },
    ...opts,
  };
}

const MODES: [string, string[]][] = [
  ["acars", ["130.025", "130.450", "131.125", "131.550"]],
  ["vdl2", ["136.650", "136.700", "136.800", "136.975"]],
  ["vdl2", ["136.725", "136.775", "136.875", "136.900"]],
  ["hfdl", []],
  ["ais", ["161.975", "162.025"]],
  ["acars", ["130.425", "131.725"]],
  ["sonde", []],
  ["adsb", ["1090"]],
];

function rtl(i: number): DiagRadio {
  const serial = `0000010${i + 1}`;
  const [mode, channels] = MODES[i];
  const overflows = i === 2 ? 58 : i === 5 ? 4 : 0;
  const quiet = i === 6;
  const issues: DiagRadio["issues"] = [];
  const suggestions: string[] = [];
  if (overflows) {
    issues.push({ level: overflows >= 6 ? "bad" : "warn", text: `${overflows} USB overflows in the last minute` });
    issues.push({ level: overflows >= 6 ? "bad" : "warn", text: `Lost ${Math.round((overflows * 16384) / 2400)} ms of samples in the last minute` });
    suggestions.push(
      "Losing samples usually means the USB bus or the host can't keep up: see the bus above, or lower this radio's sample rate.",
    );
  }
  if (quiet) {
    issues.push({ level: "warn", text: "Quiet: no signals heard (floor -61 dBFS)" });
    suggestions.push("Check the antenna and its cable, and that the radio is tuned to an active band.");
  }
  issues.push({ level: "warn", text: "On bus 1, which carries more than it can move" });
  const h = health(serial, 2_400_000, overflows, {
    cpu_percent: mode === "vdl2" ? 31 : mode === "adsb" ? 42 : 12,
    signal: quiet
      ? { noise_floor_dbfs: -61, peak_dbfs: -57.4, signal_margin_db: 3.6, wide_signals: 0, bursts_per_s: 0.2, clipped_percent: 0, seconds: 10 }
      : undefined,
  });
  if (!quiet) h.signal = health(serial, 0, 0).signal;
  return {
    id: `rtl_sdr-0bda-2838-bus001-dev00${i + 2}`,
    name: `${mode.toUpperCase()} ${i + 1}`,
    key: serial,
    device_type: "rtl_sdr",
    model: "rtl-sdr-blog-v3",
    model_name: "KerberosSDR (RTL2832U)",
    serial,
    usb_port: `1-1.${i + 1}`,
    bus: 1,
    used_by: "xng",
    modes: [{ mode, channels, cpu_percent: h.cpu_percent ?? undefined, behind_samples: 0 }],
    sample_rate_msps: 2.4,
    rate_live: true,
    max_rate_msps: 2.4,
    usb_mbps: 4.8,
    usable_mhz: 1.92,
    span_mhz: channels.length > 1 ? Math.abs(Number(channels[channels.length - 1]) - Number(channels[0])) : undefined,
    capture_used_percent:
      channels.length > 1 ? Math.round((Math.abs(Number(channels[channels.length - 1]) - Number(channels[0])) / 1.92) * 100) : undefined,
    cpu_percent: h.cpu_percent ?? undefined,
    health: h,
    capacity: "over",
    status: overflows >= 6 ? "bad" : "warn",
    issues,
    suggestions,
  };
}

export function demoDiagnostics(): SdrDiagnostics {
  const airspy: DiagRadio = {
    id: "airspy-1d50-60a1-bus001-dev011",
    name: "Airband",
    key: "AIRSPY SN:26A464DC28874393",
    device_type: "airspy",
    model: "airspy-mini",
    model_name: "Airspy Mini",
    serial: "AIRSPY SN:26A464DC28874393",
    usb_port: "1-2",
    bus: 1,
    used_by: "xng",
    modes: [{ mode: "airband", channels: ["118.100", "119.400", "120.950", "121.500", "122.950"], cpu_percent: 64, behind_samples: 0 }],
    sample_rate_msps: 6,
    rate_live: true,
    max_rate_msps: 6,
    usb_mbps: 18,
    usable_mhz: 4.8,
    span_mhz: 4.85,
    capture_used_percent: 101,
    cpu_percent: 64,
    health: health("26A464DC28874393", 6_000_000, 0, { sdr: "driver=airspy,serial=26A464DC28874393", driver: "airspy", cpu_percent: 64 }),
    capacity: "over",
    status: "bad",
    issues: [
      { level: "bad", text: "Channels span 4.85 MHz; its capture holds 4.80 MHz" },
      { level: "warn", text: "On bus 1, which carries more than it can move" },
    ],
    suggestions: [],
  };
  const radios = [rtl(2), airspy, rtl(5), rtl(6), rtl(0), rtl(1), rtl(3), rtl(4), rtl(7)];
  return {
    generated_at: new Date().toISOString(),
    summary: { radios: 9, over: 9, under: 0, unused: 0, with_issues: 9, buses_over: 1 },
    xng: { installed: true, running: true, health: "radios", container_status: "Up 2 hours", cpu_percent: 48.5, restarts_last_hour: 0 },
    host: { cpus: 4, cpu_percent: 52.4, load_average: [2.1, 2.0, 1.9], usbfs_memory_mb: 0 },
    buses: [
      {
        bus: 1,
        speed_mbps: 480,
        version: "2.0",
        controller: "fe9c0000.usb",
        controller_name: "xHCI Host Controller",
        ports: 1,
        budget_mbps: 35,
        radios: radios.map((r) => r.id),
        load_mbps: 56.4,
        load_percent: 161,
        status: "over",
        overflows_recent: 62,
        issues: [
          { level: "bad", text: "Carries 56.4 MB/s; a USB 2.0 bus moves about 35 MB/s" },
          { level: "bad", text: "62 USB overflows a minute across its radios" },
        ],
        suggestions: [
          "All radios share one USB controller, and hubs and blue USB 3 ports don't add room for USB 2.0 radios. Free about 28 MB/s: run fewer radios here, lower wideband radios' sample rate, or put 6 radios on another device.",
          "Airband streams 18 MB/s on its own; a lower sample rate (if its channels allow) frees the most room.",
        ],
      },
      {
        bus: 2,
        speed_mbps: 5000,
        version: "3.0",
        controller: "fe9c0000.usb",
        controller_name: "xHCI Host Controller",
        ports: 1,
        budget_mbps: 350,
        radios: [],
        load_mbps: 0,
        load_percent: 0,
        status: "empty",
        overflows_recent: 0,
        issues: [],
        suggestions: [],
      },
    ],
    radios,
    issues: [],
    suggestions: [],
  };
}

/** Demo mode only: one Airspy watching part of the sonde band, two balloons up. */
export function demoSondeScan(): SondeScanResponse {
  return {
    state: "ok",
    scanners: [
      {
        watch_lo_hz: 400_600_000,
        watch_hi_hz: 405_400_000,
        band_lo_hz: 400_000_000,
        band_hi_hz: 406_000_000,
        noise_floor_db: -78,
        threshold_db: 8,
        uptime_s: 5_400,
        spectra: 10_800,
        peaks: [
          { freq_hz: 402_700_000, snr_db: 24, width_hz: 6_200 },
          { freq_hz: 403_920_000, snr_db: 17, width_hz: 6_000 },
          { freq_hz: 404_850_000, snr_db: 9, width_hz: 5_400 },
        ],
        channels: [
          { freq_hz: 402_700_000, open_s: 2_310, frames: 2_284, last_frame_s: 0.6, level_dbfs: -41, kind: "rs41", serial: "W3420817" },
          { freq_hz: 403_920_000, open_s: 840, frames: 802, last_frame_s: 1.4, level_dbfs: -55, kind: "rs41", serial: "V1150334" },
          { freq_hz: 404_850_000, open_s: 2, frames: 0, last_frame_s: null, level_dbfs: -63, kind: null, serial: null },
        ],
        lockout: [[404_190_000, 404_260_000]],
        temp_lockouts: [{ freq_hz: 403_150_000, remaining_s: 420 }],
        opened: 7,
        closed: 4,
      },
    ],
  };
}
