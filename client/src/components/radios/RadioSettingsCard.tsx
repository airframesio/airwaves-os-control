import { useEffect, useMemo, useState } from "react";
import { Loader2, RotateCcw, Save, SlidersHorizontal, Zap } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useSdrModels, useSdrSettings, useSetSdrSettings } from "@/hooks/useAirwavesApi";
import { useToast } from "@/hooks/use-toast";
import type { GainStage, RadioControls, RadioSettings } from "@/lib/api";
import { cn } from "@/lib/utils";
import SdrplayLicenseCard from "./SdrplayLicenseCard";

/** The key the manager keeps a radio's settings under: serial, else id. */
export function settingsKey(serial: string | null | undefined, id: string): string {
  const s = serial?.trim();
  return s ? s.toLowerCase() : id;
}

/** Where a stage starts when gain goes from automatic to manual. */
function startValue(stage: GainStage): number {
  const preset: Record<string, number> = { AMP: 0, LNA: 32, VGA: 20, IFGR: 40, RFGR: 0 };
  const v = preset[stage.name] ?? (stage.min + stage.max) / 2;
  const snapped = stage.min + Math.round((v - stage.min) / stage.step) * stage.step;
  return Math.min(stage.max, Math.max(stage.min, snapped));
}

function stageValueLabel(stage: GainStage, v: number): string {
  if (stage.name === "RFGR") return `State ${v}`;
  if (stage.reduction) return `${v} dB less`;
  return `${v} dB`;
}

function formatMhz(v: number): string {
  return v < 1 ? `${Math.round(v * 1000)} kHz` : `${v} MHz`;
}

function clean(s: RadioSettings): RadioSettings {
  const out: RadioSettings = {};
  if (s.bias_tee !== undefined) out.bias_tee = s.bias_tee;
  if (s.gains && Object.keys(s.gains).length) out.gains = s.gains;
  if (s.bandwidth_mhz !== undefined) out.bandwidth_mhz = s.bandwidth_mhz;
  if (s.antenna) out.antenna = s.antenna;
  if (s.notches && Object.keys(s.notches).length) out.notches = s.notches;
  return out;
}

function same(a: RadioSettings, b: RadioSettings): boolean {
  return JSON.stringify(clean(a)) === JSON.stringify(clean(b));
}

