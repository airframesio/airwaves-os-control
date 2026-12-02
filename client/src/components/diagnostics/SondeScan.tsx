import { useQuery } from "@tanstack/react-query";
import { Wind } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { hardwareApi, type SondeScanner, type SondeScanResponse } from "@/lib/api";
import { cn } from "@/lib/utils";

const mhz = (hz: number) => (hz / 1e6).toFixed(3);

function ago(s: number | null | undefined): string {
  if (s == null) return "listening";
  if (s < 60) return `${Math.round(s)} s ago`;
  return `${Math.round(s / 60)} min ago`;
}

/** The radios scanning 400-406 MHz for weather balloons, from xng. */
export function SondeScanSection({ enabled, demo }: { enabled: boolean; demo?: SondeScanResponse }) {
  const query = useQuery<SondeScanResponse>({
    queryKey: ["hardware", "sonde-scan"],
    queryFn: hardwareApi.sondeScan,
    enabled,
    refetchInterval: 2_000,
    retry: false,
  });
  const data = demo ?? query.data;
  if (!data || data.state !== "ok" || data.scanners.length === 0) return null;
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">Sonde scan</h2>
        <p className="text-sm text-muted-foreground">
          xng watches the sonde band on each radio set to sonde and decodes every weather balloon it hears, about a
          second after it starts transmitting. The radio is never retuned.
        </p>
      </div>
      <div className="grid gap-4">
        {data.scanners.map((sc) => (
          <ScannerCard key={`${sc.watch_lo_hz}-${sc.watch_hi_hz}`} scanner={sc} />
        ))}
      </div>
    </section>
  );
}

function ScannerCard({ scanner: sc }: { scanner: SondeScanner }) {
  const lo = sc.band_lo_hz;
  const span = Math.max(1, sc.band_hi_hz - lo);
  const x = (hz: number) => `${Math.max(0, Math.min(100, ((hz - lo) / span) * 100))}%`;
  const w = (a: number, b: number) => `${Math.max(0.4, ((Math.min(b, sc.band_hi_hz) - Math.max(a, lo)) / span) * 100)}%`;
  const watchedAll = sc.watch_lo_hz <= sc.band_lo_hz + 1000 && sc.watch_hi_hz >= sc.band_hi_hz - 1000;
  return (
    <Card className="gap-0 py-0" data-testid="sonde-scan">
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Wind className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="font-semibold">
                {mhz(sc.watch_lo_hz)} to {mhz(sc.watch_hi_hz)} MHz
              </span>
              <span
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[11px] font-medium",
                  sc.channels.length
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "border-border bg-muted text-muted-foreground",
                )}
              >
                {sc.channels.length ? `${sc.channels.length} decoding` : "Listening"}
              </span>
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {watchedAll
                ? "The whole sonde band"
                : `Part of the ${mhz(sc.band_lo_hz)} to ${mhz(sc.band_hi_hz)} MHz band; a faster radio watches more of it`}{" "}
              · noise floor {sc.noise_floor_db.toFixed(0)} dB · signals {sc.threshold_db.toFixed(0)} dB above it
            </div>
          </div>
          <div className="text-right text-xs text-muted-foreground">
            {sc.opened} opened · {sc.closed} closed
          </div>
        </div>

        <div>
          <div className="relative h-10 overflow-hidden rounded-md border bg-muted/40" aria-label="Sonde band">
            <div
              className="absolute inset-y-0 bg-sky-500/10"
              style={{ left: x(sc.watch_lo_hz), width: w(sc.watch_lo_hz, sc.watch_hi_hz) }}
            />
            {sc.lockout.map(([a, b]) => (
              <Mark key={`l${a}`} left={x(a)} width={w(a, b)} className="bg-muted-foreground/30" tip={`Skipped: ${mhz(a)} to ${mhz(b)} MHz`} />
            ))}
            {sc.temp_lockouts.map((t) => (
              <Mark
                key={`t${t.freq_hz}`}
                left={x(t.freq_hz - 4000)}
                width={w(t.freq_hz - 4000, t.freq_hz + 4000)}
                className="bg-muted-foreground/30"
                tip={`${mhz(t.freq_hz)} MHz decoded nothing; skipped for ${Math.ceil(t.remaining_s / 60)} more min`}
              />
            ))}
            {sc.peaks.map((p) => (
              <Mark
                key={`p${p.freq_hz}`}
                left={x(p.freq_hz - 3000)}
                width={w(p.freq_hz - 3000, p.freq_hz + 3000)}
                height={`${Math.max(20, Math.min(100, p.snr_db * 2))}%`}
                className="bg-amber-500"
                tip={`Signal at ${mhz(p.freq_hz)} MHz, ${p.snr_db.toFixed(0)} dB`}
              />
            ))}
            {sc.channels.map((c) => (
              <Mark
                key={`c${c.freq_hz}`}
                left={x(c.freq_hz - 3000)}
                width={w(c.freq_hz - 3000, c.freq_hz + 3000)}
                className="bg-emerald-500"
                tip={`Decoding ${mhz(c.freq_hz)} MHz`}
              />
            ))}
          </div>
          <div className="mt-1 flex justify-between font-mono text-[11px] text-muted-foreground">
            <span>{mhz(sc.band_lo_hz)}</span>
            <span className="flex gap-3">
              <Legend className="bg-emerald-500" label="Decoding" />
              <Legend className="bg-amber-500" label="Signal" />
              <Legend className="bg-muted-foreground/40" label="Skipped" />
            </span>
            <span>{mhz(sc.band_hi_hz)}</span>
          </div>
        </div>

        {sc.channels.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="py-1 pr-4 font-medium">Frequency</th>
                  <th className="py-1 pr-4 font-medium">Sonde</th>
                  <th className="py-1 pr-4 font-medium">Type</th>
                  <th className="py-1 pr-4 text-right font-medium">Frames</th>
                  <th className="py-1 pr-4 text-right font-medium">Level</th>
                  <th className="py-1 text-right font-medium">Last frame</th>
                </tr>
              </thead>
              <tbody>
                {sc.channels.map((c) => (
                  <tr key={c.freq_hz} className="border-t">
                    <td className="py-1.5 pr-4 font-mono">{mhz(c.freq_hz)}</td>
                    <td className="py-1.5 pr-4 font-mono">{c.serial ?? "…"}</td>
                    <td className="py-1.5 pr-4">{c.kind ? c.kind.toUpperCase() : "…"}</td>
                    <td className="py-1.5 pr-4 text-right tabular-nums">{c.frames}</td>
                    <td className="py-1.5 pr-4 text-right tabular-nums">{c.level_dbfs.toFixed(0)} dBFS</td>
                    <td
                      className={cn(
                        "py-1.5 text-right",
                        c.last_frame_s != null && c.last_frame_s < 10
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-amber-600 dark:text-amber-400",
                      )}
                    >
                      {ago(c.last_frame_s)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No sondes in the air within range right now.</p>
        )}
      </CardContent>
    </Card>
  );
}

function Mark({ left, width, height, className, tip }: { left: string; width: string; height?: string; className: string; tip: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className={cn("absolute bottom-0 rounded-sm", className)} style={{ left, width, height: height ?? "100%" }} />
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className={cn("inline-block h-2 w-2 rounded-sm", className)} />
      {label}
    </span>
  );
}
