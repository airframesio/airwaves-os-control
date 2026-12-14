import { CloudSun, Gauge, MapPinned, Thermometer } from "lucide-react";
import {
  DECODER_NAMES,
  PHASE_LABELS,
  predictionOf,
  timeOf,
} from "./autoRxModel";

type Details = Record<string, unknown> | undefined;

const n = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

function distanceKm(
  a: { lat: number; lng: number },
  lat: number,
  lng: number,
): number {
  const R = 6371;
  const p1 = (a.lat * Math.PI) / 180;
  const p2 = (lat * Math.PI) / 180;
  const dp = p2 - p1;
  const dl = ((lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function bearing(
  a: { lat: number; lng: number },
  lat: number,
  lng: number,
): number {
  const p1 = (a.lat * Math.PI) / 180;
  const p2 = (lat * Math.PI) / 180;
  const dl = ((lng - a.lng) * Math.PI) / 180;
  const y = Math.sin(dl) * Math.cos(p2);
  const x =
    Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function Stat({
  label,
  value,
  unit,
}: {
  label: string;
  value: string | null;
  unit?: string;
}) {
  return (
    <div className="rounded-lg border border-border/50 bg-background/50 px-2.5 py-2">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="font-mono text-sm font-semibold">
        {value ?? "–"}
        {value != null && unit && (
          <span className="ml-0.5 font-sans text-[11px] font-normal text-muted-foreground">
            {unit}
          </span>
        )}
      </div>
    </div>
  );
}

/** Altitude over the flight so far, with the burst marked. */
export function AltitudeProfile({
  details,
  className,
}: {
  details: Details;
  className?: string;
}) {
  const alts = (
    Array.isArray(details?.trail_alt_m)
      ? (details!.trail_alt_m as unknown[])
      : []
  ).filter((a): a is number => typeof a === "number");
  if (alts.length < 3) return null;
  const max = Math.max(...alts, 1000);
  const w = 280;
  const h = 64;
  const pts = alts
    .map(
      (a, i) =>
        `${((i / (alts.length - 1)) * w).toFixed(1)},${(h - (a / max) * (h - 6) - 2).toFixed(1)}`,
    )
    .join(" ");
  const top = alts.indexOf(Math.max(...alts));
  return (
    <figure className={className}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-16 w-full"
        role="img"
        aria-label={`Altitude profile, highest ${Math.round(max)} m`}
      >
        <polyline
          points={`0,${h} ${pts} ${w},${h}`}
          fill="#f7670722"
          stroke="none"
        />
        <polyline
          points={pts}
          fill="none"
          stroke="#f76707"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <circle
          cx={(top / (alts.length - 1)) * w}
          cy={h - (alts[top] / max) * (h - 6) - 2}
          r="3"
          fill="#f76707"
        />
      </svg>
      <figcaption className="mt-0.5 flex justify-between text-[10px] text-muted-foreground">
        <span>Altitude over the flight</span>
        <span className="font-mono">
          peak {Math.round(Math.max(...alts)).toLocaleString()} m
        </span>
      </figcaption>
    </figure>
  );
}

/**
 * Telemetry and the predicted burst and landing of one radiosonde, from the
 * details the manager sends for auto_rx's sondes.
 */
export default function SondeDetails({
  details,
  station,
  hideProfile,
}: {
  details: Details;
  station?: { lat: number; lng: number } | null;
  /** The page shows the altitude profile beside it. */
  hideProfile?: boolean;
}) {
  if (!details) return null;
  const temp = n(details.temp);
  const hum = n(details.humidity);
  const pres = n(details.pressure);
  const vv = n(details.vel_v);
  const batt = n(details.batt);
  const sats = n(details.sats);
  const pred = predictionOf(details);
  const burst = details.burst as
    { lat: number; lon: number; alt: number; time: string } | undefined;
  const heardBy = Array.isArray(details.heard_by)
    ? (details.heard_by as string[])
    : [];
  const phase =
    typeof details.phase === "string"
      ? (PHASE_LABELS[details.phase] ?? details.phase)
      : null;
  const landingKm =
    pred && station
      ? distanceKm(station, pred.landing_lat, pred.landing_lon)
      : null;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Thermometer className="h-4 w-4 text-primary" /> Telemetry
          {phase && (
            <span className="ml-auto rounded-full bg-orange-500/15 px-2 py-0.5 text-[11px] font-medium text-orange-600 dark:text-orange-300">
              {phase}
            </span>
          )}
        </h3>
        <div className="grid grid-cols-3 gap-1.5">
          <Stat
            label="Climb"
            value={vv != null ? `${vv > 0 ? "+" : ""}${vv.toFixed(1)}` : null}
            unit="m/s"
          />
          <Stat
            label="Temperature"
            value={temp != null ? temp.toFixed(1) : null}
            unit="°C"
          />
          <Stat
            label="Humidity"
            value={hum != null ? hum.toFixed(0) : null}
            unit="%"
          />
          <Stat
            label="Pressure"
            value={pres != null ? pres.toFixed(1) : null}
            unit="hPa"
          />
          <Stat
            label="Battery"
            value={batt != null ? batt.toFixed(1) : null}
            unit="V"
          />
          <Stat label="Satellites" value={sats != null ? String(sats) : null} />
        </div>
        {!hideProfile && <AltitudeProfile details={details} className="pt-1" />}
      </div>

      {(pred || burst) && (
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <MapPinned className="h-4 w-4 text-primary" /> Prediction
          </h3>
          <div className="space-y-1.5 rounded-lg border border-border/50 bg-muted/30 p-3 text-sm">
            {burst ? (
              <Row
                k="Burst"
                v={`${Math.round(burst.alt).toLocaleString()} m · ${timeOf(burst.time) ?? ""}`}
              />
            ) : pred?.burst_alt ? (
              <Row
                k="Burst (expected)"
                v={`${Math.round(pred.burst_alt).toLocaleString()} m`}
              />
            ) : null}
            {pred && (
              <>
                <Row
                  k="Landing"
                  v={`${pred.landing_lat.toFixed(4)}, ${pred.landing_lon.toFixed(4)}`}
                />
                {pred.landing_time && (
                  <Row k="Lands at" v={timeOf(pred.landing_time) ?? "–"} />
                )}
                {landingKm != null && station && (
                  <Row
                    k="From the station"
                    v={`${landingKm < 10 ? landingKm.toFixed(1) : Math.round(landingKm)} km · ${Math.round(bearing(station, pred.landing_lat, pred.landing_lon))}°`}
                  />
                )}
                {pred.descent_rate != null && (
                  <Row
                    k="Descent at sea level"
                    v={`${pred.descent_rate.toFixed(1)} m/s`}
                  />
                )}
                <p className="pt-1 text-[11px] text-muted-foreground">
                  {pred.source === "sondehub" ? (
                    <>
                      Prediction by{" "}
                      <a
                        href="https://sondehub.org"
                        target="_blank"
                        rel="noreferrer"
                        className="underline"
                      >
                        SondeHub
                      </a>{" "}
                      from weather model winds (CC BY-SA 2.0).
                    </>
                  ) : (
                    "Worked out on this device from the winds the balloon met on its way up."
                  )}
                </p>
              </>
            )}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <CloudSun className="h-4 w-4 text-primary" /> Sonde
        </h3>
        <div className="space-y-1.5 rounded-lg border border-border/50 bg-muted/30 p-3 text-sm">
          {typeof details.sonde_type === "string" && (
            <Row
              k="Type"
              v={
                [details.sonde_type, details.subtype].filter(
                  (x) => typeof x === "string" && x && x !== details.sonde_type,
                ).length
                  ? `${details.sonde_type} (${details.subtype})`
                  : details.sonde_type
              }
            />
          )}
          {typeof details.serial === "string" && (
            <Row k="Serial" v={details.serial} />
          )}
          {typeof details.frequency === "string" && (
            <Row k="Frequency" v={details.frequency} />
          )}
          {n(details.max_alt_m) != null && (
            <Row
              k="Highest"
              v={`${Math.round(n(details.max_alt_m)!).toLocaleString()} m`}
            />
          )}
          {n(details.frames) != null && (
            <Row k="Frames" v={n(details.frames)!.toLocaleString()} />
          )}
          {n(details.snr) != null && (
            <Row k="SNR" v={`${n(details.snr)!.toFixed(1)} dB`} />
          )}
          {typeof details.first_heard === "string" && (
            <Row k="First heard" v={timeOf(details.first_heard) ?? "–"} />
          )}
          {details.encrypted === true && (
            <Row k="Encrypted" v="Yes (position only)" />
          )}
          {heardBy.length > 0 && (
            <Row
              k="Heard by"
              v={heardBy.map((d) => DECODER_NAMES[d] ?? d).join(", ")}
            />
          )}
        </div>
        {typeof details.serial === "string" && (
          <a
            href={`https://sondehub.org/${encodeURIComponent(details.serial)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
          >
            <Gauge className="h-3 w-3" /> Look it up on SondeHub
          </a>
        )}
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{k}</span>
      <span className="truncate text-right font-mono">{v}</span>
    </div>
  );
}
