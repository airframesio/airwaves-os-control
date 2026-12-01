/**
 * How wide a radio's capture is, for everything that packs channels onto
 * radios (airband Pick for me, several modes on one radio).
 *
 * The manager's SDR catalog (airwaves-manager `data/sdr-models.json`,
 * `GET /hardware/sdr/models`) identifies each radio's model and sends it as
 * `radio.capture`. The table here is only the fallback per radio type, for
 * older managers and demo data; it mirrors the catalog's `fallbacks`.
 *
 * "Usable" is 80% of the sample rate: channels nearer the capture's edges
 * fall into the anti-alias roll-off. xng uses the same rule.
 */
import type { XngRadioCapture } from "@/lib/api";

export const USABLE_FRACTION = 0.8;

interface Fallback {
  model: string;
  model_name: string;
  max_rate_msps: number;
  /** USB bytes per complex sample in the radio's native format. */
  bytes_per_sample: number;
}

const FALLBACKS: Record<string, Fallback> = {
  rtl_sdr: { model: "rtl-sdr", model_name: "RTL-SDR", max_rate_msps: 2.4, bytes_per_sample: 2 },
  // R2 and Mini share a USB id; 10 MS/s fails to open on a Mini.
  airspy: { model: "airspy-mini", model_name: "Airspy Mini", max_rate_msps: 6, bytes_per_sample: 3 },
  airspy_hf: { model: "airspy-hf-plus", model_name: "Airspy HF+ Discovery", max_rate_msps: 0.768, bytes_per_sample: 4 },
  hack_rf: { model: "hackrf-one", model_name: "HackRF One", max_rate_msps: 20, bytes_per_sample: 2 },
  sdr_play: { model: "sdrplay-rsp1a", model_name: "SDRplay RSP1A", max_rate_msps: 10, bytes_per_sample: 4 },
};

/** A radio's capture: the manager's, else its type's fallback. */
export function radioCapture(radio: { device_type: string; capture?: XngRadioCapture }): XngRadioCapture {
  if (radio.capture) return radio.capture;
  const f = FALLBACKS[radio.device_type] ?? FALLBACKS.rtl_sdr;
  return {
    model: f.model,
    model_name: f.model_name,
    max_rate_msps: f.max_rate_msps,
    usable_mhz: Math.round(f.max_rate_msps * USABLE_FRACTION * 1000) / 1000,
    usb_mbps: Math.round(f.max_rate_msps * f.bytes_per_sample * 10) / 10,
  };
}

/** Widest spread of channels one capture of this radio holds (MHz). */
export const usableMhz = (radio: { device_type: string; capture?: XngRadioCapture }): number =>
  radioCapture(radio).usable_mhz;

/**
 * Sample rate (MS/s) a capture spanning `spanMhz` needs, never below
 * `floorMsps`, or null when the radio can't.
 */
export function rateFor(
  radio: { device_type: string; capture?: XngRadioCapture },
  spanMhz: number,
  floorMsps = 0,
): number | null {
  const cap = radioCapture(radio);
  const need = Math.max(spanMhz / USABLE_FRACTION, floorMsps);
  return need <= cap.max_rate_msps + 1e-9 ? need : null;
}

/** USB traffic (MB/s) of this radio at `rateMsps`. */
export function usbMBps(radio: { device_type: string; capture?: XngRadioCapture }, rateMsps: number): number {
  const cap = radioCapture(radio);
  return cap.max_rate_msps > 0 ? (cap.usb_mbps / cap.max_rate_msps) * rateMsps : 0;
}

/**
 * What one USB 2.0 host controller moves in practice (MB/s). Radios behind
 * the same root port share it, hubs included.
 */
export const USB2_BUDGET_MBPS = 35;
