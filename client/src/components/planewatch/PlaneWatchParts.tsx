import type React from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  CircleDot,
  Crosshair,
  Download,
  ExternalLink,
  KeyRound,
  MapPin,
  Network,
  Settings2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { locationApi, type AppSources, type StationLocation } from "@/lib/api";
import { ATC_URL, apiKeyProblem, defaultSourcePort, isUat, sourcePortLabel, type SourceChoice } from "./planeWatchModel";

export function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-base font-semibold">{title}</h3>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Tile({
  selected,
  disabled,
  onSelect,
  children,
}: {
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      role="radio"
      aria-checked={selected}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      onClick={() => !disabled && onSelect()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === " " || e.key === "Enter")) {
          e.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "flex items-start gap-3 rounded-xl border p-4 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-primary bg-primary/5" : "border-border/70",
        disabled ? "cursor-default" : "cursor-pointer hover:border-primary/50",
      )}
    >
      {selected ? (
        <CircleDot className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
      ) : (
        <Circle className={cn("mt-0.5 h-4 w-4 shrink-0", disabled ? "text-muted-foreground/40" : "text-muted-foreground")} />
      )}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * Pick where the feeder's ADS-B (or AIS) comes from: an app on this device (xng
 * first), or a receiver elsewhere on the network. Apps that aren't ready say
 * what they need, with a button to install them or a link to their settings.
 */
export function SourcePicker({
  req,
  choice,
  onChange,
  onInstall,
  onNone,
}: {
  req: AppSources;
  choice: SourceChoice | null;
  onChange: (c: SourceChoice) => void;
  onInstall?: (appId: string) => void;
  /** Set for an input the app can do without: adds a "none" choice, picked while `choice` is null. */
  onNone?: () => void;
}) {
  const custom = choice?.kind === "custom" ? choice : null;
  // Two pickers can be on one page (ADS-B and UAT).
  const hostId = `source-${req.host_key}`;
  const portId = `source-${req.port_key}`;
  return (
    <div role="radiogroup" aria-label={req.label} className="grid gap-3">
      {onNone && (
        <Tile selected={!choice} onSelect={onNone}>
          <span className="font-medium">None</span>
          <p className="mt-1 text-sm text-muted-foreground">
            {isUat(req) ? "Feed 1090 MHz only. Right for everywhere outside the United States." : "Leave this out."}
          </p>
        </Tile>
      )}
      {req.candidates.map((c) => {
        const selected = choice?.kind === "app" && choice.appId === c.app_id;
        return (
          <Tile key={c.app_id} selected={selected} disabled={!c.ready} onSelect={() => onChange({ kind: "app", appId: c.app_id })}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("font-medium", !c.ready && "text-muted-foreground")}>{c.name}</span>
              {c.recommended && <Badge className="bg-primary/15 text-primary hover:bg-primary/15">Recommended</Badge>}
              {c.installed && c.ready && (
                <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Ready
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {c.note ?? `Serves ${req.kind === "sbs" ? "SBS" : req.kind === "nmea" ? "AIS" : isUat(req) ? "UAT" : "ADS-B"} on ${c.host}:${c.port}.`}
            </p>
            {c.action === "install" && onInstall && (
              <Button
                size="sm"
                variant={c.recommended ? "default" : "outline"}
                className="mt-3"
                onClick={(e) => {
                  e.stopPropagation();
                  onInstall(c.app_id);
                }}
              >
                <Download className="mr-1.5 h-3.5 w-3.5" /> Install {c.name}
              </Button>
            )}
            {c.action === "configure" && c.action_path && (
              <Button size="sm" variant="outline" className="mt-3" asChild onClick={(e) => e.stopPropagation()}>
                <Link href={c.action_path}>
                  <Settings2 className="mr-1.5 h-3.5 w-3.5" />{" "}
                  {c.action_path === "/apps" ? "Open My Apps" : `Open ${c.name} radios`}
                </Link>
              </Button>
            )}
          </Tile>
        );
      })}
      {req.allow_custom && (
        <Tile
          selected={!!custom}
          onSelect={() => !custom && onChange({ kind: "custom", host: "", port: defaultSourcePort(req) })}
        >
          <div className="flex items-center gap-2 font-medium">
            <Network className="h-4 w-4 text-muted-foreground" /> A receiver elsewhere on your network
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {req.kind === "sbs"
              ? "Any readsb, dump1090 or other SBS (BaseStation) output your device can reach."
              : req.kind === "nmea"
                ? "Any AIS receiver or decoder serving NMEA over TCP that your device can reach."
                : isUat(req)
                  ? "A dump978 your device can reach."
                  : "Any readsb, dump1090 or other Beast output your device can reach."}
          </p>
          {custom && (
            <div
              className={cn("mt-3 grid gap-3", req.port_key && "sm:grid-cols-[1fr_8rem]")}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="space-y-1.5">
                <Label htmlFor={hostId}>Address</Label>
                <Input
                  id={hostId}
                  value={custom.host}
                  placeholder="192.168.1.20"
                  autoComplete="off"
                  onChange={(e) => onChange({ ...custom, host: e.target.value })}
                />
              </div>
              {req.port_key && (
                <div className="space-y-1.5">
                  <Label htmlFor={portId}>{sourcePortLabel(req)}</Label>
                  <Input
                    id={portId}
                    value={custom.port}
                    inputMode="numeric"
                    placeholder={defaultSourcePort(req)}
                    onChange={(e) => onChange({ ...custom, port: e.target.value.replace(/[^0-9]/g, "") })}
                  />
                </div>
              )}
            </div>
          )}
        </Tile>
      )}
    </div>
  );
}

export function ApiKeyField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const problem = value.trim() ? apiKeyProblem(value) : null;
  return (
    <div className="max-w-xl space-y-2">
      <Label htmlFor="pw-api-key" className="flex items-center gap-1.5">
        <KeyRound className="h-3.5 w-3.5 text-muted-foreground" /> Plane.Watch API key
      </Label>
      <Input
        id="pw-api-key"
        type="password"
        value={value}
        onChange={(e) => onChange(e.target.value.trim())}
        placeholder="0a1b2c3d-1234-5678-9abc-0123456789ab"
        className="h-11 font-mono"
        autoComplete="off"
        spellCheck={false}
      />
      <p className={cn("text-xs", problem ? "text-destructive" : "text-muted-foreground")}>
        {problem ?? "Plane.Watch uses it to credit your feed to your account."}
      </p>
    </div>
  );
}