function Row({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <Label className="text-sm font-medium">{label}</Label>
        {help && <p className="mt-0.5 text-xs text-muted-foreground">{help}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/**
 * The radio's own settings, as its model offers them: bias tee, gain
 * stages (or automatic gain), IF filter, antenna port and notch filters.
 * Saving restarts xng with them.
 */
export default function RadioSettingsCard({
  radioId,
  serial,
  model,
  deviceType,
  disabled,
}: {
  radioId: string;
  /** Physical serial, as the manager keys settings. */
  serial?: string | null;
  model?: string | null;
  deviceType?: string;
  disabled?: boolean;
}) {
  const catalog = useSdrModels();
  const settingsQuery = useSdrSettings();
  const save = useSetSdrSettings();
  const { toast } = useToast();

  const entry = catalog.data?.models.find((m) => m.id === model);
  const controls: RadioControls | undefined = entry?.controls;
  const key = settingsKey(serial, radioId);
  const saved = useMemo<RadioSettings>(
    () => settingsQuery.data?.radios?.[key] ?? {},
    [settingsQuery.data, key],
  );
  const [draft, setDraft] = useState<RadioSettings>(saved);
  useEffect(() => setDraft(saved), [saved]);

  const isSdrplay = deviceType === "sdr_play";
  const license = settingsQuery.data?.sdrplay_license;
  const unsupported = settingsQuery.isError;

  if (!controls) return isSdrplay && license && !license.accepted ? <SdrplayLicenseCard license={license} /> : null;

  const gains = controls.gains ?? [];
  const manualGain = !!draft.gains && Object.keys(draft.gains).length > 0;
  const dirty = !same(draft, saved);
  const locked = disabled || unsupported || save.isPending;

  const setGainMode = (manual: boolean) =>
    setDraft((d) => ({
      ...d,
      gains: manual ? Object.fromEntries(gains.map((g) => [g.name, startValue(g)])) : undefined,
    }));

  const onSave = () =>
    save.mutate(
      { id: radioId, settings: clean(draft) },
      {
        onSuccess: (r) =>
          toast({
            title: "Radio settings saved",
            description: r.restarting?.length
              ? "xng is restarting with them; decoding pauses for a few seconds."
              : "They apply the next time an app opens this radio.",
          }),
        onError: (e: Error) =>
          toast({
            title: "Couldn't save the radio settings",
            description: /not found|404|405/i.test(e.message)
              ? "This device's software can't save radio settings yet. Update Airwaves OS first."
              : e.message,
            variant: "destructive",
          }),
      },
    );

  return (
    <div className="space-y-6">
      {isSdrplay && license && !license.accepted && <SdrplayLicenseCard license={license} />}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <CardTitle className="flex items-center gap-2">
                <SlidersHorizontal className="h-5 w-5 text-primary" />
                Radio settings
              </CardTitle>
              <CardDescription>
                {entry?.name ? `What the ${entry.name} offers. ` : ""}
                Anything you leave on automatic is chosen by xng for the mode the radio runs.
              </CardDescription>
            </div>
            {dirty && (
              <Badge variant="outline" className="border-amber-500/30 bg-amber-500/10 text-amber-600">
                Unsaved
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {unsupported && (
            <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-300">
              This device's software can't save radio settings yet. Update Airwaves OS to change them.
            </p>
          )}

          {controls.bias_tee && (
            <Row
              label="Bias tee"
              help="Sends power up the coax to an active antenna or LNA. Leave it off with a passive antenna."
            >
              <div className="flex items-center gap-2">
                {draft.bias_tee && <Zap className="h-4 w-4 text-amber-500" />}
                <Switch
                  aria-label="Bias tee"
                  checked={!!draft.bias_tee}
                  disabled={locked}
                  onCheckedChange={(on) => setDraft((d) => ({ ...d, bias_tee: on ? true : undefined }))}
                />
              </div>
            </Row>
          )}

          {gains.length > 0 && (
            <>
              {controls.bias_tee && <Separator />}
              <Row
                label={controls.agc ? "Automatic gain" : "Automatic gain stages"}
                help={
                  controls.agc
                    ? "The radio adjusts its gain to the signal. Turn off to set each stage."
                    : "xng sets the stages for the mode (more for satellites). Turn off to set them yourself."
                }
              >
                <Switch
                  aria-label="Automatic gain"
                  checked={!manualGain}
                  disabled={locked}
                  onCheckedChange={(auto) => setGainMode(!auto)}
                />
              </Row>
              {manualGain && (
                <div className="space-y-5 rounded-lg border bg-muted/30 p-4">
                  {gains.map((g) => {
                    const v = draft.gains?.[g.name] ?? startValue(g);
                    const setV = (n: number) =>
                      setDraft((d) => ({ ...d, gains: { ...(d.gains ?? {}), [g.name]: n } }));
                    if (g.max - g.min === g.step) {
                      return (
                        <Row key={g.name} label={g.label} help={g.help}>
                          <div className="flex items-center gap-2">
                            <span className="w-14 text-right font-mono text-xs text-muted-foreground">
                              {v > g.min ? `+${v} dB` : "Off"}
                            </span>
                            <Switch
                              aria-label={g.label}
                              checked={v > g.min}
                              disabled={locked}
                              onCheckedChange={(on) => setV(on ? g.max : g.min)}
                            />
                          </div>
                        </Row>
                      );
                    }
                    return (
                      <div key={g.name} className="space-y-2">
                        <div className="flex items-baseline justify-between gap-3">
                          <Label className="text-sm font-medium">{g.label}</Label>
                          <span className="font-mono text-xs tabular-nums">{stageValueLabel(g, v)}</span>
                        </div>
                        <Slider
                          aria-label={g.label}
                          min={g.min}
                          max={g.max}
                          step={g.step}
                          value={[v]}
                          disabled={locked}
                          onValueChange={([n]) => setV(n)}
                        />
                        {g.help && <p className="text-xs text-muted-foreground">{g.help}</p>}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {(controls.bandwidths_mhz?.length ?? 0) > 0 && (
            <>
              <Separator />
              <Row
                label="Filter"
                help="Automatic follows the sample rate. A narrower filter keeps strong signals next to the band out."
              >
                <Select
                  value={draft.bandwidth_mhz !== undefined ? String(draft.bandwidth_mhz) : "auto"}
                  disabled={locked}
                  onValueChange={(v) =>
                    setDraft((d) => ({ ...d, bandwidth_mhz: v === "auto" ? undefined : Number(v) }))
                  }
                >
                  <SelectTrigger className="h-9 w-[180px]" aria-label="Filter">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Automatic</SelectItem>
                    {controls.bandwidths_mhz!.map((b) => (
                      <SelectItem key={b} value={String(b)}>
                        {formatMhz(b)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Row>
            </>
          )}

          {(controls.antennas?.length ?? 0) > 0 && (
            <>
              <Separator />
              <Row label="Antenna port" help="The input the antenna is connected to.">
                <Select
                  value={draft.antenna ?? "auto"}
                  disabled={locked}
                  onValueChange={(v) => setDraft((d) => ({ ...d, antenna: v === "auto" ? undefined : v }))}
                >
                  <SelectTrigger className="h-9 w-[180px]" aria-label="Antenna port">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Default ({controls.antennas![0]})</SelectItem>
                    {controls.antennas!.map((a) => (
                      <SelectItem key={a} value={a}>
                        {a}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Row>
            </>
          )}

          {(controls.notches?.length ?? 0) > 0 && (
            <>
              <Separator />
              {controls.notches!.map((n) => (
                <Row
                  key={n.key}
                  label={n.label}
                  help={
                    n.key === "dabnotch_ctrl"
                      ? "Cuts DAB radio (174-240 MHz) that can overload the radio near a transmitter."
                      : "Cuts FM broadcast (88-108 MHz) that can overload the radio near a transmitter."
                  }
                >
                  <Switch
                    aria-label={n.label}
                    checked={!!draft.notches?.[n.key]}
                    disabled={locked}
                    onCheckedChange={(on) =>
                      setDraft((d) => {
                        const notches = { ...(d.notches ?? {}) };
                        if (on) notches[n.key] = true;
                        else delete notches[n.key];
                        return { ...d, notches };
                      })
                    }
                  />
                </Row>
              ))}
            </>
          )}

          {controls.defaults_note && (
            <p className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground">{controls.defaults_note}</p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button
              variant="ghost"
              size="sm"
              className="gap-2"
              disabled={locked || same(draft, {})}
              onClick={() => setDraft({})}
            >
              <RotateCcw className="h-4 w-4" />
              All automatic
            </Button>
            <Button size="sm" className={cn("gap-2")} disabled={locked || !dirty} onClick={onSave}>
              {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save radio settings
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

