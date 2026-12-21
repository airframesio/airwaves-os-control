import { useMemo, useState } from "react";
import type React from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import AirbandChannels from "@/components/feed/AirbandChannels";
import AirframesAccountCard from "@/components/airframes/AirframesAccountCard";
import { AlertTriangle, CheckCircle2, CloudUpload, Hash, Headphones, MapPin, Plane, Radio as RadioIcon, Send, UserRound, Wind } from "lucide-react";
import { cn } from "@/lib/utils";
import RadioCard from "./RadioCard";
import SerialWizard from "@/components/radios/SerialWizard";
import { sharedSerials } from "@/lib/radioOrder";
import type { XngSetup } from "./useXngSetup";
import { DRONE_MODES, SDR_TYPE_LABELS, isUsable, modeInfo, planModes, radioFit } from "./xngModel";

import { USABLE_FRACTION, USB2_BUDGET_MBPS, radioCapture, usbMBps } from "@/lib/sdrCapabilities";

function Section({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">{title}</h3>
          {description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function ToggleRow({
  id,
  title,
  description,
  checked,
  onChange,
  icon: Icon,
  disabled,
}: {
  id: string;
  disabled?: boolean;
  title: string;
  description: React.ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="flex items-start justify-between gap-6 rounded-xl border border-border/70 bg-card p-5">
      <div className="flex items-start gap-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <Label htmlFor={id} className="text-sm font-semibold">
            {title}
          </Label>
          <div className="mt-1 max-w-xl text-sm text-muted-foreground">{description}</div>
        </div>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} className="mt-1" />
    </div>
  );
}

/**
 * What the chosen radios ask of the USB buses and the CPU, with a note when
 * it is more than the host is likely to keep up with.
 */
function ResourceNotes({ setup }: { setup: XngSetup }) {
  const load = useMemo(() => {
    const buses = new Map<string, { mbps: number; radios: string[] }>();
    let channels = 0;
    let modes = 0;
    for (const r of setup.active) {
      const p = setup.plans[r.id];
      if (!p) continue;
      const all = planModes(p);
      modes += all.length;
      // Plan modes on automatic: about four channels each.
      channels += all.reduce(
        (n, m) => n + (m.channels.length || (m.mode === "airband" ? 0 : modeInfo(m.mode)?.wideband ? 1 : 4)),
        0,
      );
      const fit = all.length > 1 ? radioFit(r, all) : null;
      const cap = radioCapture(r);
      // One mode runs near 2.4 MS/s (an RTL-SDR's usual rate); shared
      // captures as wide as their span needs.
      const rate = Math.min(cap.max_rate_msps, Math.max(fit ? fit.span / USABLE_FRACTION : 0, Math.min(2.4, cap.max_rate_msps)));
      const bus = (r.usb_port ?? r.usb ?? "?").split(/[-/ ]/)[0] || "?";
      const b = buses.get(bus) ?? { mbps: 0, radios: [] };
      b.mbps += usbMBps(r, rate);
      b.radios.push(r.name);
      buses.set(bus, b);
    }
    return { buses: Array.from(buses.entries()), channels, modes };
  }, [setup.active, setup.plans]);
  const host = setup.host;
  const notes: string[] = [];
  for (const [bus, b] of load.buses) {
    if (b.mbps > USB2_BUDGET_MBPS)
      notes.push(
        `USB bus ${bus} would carry about ${Math.round(b.mbps)} MB/s from ${b.radios.length} radios; a USB 2.0 controller moves about ${USB2_BUDGET_MBPS} MB/s. Move a radio to another port or controller, or run fewer wide captures.`,
      );
  }
  // xng plans about four channels per core per radio; past six per core
  // across the whole box, decoders start to fall behind.
  if (host && load.channels > host.cpus * 6)
    notes.push(
      `About ${load.channels} channels across ${load.modes} modes is a lot for ${host.cpus} CPU cores; decoders that fall behind miss messages. Drop a mode or use fewer channels.`,
    );
  if (host && host.memory_mb > 0 && host.memory_mb < 1024 && load.modes > 4)
    notes.push(`This device has ${host.memory_mb} MB of memory; ${load.modes} modes may not fit.`);
  if (host?.usbfs_memory_mb && host.usbfs_memory_mb < 64 && setup.active.length > 3)
    notes.push(
      `The kernel's USB buffer limit is ${host.usbfs_memory_mb} MB, which ${setup.active.length} radios outgrow. Restart the device to apply Airwaves OS's higher limit.`,
    );
  if (notes.length === 0) return null;
  return (
    <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm" data-resource-notes>
      {notes.map((n) => (
        <div key={n} className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span className="text-muted-foreground">{n}</span>
        </div>
      ))}
    </div>
  );
}

/** Step 1: every radio, who has it, and what xng should do with it. */
export function RadiosStep({ setup }: { setup: XngSetup }) {
  const { radios } = setup;
  // One radio's settings open at a time. The first setup opens the first
  // selected radio; once xng is set up they all start closed.
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const expandedId = open === undefined ? (setup.installed ? null : setup.active[0]?.id ?? null) : open;
  const ready = radios.filter(isUsable);
  const others = radios.filter((r) => !isUsable(r));
  const reclaimable = radios.filter((r) => r.usage.state === "reclaimable").length;
  const [serialsOpen, setSerialsOpen] = useState(false);
  const rtl = radios.filter((r) => r.device_type === "rtl_sdr");
  const shared = sharedSerials(rtl);
  const sharing = rtl.filter((r) => shared.has((r.serial ?? "").toLowerCase()));
  const canSetSerials = rtl.length > 0 && !setup.demo;
  const card = (r: (typeof radios)[number]) =>
    setup.plans[r.id] && (
      <RadioCard
        key={r.id}
        radio={r}
        plan={setup.plans[r.id]}
        onChange={(patch) => setup.setPlan(r.id, patch)}
        reclaimed={!!setup.reclaimed[r.id]}
        onReclaim={(take) => setup.setReclaim(r.id, take)}
        expanded={expandedId === r.id}
        onExpand={(v) => setOpen(v ? r.id : null)}
        sharedRadios={setup.sharedRadios}
      />
    );

  return (
    <Section
      title="Choose your radios"
      action={
        canSetSerials && (
          <Button variant="outline" size="sm" className="gap-2" onClick={() => setSerialsOpen(true)}>
            <Hash className="h-4 w-4" />
            Set serials
          </Button>
        )
      }
      description={
        <>
          xng decodes every radio in one app. Each radio gets a suggested mode that suits its hardware; change it to
          whatever your antenna is best at. A wide radio can also run modes whose channels sit close together, like
          ACARS and VDL2 on an Airspy R2.
          {reclaimable > 0 &&
            ` ${reclaimable === 1 ? "One radio belongs" : `${reclaimable} radios belong`} to an app that isn't using it; xng can take it over.`}
        </>
      }
    >
      {setup.radiosQuery.isLoading && !setup.demo ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          Looking for radios…
        </div>
      ) : radios.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <RadioIcon className="mx-auto h-8 w-8 text-muted-foreground/60" />
          <p className="mt-3 font-medium">No radios found</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Plug in an SDR and it shows up here within a few seconds.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {canSetSerials && sharing.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <div className="font-medium">
                    {sharing.length} radios share serial {sharing[0].serial || "none"}
                  </div>
                  <div className="text-muted-foreground">
                    Give each its own serial so it keeps its mode after a reboot or a replug.
                  </div>
                </div>
              </div>
              <Button size="sm" onClick={() => setSerialsOpen(true)}>
                Set serials
              </Button>
            </div>
          )}
          <ResourceNotes setup={setup} />
          {ready.map(card)}
          {setup.absent.length > 0 && (
            <div className="space-y-2 rounded-xl border border-dashed border-border/70 p-4">
              <p className="text-sm text-muted-foreground">
                Saved for radios that aren't plugged in. They pick these settings up again when they're back.
              </p>
              {setup.absent.map((a) => (
                <div key={a.key} className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-mono">
                    {a.key} · {a.mode}
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => setup.forget(a.key)}>
                    Forget
                  </Button>
                </div>
              ))}
            </div>
          )}
          {others.length > 0 && (
            <div className="space-y-4 pt-2">
              <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                In use elsewhere
              </div>
              {others.map(card)}
            </div>
          )}
        </div>
      )}
      {canSetSerials && (
        <SerialWizard
          open={serialsOpen}
          onOpenChange={setSerialsOpen}
          radios={radios}
          modes={Object.fromEntries(radios.map((r) => [r.id, setup.plans[r.id]?.mode ?? r.current?.mode ?? r.suggested_mode]))}
          onWritten={setup.renameRadios}
        />
      )}
    </Section>
  );
}