export function ApiKeyHelp() {
  return (
    <ol className="grid gap-3 text-sm sm:grid-cols-3">
      {[
        <>
          Sign in or sign up at{" "}
          <a href={ATC_URL} target="_blank" rel="noreferrer" className="text-primary hover:underline">
            atc.plane.watch <ExternalLink className="inline h-3 w-3" />
          </a>
          .
        </>,
        <>Open Feeders and choose New Feeder. Fill in your feeder's details.</>,
        <>Save it and copy the API key it shows.</>,
      ].map((text, i) => (
        <li key={i} className="flex gap-3 rounded-xl border border-border/70 p-4">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
            {i + 1}
          </span>
          <span className="text-muted-foreground">{text}</span>
        </li>
      ))}
    </ol>
  );
}

/** The station location as MLAT sees it, read from the manager. */
export function useStationLocation(enabled = true) {
  return useQuery<StationLocation>({
    queryKey: ["location"],
    queryFn: locationApi.get,
    enabled,
    retry: 1,
  });
}

export function locationSummary(loc: StationLocation | undefined): string {
  if (!loc) return "Checking the station location…";
  if (!loc.set || loc.latitude == null || loc.longitude == null) return "No location set yet.";
  const alt = loc.altitude_m ? `, ${loc.altitude_m} m above sea level` : ", no altitude";
  return `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}${alt}`;
}

/** Why MLAT can't be on now, or null. */
export function mlatProblem(
  mlat: boolean,
  loc: StationLocation | undefined,
  locFailed = false,
): string | null {
  if (!mlat) return null;
  if (!loc && locFailed) return "Couldn't read the station location. Retry, or turn MLAT off.";
  if (!loc) return "Checking the station location…";
  return loc.mlat.problems.length ? "Fix the location for MLAT, or turn MLAT off." : null;
}

export function MlatPanel({
  network = "Plane.Watch",
  mlat,
  onChange,
  loc,
  locFailed = false,
  onRetry,
  retrying = false,
}: {
  network?: string;
  mlat: boolean;
  onChange: (v: boolean) => void;
  loc: StationLocation | undefined;
  /** The location request failed and nothing is cached. */
  locFailed?: boolean;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const problems = loc?.mlat.problems ?? [];
  const feedersApprox = loc?.sharing.feeders === "approximate";
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-6 rounded-xl border border-border/70 bg-card p-5">
        <div className="flex gap-3">
          <Crosshair className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div>
            <Label htmlFor="pw-mlat" className="text-sm font-semibold">
              MLAT
            </Label>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Sends receiver timing so {network} can place aircraft that don't broadcast their position. Your
              antenna's exact position and altitude are sent to {network} for this.
            </p>
          </div>
        </div>
        <Switch id="pw-mlat" checked={mlat} onCheckedChange={onChange} />
      </div>
      <div
        className={cn(
          "flex items-start gap-3 rounded-xl border p-4 text-sm",
          mlat && problems.length ? "border-amber-500/40 bg-amber-500/5" : "border-border/70",
        )}
      >
        <MapPin
          className={cn(
            "mt-0.5 h-4 w-4 shrink-0",
            loc?.set ? (mlat && problems.length ? "text-amber-500" : "text-emerald-500") : "text-muted-foreground",
          )}
        />
        <div className="space-y-1">
          <div className="font-medium">Station location</div>
          <p className="text-muted-foreground">
            {!loc && locFailed ? "Couldn't read the station location." : locationSummary(loc)}
          </p>
          {!loc && locFailed && onRetry && (
            <Button variant="outline" size="sm" onClick={onRetry} disabled={retrying}>
              {retrying ? "Retrying…" : "Retry"}
            </Button>
          )}
          {mlat && problems.length > 0 && (
            <ul className="space-y-1 pt-1">
              {problems.map((p) => (
                <li key={p} className="flex gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          )}
          {!mlat && feedersApprox && (
            <p className="text-muted-foreground">{network} gets the approximate position you chose for feeders.</p>
          )}
          <p>
            <Link href="/settings#location" className="text-primary hover:underline">
              {loc?.set ? "Change the location" : "Set the location"} in Settings
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
