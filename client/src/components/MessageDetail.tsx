import type React from "react";
import { useState } from "react";
import { Check, ChevronDown, Copy, Loader2 } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useAcarsDecode } from "@/hooks/useAcarsDecode";
import { engineSplit, itemsWithoutSplit, type EngineSplitRow } from "@/lib/engineSplit";
import { messageTypeLabel } from "@/lib/formatters";
import type { MessageFields } from "@/lib/messageFields";
import type { Message } from "@/lib/mockData";
import { cn } from "@/lib/utils";

export type MessageRow = Message & { fields: MessageFields };

/** Short human title for a message: who sent it, or what it is. */
export function messageTitle(row: MessageRow): string {
  const f = row.fields;
  return (
    f.tail ||
    f.callsign ||
    f.vesselName ||
    (f.address ? `${f.addressKind ?? ""} ${f.address}`.trim() : "") ||
    `${messageTypeLabel(row.mode)} message`
  );
}

export function formatPosition(lat?: number, lon?: number): string | undefined {
  if (lat === undefined || lon === undefined) return undefined;
  const ns = lat >= 0 ? "N" : "S";
  const ew = lon >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(3)}° ${ns}, ${Math.abs(lon).toFixed(3)}° ${ew}`;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-7 gap-1.5 px-2 text-xs text-muted-foreground"
      onClick={() => {
        navigator.clipboard?.writeText(value).then(
          () => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          },
          () => undefined,
        );
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copied" : label}
    </Button>
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function FieldGrid({ items }: { items: [string, React.ReactNode | undefined][] }) {
  const shown = items.filter(([, v]) => v !== undefined && v !== null && v !== "");
  if (!shown.length) return null;
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
      {shown.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{k}</dt>
          <dd className="mt-0.5 truncate font-mono text-sm">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const levelCopy = {
  full: { label: "Fully decoded", className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-500" },
  partial: { label: "Partly decoded", className: "border-amber-500/30 bg-amber-500/10 text-amber-500" },
  none: { label: "Not decoded", className: "border-border bg-muted text-muted-foreground" },
} as const;

function EngineSplitTable({ rows }: { rows: EngineSplitRow[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border/60 bg-background/60">
      <table className="w-full border-collapse font-mono text-sm">
        <caption className="px-3 pt-2 text-left font-sans text-xs text-muted-foreground">Left and right engines</caption>
        <thead>
          <tr className="text-[11px] uppercase tracking-wider text-muted-foreground">
            <th scope="col" className="px-3 py-1.5 text-left font-medium">
              <span className="sr-only">Parameter</span>
            </th>
            <th scope="col" className="px-3 py-1.5 text-right font-medium">Left</th>
            <th scope="col" className="px-3 py-1.5 text-right font-medium">Right</th>
            <th scope="col" className="px-3 py-1.5 text-right font-medium">Difference</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60 border-t border-border/60">
          {rows.map((row) => (
            <tr key={row.name}>
              <th scope="row" className="whitespace-nowrap px-3 py-1.5 text-left font-normal text-muted-foreground">{row.name}</th>
              <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{row.left}</td>
              <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{row.right}</td>
              <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{row.difference}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AcarsDecoded({ acars }: { acars: NonNullable<MessageFields["acars"]> }) {
  const state = useAcarsDecode(acars);

  return (
    <Section title="Decoded">
      <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
        {(state.status === "loading" || state.status === "idle") && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Decoding…
          </div>
        )}
        {state.status === "error" && (
          <p className="text-sm text-muted-foreground">The decoder couldn't load: {state.error}</p>
        )}
        {state.status === "done" && (() => {
          const r = state.result;
          const level = levelCopy[r.decoder.decodeLevel] ?? levelCopy.none;
          // Engine trend pages: left/right values side by side.
          const split = engineSplit(r);
          const items = itemsWithoutSplit(r.formatted.items, split);
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-medium">
                  {r.decoded ? r.formatted.description : "No decoder knows this format yet"}
                </div>
                <Badge variant="outline" className={cn("font-normal", level.className)}>
                  {level.label}
                </Badge>
              </div>
              {items.length > 0 && (
                <dl className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border/60 bg-background/60">
                  {items.map((item, i) => (
                    <div key={`${item.code}-${i}`} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 px-3 py-2 text-sm">
                      <dt className="text-muted-foreground">{item.label}</dt>
                      <dd className="break-words font-mono">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {split.length > 0 && <EngineSplitTable rows={split} />}
              {r.remaining?.text && (
                <div>
                  <div className="mb-1 text-xs text-muted-foreground">Not decoded</div>
                  <pre className="whitespace-pre-wrap break-all font-mono text-xs text-muted-foreground">{r.remaining.text}</pre>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Decoded in your browser with acars-decoder{r.decoder.name && r.decoder.name !== "none" ? ` (${r.decoder.name})` : ""}.
              </p>
            </div>
          );
        })()}
      </div>
    </Section>
  );
}

export function MessageDetail({
  message,
  onOpenChange,
}: {
  message: MessageRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  const f = message?.fields;
  const acars = f?.acars;
  const raw = message?.metadata !== undefined && message?.metadata !== null
    ? JSON.stringify(message.metadata, null, 2)
    : message?.content ?? "";
  const text = acars ? acars.text : message?.content ?? "";

  return (
    <Sheet open={!!message} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        {message && f && (
          <>
            <SheetHeader className="space-y-2 border-b border-border/60 p-6">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="font-normal">{messageTypeLabel(message.mode)}</Badge>
                {acars && <Badge variant="outline" className="font-mono font-normal">Label {acars.label}{acars.sublabel ? ` · ${acars.sublabel}` : ""}</Badge>}
                {f.crcOk === false && <Badge variant="outline" className="border-red-500/30 bg-red-500/10 font-normal text-red-500">CRC failed</Badge>}
              </div>
              <SheetTitle className="text-2xl font-semibold tracking-tight">{messageTitle(message)}</SheetTitle>
              <SheetDescription>
                {[f.flight && `Flight ${f.flight}`, message.frequency, message.timestamp].filter(Boolean).join(" · ")}
              </SheetDescription>
            </SheetHeader>

            <div className="space-y-8 p-6">
              {acars && <AcarsDecoded acars={acars} />}

              <Section title="Message text" action={text ? <CopyButton value={text} label="Copy" /> : undefined}>
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-border/60 bg-muted/30 p-4 font-mono text-sm">
                  {text || <span className="text-muted-foreground">No text</span>}
                </pre>
              </Section>

              {(f.tail || f.flight || f.address || f.callsign || f.vesselName || f.lat !== undefined || f.altitudeFt !== undefined || acars) && (
                <Section title={f.addressKind === "MMSI" ? "Vessel" : "Aircraft"}>
                  <FieldGrid
                    items={[
                      ["Registration", f.tail],
                      ["Flight", f.flight],
                      ["Callsign", f.callsign],
                      ["Name", f.vesselName],
                      [f.addressKind === "MMSI" ? "MMSI" : f.addressKind === "VDL2" ? "VDL2 address" : "ICAO address", f.address],
                      ["Position", formatPosition(f.lat, f.lon)],
                      ["Altitude", f.altitudeFt !== undefined ? `${f.altitudeFt.toLocaleString("en-US")} ft` : undefined],
                      ["Speed", f.speedKt !== undefined ? `${f.speedKt.toFixed(1)} kn` : undefined],
                      ["Track", f.trackDeg !== undefined ? `${Math.round(f.trackDeg)}°` : undefined],
                      ["Squawk", f.squawk],
                      ["Message no.", acars?.msgNum],
                      ["Block", acars?.blockId],
                      ["ACARS mode", acars?.mode],
                      ["Ack", acars?.ack === "!" ? "None" : acars?.ack],
                    ]}
                  />
                </Section>
              )}

              <Section title="Reception">
                <FieldGrid
                  items={[
                    ["Received", message.timestamp],
                    ["App", message.appName],
                    ["Frequency", message.frequency || undefined],
                    ["Signal", message.signalLevel !== undefined ? `${message.signalLevel.toFixed(1)} dB` : undefined],
                    ["SNR", f.snrDb !== undefined ? `${f.snrDb.toFixed(1)} dB` : undefined],
                    ["Noise", f.noiseDb !== undefined ? `${f.noiseDb.toFixed(1)} dB` : undefined],
                    ["Device", message.source],
                    ["CRC", f.crcOk === undefined ? undefined : f.crcOk ? "Passed" : "Failed"],
                  ]}
                />
              </Section>

              {f.app !== undefined && (
                <Section title="Application data">
                  <pre className="max-h-72 overflow-auto rounded-xl border border-border/60 bg-muted/30 p-4 font-mono text-xs">
                    {JSON.stringify(f.app, null, 2)}
                  </pre>
                </Section>
              )}

              <Collapsible>
                <div className="flex items-center justify-between">
                  <CollapsibleTrigger className="group flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground">
                    <ChevronDown className="h-3.5 w-3.5 transition-transform group-data-[state=closed]:-rotate-90" />
                    Raw record
                  </CollapsibleTrigger>
                  <CopyButton value={raw} label="Copy" />
                </div>
                <CollapsibleContent>
                  <pre className="mt-3 max-h-96 overflow-auto rounded-xl border border-border/60 bg-muted/30 p-4 font-mono text-xs">
                    {raw}
                  </pre>
                </CollapsibleContent>
              </Collapsible>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