/** "ACARS", "ACARS and VDL2", "ACARS, VDL2 and AIS". */
export function listJoin(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Step 2: station ID, sharing and the optional account. */
export function StationStep({ setup }: { setup: XngSetup }) {
  const shared: string[] = [];
  const excluded: string[] = [];
  for (const id of setup.planned) {
    const mode = modeInfo(id);
    if (id === "airband") continue;
    const short = mode?.short ?? id;
    const allowed = mode?.destination === "airframes"
      || (setup.feedStdc && id === "std-c")
      || (setup.feedDrones && DRONE_MODES.some((mode) => mode === id));
    (setup.feed && allowed ? shared : excluded).push(short);
  }

  return (
    <div className="space-y-8">
      <Section
        title="Name your station"
        description="Leave this blank for local decoding. Sharing messages requires an ID. xng adds the mode to it, so XX-KSEA is sent as XX-KSEA-ACARS, XX-KSEA-VDL2 and so on."
      >
        <div className="max-w-md space-y-2">
          <Label htmlFor="xng-station-id">Station ID</Label>
          <Input
            id="xng-station-id"
            value={setup.stationId}
            onChange={(e) => setup.setStationId(e.target.value)}
            placeholder="XX-KSEA"
            className="h-11 font-mono text-base"
            autoComplete="off"
          />
          <p className={cn("text-xs", setup.stationProblem && setup.stationId ? "text-destructive" : "text-muted-foreground")}>
            {setup.stationProblem && setup.stationId
              ? setup.stationProblem
              : "Your initials and the nearest airport work well. Letters, digits, - and _."}
          </p>
        </div>
        {setup.stationSuggestions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">From your account:</span>
            {setup.stationSuggestions.slice(0, 6).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setup.setStationId(s)}
                className={cn(
                  "rounded-full border px-3 py-1 font-mono text-sm transition-colors",
                  setup.stationId === s
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border/70 text-muted-foreground hover:text-foreground",
                )}
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </Section>

      <Section title="Sharing">
        <ToggleRow
          id="xng-feed"
          icon={Send}
          title="Share decoded messages with Airframes"
          checked={setup.feed}
          onChange={setup.setFeed}
          description={
            <>
              {shared.length ? `Selected for Airframes uploads — ${listJoin(shared)}. ` : "No message modes selected for upload. "}
              {excluded.length > 0 && `Excluded from Airframes messages — ${listJoin(excluded)}. `}
              Saved modes also apply when a radio returns. Audio and other networks have separate switches.
            </>
          }
        />
        {setup.planned.includes("airband") && (
          <p className="text-sm">ATC audio · {setup.atcFeed ? (setup.signedIn ? "Enabled" : "Enabled after sign-in") : "Off"}</p>
        )}
        {setup.planned.includes("sonde") && (
          <p className="text-sm">SondeHub · {setup.sondehub ? "Enabled" : "Off"} · APRS-IS · {setup.aprs ? "Enabled" : "Off"}</p>
        )}
        {setup.sharing && <p className="text-sm">Station location · Airframes {setup.sharing.airframes} · Other networks {setup.sharing.feeders}</p>}
        {setup.planned.includes("std-c") && (
          <ToggleRow
            id="xng-feed-stdc"
            icon={Send}
            title="Share Inmarsat STD-C messages"
            description="Allow maritime STD-C messages when the Airframes gateway accepts them. Requires message sharing."
            checked={setup.feed && setup.feedStdc}
            disabled={!setup.feed || !setup.settingsReady}
            onChange={setup.setFeedStdc}
          />
        )}
        {setup.planned.some((id) => DRONE_MODES.some((mode) => mode === id)) && (
          <ToggleRow
            id="xng-feed-drones"
            icon={Plane}
            title="Share drones with Airframes"
            checked={setup.feedDrones && setup.feed}
            onChange={setup.setFeedDrones}
            disabled={!setup.feed || !setup.settingsReady}
            description={
              setup.feed
                ? "Send the drones xng finds (Remote ID, DJI DroneID, drone links, FPV video) to Airframes. xng sends them as soon as Airframes takes drone reports, with no update needed. Off keeps them on this device and in xng's Drones view."
                : "Turn on message sharing first. Drones stay on this device."
            }
          />
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex items-start gap-3 rounded-xl border border-border/70 p-4">
            <MapPin className={cn("mt-0.5 h-4 w-4 shrink-0", setup.location ? "text-emerald-500" : "text-amber-500")} />
            <div className="text-sm">
              <div className="font-medium">{setup.location ? "Location set" : "No location yet"}</div>
              <p className="mt-0.5 text-muted-foreground">
                {setup.location ? (
                  <>
                    {setup.location.lat.toFixed(3)}, {setup.location.lon.toFixed(3)}. Positions and nearby ATC channels
                    use it. <Link href="/settings#location" className="text-primary hover:underline">Change it or what is shared</Link>.
                  </>
                ) : (
                  <>
                    Set it in <Link href="/settings#location" className="text-primary hover:underline">Settings</Link> for
                    ADS-B positions and nearby ATC channels.
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-xl border border-border/70 p-4">
            <UserRound className={cn("mt-0.5 h-4 w-4 shrink-0", setup.signedIn ? "text-emerald-500" : "text-muted-foreground")} />
            <div className="text-sm">
              <div className="font-medium">
                {setup.signedIn ? `Signed in${setup.accountName ? ` as ${setup.accountName}` : ""}` : "Not signed in"}
              </div>
              <p className="mt-0.5 text-muted-foreground">
                {setup.signedIn
                  ? "You are signed in to Airframes."
                  : "Optional. Message sharing only needs the station ID."}
              </p>
            </div>
          </div>
        </div>
      </Section>
    </div>
  );
}

/** Step 3 (when a radio is on airband): ATC channels and streaming. */
export function AtcStep({ setup }: { setup: XngSetup }) {
  return (
    <div className="space-y-8">
      <Section
        title="Pick ATC channels"
        description={
          setup.airbandRadios.length > 1
            ? `Choose the tower, approach and other channels near you. They are shared out across your ${setup.airbandRadios.length} airband radios; each hears a slice of the band (${setup.airbandRadios.map((r) => `${r.name} ${r.spanMhz.toFixed(1)} MHz`).join(", ")}).`
            : `Choose the tower, approach and other channels near you. ${setup.airbandRadios[0]?.name ?? "This radio"} hears channels within ${(setup.airbandRadios[0]?.spanMhz ?? 2).toFixed(1)} MHz of each other; set more radios to airband to cover more of the band.`
        }
      >
        <AirbandChannels
          value={setup.channels}
          onChange={setup.setChannels}
          location={setup.location}
          radios={setup.airbandRadios}
        />
      </Section>
      <Section title="Listening and streaming">
        <div className="max-w-md space-y-2">
          <Label htmlFor="xng-atc-name">Station name shown to listeners</Label>
          <Input
            id="xng-atc-name"
            value={setup.atcName}
            onChange={(e) => setup.setAtcName(e.target.value)}
            placeholder={setup.deviceName || "My station"}
            className="h-11"
          />
        </div>
        <ToggleRow
          id="xng-atc-feed"
          icon={Headphones}
          title="Stream to atc.airframes.io"
          checked={setup.atcFeed}
          onChange={setup.setAtcFeed}
          description={
            setup.signedIn
              ? "Listeners hear these channels live under your station name."
              : "Streaming starts once this device is signed in to Airframes. You can sign in below or later."
          }
        />
        {setup.atcFeed && !setup.signedIn && !setup.demo && <AirframesAccountCard />}
        <ToggleRow
          id="xng-transcribe"
          icon={RadioIcon}
          title="Transcribe on this device"
          checked={setup.transcribe}
          onChange={setup.setTranscribe}
          description="Text for each transmission from an ATC-tuned speech model. A 137 MB download on first use; 64-bit devices only."
        />
      </Section>
    </div>
  );
}

/** When a radio decodes radiosondes: SondeHub and APRS uploads, and the
 * sonde page. Both uploads are off until turned on. */
export function SondeStep({ setup }: { setup: XngSetup }) {
  // xng's dashboard is published on port 8090 (catalog `xng-sondes`).
  const sondePage = setup.webUiLive ? `${window.location.protocol}//${window.location.hostname}:8090/sondes` : null;
  return (
    <div className="space-y-8">
      <Section
        title="Radiosondes"
        description={
          <>
            xng keeps every balloon it hears: the track, launch, burst and landing, a landing prediction that works
            without internet, Skew-T soundings and a history you can export.
            {sondePage && (
              <>
                {" "}
                <a href={sondePage} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">
                  Open the radiosonde page
                </a>
                .
              </>
            )}
          </>
        }
      >
        <div className="max-w-md space-y-2">
          <Label htmlFor="xng-sonde-callsign">Callsign or station name</Label>
          <Input
            id="xng-sonde-callsign"
            value={setup.sondeCallsign}
            onChange={(e) => setup.setSondeCallsign(e.target.value)}
            placeholder="KE7ABC"
            className="h-11 font-mono uppercase"
            autoCapitalize="characters"
            spellCheck={false}
          />
          <p className="text-xs text-muted-foreground">Shown on the SondeHub map next to your uploads.</p>
        </div>
        <ToggleRow
          id="xng-sondehub"
          icon={CloudUpload}
          title="Upload to SondeHub"
          checked={setup.sondehub}
          onChange={setup.setSondehub}
          description="Shares decoded sondes and your station (at the precision set for feeder networks) with the SondeHub tracker, and shows SondeHub's landing predictions next to xng's."
        />
        {setup.sondehub && (
          <div className="max-w-md space-y-2 pl-1">
            <Label htmlFor="xng-sondehub-email">Contact e-mail (optional)</Label>
            <Input
              id="xng-sondehub-email"
              type="email"
              value={setup.sondehubEmail}
              onChange={(e) => setup.setSondehubEmail(e.target.value)}
              placeholder="you@example.com"
              className="h-11"
            />
            <p className="text-xs text-muted-foreground">Only SondeHub admins see it, if your uploads need a fix.</p>
          </div>
        )}
        <ToggleRow
          id="xng-aprs"
          icon={Wind}
          title="Send to APRS-IS"
          checked={setup.aprs}
          onChange={setup.setAprs}
          description="Each sonde in the air as an APRS object every 30 seconds, plus a beacon for your station. Needs an amateur radio callsign."
        />
        {setup.aprs && (
          <div className="max-w-md space-y-2 pl-1">
            <Label htmlFor="xng-aprs-callsign">APRS callsign with SSID</Label>
            <Input
              id="xng-aprs-callsign"
              value={setup.aprsCallsign}
              onChange={(e) => setup.setAprsCallsign(e.target.value)}
              placeholder={setup.sondeCallsign ? `${setup.sondeCallsign.toUpperCase()}-11` : "KE7ABC-11"}
              className="h-11 font-mono uppercase"
              spellCheck={false}
            />
          </div>
        )}
        {setup.sondeProblem && (
          <p className="flex items-center gap-2 text-sm text-amber-600 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4" />
            {setup.sondeProblem}
          </p>
        )}
      </Section>
    </div>
  );
}

function airbandSummary(share: { mhz: string }[]): string {
  if (share.length === 0) return "No ATC channels";
  const mhz = share.map((c) => Number(c.mhz));
  const range = share.length > 1 ? `, ${Math.min(...mhz).toFixed(3)} to ${Math.max(...mhz).toFixed(3)} MHz` : `, ${mhz[0].toFixed(3)} MHz`;
  return `${share.length} ATC channel${share.length === 1 ? "" : "s"}${range}`;
}

/** Last step: everything at a glance. */
export function ReviewStep({ setup }: { setup: XngSetup }) {
  const taken = setup.active.filter((r) => r.usage.state === "reclaimable");
  return (
    <div className="space-y-8">
      <Section title="Ready to install" description="Check the plan. You can change any of it later on the Feed Airframes page.">
        <div className="divide-y divide-border/60 rounded-xl border border-border/70">
          {setup.active.map((r) => {
            const p = setup.plans[r.id];
            const m = modeInfo(p.mode);
            return (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <div className="font-medium">{r.name}</div>
                  <div className="text-sm text-muted-foreground">
                    {SDR_TYPE_LABELS[r.device_type] ?? r.device_type}
                    {r.serial ? ` · ${r.serial}` : ""}
                  </div>
                </div>
                <div className="text-right text-sm">
                  <div className="font-medium">
                    {[m?.label ?? p.mode, ...p.extra.map((e) => modeInfo(e.mode)?.short ?? e.mode)].join(" + ")}
                  </div>
                  <div className="text-muted-foreground">
                    {p.mode === "airband"
                      ? airbandSummary(setup.airbandShares[r.id] ?? [])
                      : m?.wideband
                        ? m.band
                        : p.channels.length
                          ? `${p.channels.length} channel${p.channels.length === 1 ? "" : "s"}`
                          : "Automatic channels"}
                    {" · "}
                    {p.gain == null ? "automatic gain" : `${p.gain.toFixed(1)} dB`}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <dl className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-border/70 p-4">
            <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Station</dt>
            <dd className="mt-1 font-mono text-base">{setup.env.XNG_STATION_ID || "Not set"}</dd>
          </div>
          <div className="rounded-xl border border-border/70 p-4">
            <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Airframes messages</dt>
            <dd className="mt-1 text-base">{setup.feed ? "Enabled" : "Off"}</dd>
          </div>
          <div className="rounded-xl border border-border/70 p-4">
            <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">ATC audio</dt>
            <dd className="mt-1 text-base">
              {!setup.airband ? "Off" : setup.atcFeed ? (setup.signedIn ? "Enabled" : "After sign-in") : "Local only"}
            </dd>
          </div>
        </dl>
        {taken.length > 0 && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <div>
              {taken.map((r) => (
                <p key={r.id}>
                  <span className="font-medium">{r.usage.app_name || r.usage.app_id}</span> gives {r.name}
                  {r.serial ? ` (${r.serial})` : ""} to xng
                  {r.usage.reason === "idle" ? " and is stopped." : "."}
                </p>
              ))}
              <p className="mt-1 text-muted-foreground">
                {taken.length === 1
                  ? "It stays installed; choose a new radio in its settings to run it again."
                  : "They stay installed; choose a new radio in their settings to run them again."}
              </p>
            </div>
          </div>
        )}
        {!setup.location && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CheckCircle2 className="h-4 w-4" /> Tip: set your location in Settings for positions on the map.
          </p>
        )}
      </Section>
    </div>
  );
}
