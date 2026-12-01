import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Check, ChevronDown, Loader2, LocateFixed, MapPin, Radio as RadioIcon, Search, Send, Sparkles, X } from "lucide-react";
import { airframesApi, locationApi, type AtcFrequency } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { type AirbandRoom, MAX_CHANNELS_PER_RADIO, MAX_SPAN_MHZ, allocateAirband, roomFits, roomSpan, spanOf } from "./airbandAllocation";

/** An airband radio as this page needs it: its span in MHz (airbandSpanMhz). */
export interface AirbandRadio {
  id: string;
  name: string;
  spanMhz: number;
  /**
   * When the radio also runs other modes: whether airband channels from
   * `lo` to `hi` MHz still fit its capture beside them.
   */
  fits?: (lo: number, hi: number) => boolean;
}

/** One airband channel as xng gets it: MHz with three decimals, and a label. */
export interface AirbandChannel {
  mhz: string;
  label: string;
}

export { MAX_SPAN_MHZ };

const SERVICE_NAMES: Record<string, string> = {
  TWR: "Tower",
  APP: "Approach",
  DEP: "Departure",
  CTR: "Center",
  GND: "Ground",
  CLD: "Clearance",
  RAMP: "Ramp",
  ATIS: "ATIS",
  AWOS: "AWOS",
  CTAF: "CTAF",
  UNICOM: "Unicom",
  AFIS: "AFIS",
  FSS: "Radio",
};

/** Services worth listening to first when picking automatically. */
const SERVICE_WEIGHT: Record<string, number> = {
  TWR: 10,
  APP: 9,
  DEP: 8,
  CTR: 6,
  GND: 4,
  CLD: 4,
  CTAF: 3,
  UNICOM: 2,
  AFIS: 2,
  ATIS: 1,
  AWOS: 1,
};

const SHOWN_SERVICES = "TWR,APP,DEP,CTR,GND,CLD,CTAF,UNICOM,AFIS,ATIS";

export function parseChannels(raw: string): AirbandChannel[] {
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((item) => {
      const [f, ...rest] = item.split("=");
      const n = Number(f);
      return { mhz: Number.isFinite(n) ? n.toFixed(3) : f.trim(), label: rest.join("=").trim() };
    });
}

export function serializeChannels(channels: AirbandChannel[]): string {
  return channels
    .map((c) => (c.label.trim() ? `${c.mhz}=${cleanLabel(c.label)}` : c.mhz))
    .join(", ");
}

/** Labels travel in a comma-separated list, so they cannot hold commas. */
function cleanLabel(label: string): string {
  return label.replace(/[,\n\r]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

function labelFor(f: AtcFrequency): string {
  const service = SERVICE_NAMES[f.service] ?? f.service;
  if (f.facility.type === "airport") return `${f.facility.ident} ${service}`;
  return cleanLabel(f.callsign || f.name || `${f.facility.ident} ${service}`);
}

const chMhz = (c: AirbandChannel) => Number(c.mhz);

/** Share the channels out across radios hearing `spans` MHz each (manager rule). */
export function allocateChannels(channels: AirbandChannel[], spans: AirbandRoom[]) {
  return allocateAirband(channels, spans.length ? spans : [MAX_SPAN_MHZ], chMhz);
}

const fmtMhz = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

/** Why `mhz` cannot join `channels` on radios hearing `spans` MHz, or null when it can. */
function rejectReason(mhz: number, channels: AirbandChannel[], spans: AirbandRoom[]): string | null {
  if (!Number.isFinite(mhz)) return "Enter the frequency in MHz, like 120.500.";
  if (mhz < 108 || mhz > 400) return "Airband is 108 to 400 MHz.";
  if (channels.some((c) => Number(c.mhz) === Number(mhz.toFixed(3)))) return "Already in the list.";
  const n = Math.max(1, spans.length);
  if (channels.length >= MAX_CHANNELS_PER_RADIO * n)
    return n === 1
      ? `One radio handles up to ${MAX_CHANNELS_PER_RADIO} channels.`
      : `${n} radios handle up to ${MAX_CHANNELS_PER_RADIO * n} channels.`;
  const next = allocateChannels([...channels, { mhz: mhz.toFixed(3), label: "" }], spans);
  // Only refuse when the channels no longer fit; too few channels for the
  // radios is fine while the list is being built.
  if (next.needed > n) {
    if (n === 1) {
      const lo = Math.min(...channels.map(chMhz));
      const hi = Math.max(...channels.map(chMhz));
      return `Out of range for this radio: the list covers ${lo.toFixed(3)} to ${hi.toFixed(3)} MHz and this radio hears ${fmtMhz(roomSpan(spans[0] ?? MAX_SPAN_MHZ))} MHz. Set another radio to airband to add it.`;
    }
    return `Needs another radio: these channels would need ${next.needed} radios and ${n} are set to airband.`;
  }
  return null;
}

/**
 * The best set of channels one radio can hear: the window with the most
 * useful nearby services (tower and approach first, closer is better).
 */
export function pickBest(freqs: AtcFrequency[], spanMhz = MAX_SPAN_MHZ): AtcFrequency[] {
  return pickMany(freqs, [spanMhz]);
}

const pickScore = (f: AtcFrequency) =>
  (SERVICE_WEIGHT[f.service] ?? 0.5) * Math.exp(-(f.distanceKm ?? 0) / 120);

/** Channels Pick for me can use: streamable VHF, one entry per frequency. */
function pickable(freqs: AtcFrequency[]): AtcFrequency[] {
  const best = new Map<string, AtcFrequency>();
  for (const f of freqs) {
    if (!f.streamable || f.band !== "VHF") continue;
    const k = f.frequencyMhz.toFixed(3);
    const had = best.get(k);
    if (!had || pickScore(f) > pickScore(had)) best.set(k, f);
  }
  return Array.from(best.values()).sort((a, b) => a.frequencyMhz - b.frequencyMhz);
}

/**
 * Every window a radio of `span` MHz can hear (filled up to
 * MAX_CHANNELS_PER_RADIO with the most useful), best first: tower and
 * approach before the rest, closer before farther.
 */
function windows(pool: AtcFrequency[], span: number): AtcFrequency[][] {
  const out: { chosen: AtcFrequency[]; total: number }[] = [];
  for (let i = 0; i < pool.length; i++) {
    const lo = pool[i].frequencyMhz;
    const chosen = pool
      .filter((f) => f.frequencyMhz >= lo && f.frequencyMhz - lo <= span + 1e-9)
      .sort((a, b) => pickScore(b) - pickScore(a))
      .slice(0, MAX_CHANNELS_PER_RADIO);
    out.push({ chosen, total: chosen.reduce((sum, f) => sum + pickScore(f), 0) });
  }
  return out.sort((a, b) => b.total - a.total).map((w) => w.chosen);
}

/**
 * The best channels for airband radios with room `spans` each: the widest radio
 * takes the best window it can hear, then the next radio the best window of
 * what is left that still fits (like xng's `atc setup`), so no channel
 * repeats and every radio is filled. A window that would no longer fit
 * beside the earlier ones is skipped, not the end.
 */
export function pickMany(freqs: AtcFrequency[], spans: AirbandRoom[]): AtcFrequency[] {
  const all = spans.length ? spans : [MAX_SPAN_MHZ];
  const n = all.length;
  const order = [...all].sort((a, b) => roomSpan(b) - roomSpan(a));
  let pool = pickable(freqs);
  let chosen: AtcFrequency[] = [];
  for (const room of order) {
    if (!pool.length) break;
    // A radio that also runs other modes takes a window beside them.
    const fit = windows(pool, roomSpan(room)).find(
      (w) =>
        roomFits(room, Math.min(...w.map((f) => f.frequencyMhz)), Math.max(...w.map((f) => f.frequencyMhz))) &&
        allocateAirband([...chosen, ...w], all, (f) => f.frequencyMhz).needed <= n,
    );
    if (!fit) continue;
    chosen = [...chosen, ...fit];
    const taken = new Set(fit.map((f) => f.frequencyMhz.toFixed(3)));
    pool = pool.filter((f) => !taken.has(f.frequencyMhz.toFixed(3)));
  }
  // Then top up: any channel left that still fits once the radios regroup.
  for (const f of [...pool].sort((a, b) => pickScore(b) - pickScore(a))) {
    if (allocateAirband([...chosen, f], all, (c) => c.frequencyMhz).needed <= n) chosen = [...chosen, f];
  }
  return chosen.sort((a, b) => a.frequencyMhz - b.frequencyMhz);
}

/**
 * What Pick for me left out because the airband radios are full: the
 * channels not picked, best first, and how many more airband radios (of
 * RTL-SDR width) would hear them all.
 */
export function leftOver(freqs: AtcFrequency[], picked: AtcFrequency[], spans: AirbandRoom[]) {
  const all = spans.length ? spans : [MAX_SPAN_MHZ];
  const taken = new Set(picked.map((f) => f.frequencyMhz.toFixed(3)));
  const rest = pickable(freqs).filter((f) => !taken.has(f.frequencyMhz.toFixed(3)));
  const needed = allocateAirband([...picked, ...rest], all, (f) => f.frequencyMhz).needed;
  return {
    channels: rest.sort((a, b) => pickScore(b) - pickScore(a)),
    moreRadios: Math.max(0, needed - all.length),
  };
}

interface Props {
  value: AirbandChannel[];
  onChange: (channels: AirbandChannel[]) => void;
  /** The station position from Settings, when set. */
  location: { lat: number; lon: number } | null;
  /** The radios set to airband, in the order the channels are shared out. */
  radios?: AirbandRadio[];
}

type GeoState = "idle" | "asking" | "denied" | "failed";

/**
 * This browser's position, as a fallback when the device has no location.
 * Browsers only offer it on secure pages (HTTPS or localhost). It is used
 * for the frequency search only and never saved.
 */
function useBrowserLocation(wanted: boolean) {
  const available =
    typeof window !== "undefined" && window.isSecureContext && typeof navigator !== "undefined" && "geolocation" in navigator;
  const [position, setPosition] = useState<{ lat: number; lon: number } | null>(null);
  const [state, setState] = useState<GeoState>("idle");

  const ask = () => {
    if (!available) return;
    setState("asking");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPosition({ lat: p.coords.latitude, lon: p.coords.longitude });
        setState("idle");
      },
      (e) => setState(e.code === e.PERMISSION_DENIED ? "denied" : "failed"),
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 10 * 60_000 },
    );
  };

  // Ask without a click only when the browser already allowed it.
  useEffect(() => {
    if (!wanted || !available || position || !navigator.permissions?.query) return;
    let live = true;
    navigator.permissions
      .query({ name: "geolocation" as PermissionName })
      .then((p) => {
        if (live && p.state === "granted") ask();
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, available]);

  return { available, position, state, ask };
}

/** Services a hand-added channel can be, in the order offered. */
const MANUAL_SERVICES = ["TWR", "APP", "DEP", "CTR", "GND", "CLD", "CTAF", "UNICOM", "ATIS", "AWOS"];

export default function AirbandChannels({ value, onChange, location: deviceLocation, radios = [] }: Props) {
  const browser = useBrowserLocation(!deviceLocation);
  // Last resort: the device's rough position from its internet address
  // (city level), for plain-http pages where the browser can't help.
  const detected = useQuery({
    queryKey: ["location", "detect"],
    queryFn: locationApi.detect,
    enabled: !deviceLocation && !browser.position,
    staleTime: 60 * 60_000,
    retry: false,
  });
  const approx =
    detected.data && Number.isFinite(detected.data.latitude) && (detected.data.latitude !== 0 || detected.data.longitude !== 0)
      ? { lat: detected.data.latitude, lon: detected.data.longitude }
      : null;
  const location = deviceLocation ?? browser.position ?? approx;
  const locationSource = deviceLocation ? "device" : browser.position ? "browser" : approx ? "approx" : null;
  const approxPlace = [detected.data?.city, detected.data?.region].filter(Boolean).join(", ");
  const radioCount = Math.max(1, radios.length);
  const spans = useMemo(() => (radios.length ? radios.map((r) => r.spanMhz) : [MAX_SPAN_MHZ]), [radios]);
  const sameSpan = spans.every((x) => x === spans[0]);
  // What allocation uses: a radio that also runs other modes only takes
  // channels that fit beside them.
  const rooms = useMemo<AirbandRoom[]>(
    () => (radios.length ? radios.map((r) => (r.fits ? { span: r.spanMhz, fits: r.fits } : r.spanMhz)) : [MAX_SPAN_MHZ]),
    [radios],
  );
  const { toast } = useToast();
  const [manualOpen, setManualOpen] = useState(false);
  const [freqInput, setFreqInput] = useState("");
  const [serviceInput, setServiceInput] = useState("");
  const [facilityInput, setFacilityInput] = useState("");
  const [reporting, setReporting] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [radius, setRadius] = useState("40");
  const [airport, setAirport] = useState("");
  const [airportQuery, setAirportQuery] = useState("");

  const params = useMemo<Record<string, string> | null>(() => {
    const base = { service: SHOWN_SERVICES, band: "VHF", limit: "300" };
    if (airportQuery) return { ...base, facility_id: `airport:${airportQuery}` };
    if (location) return { ...base, near: `${location.lat.toFixed(4)},${location.lon.toFixed(4)}`, radius_nm: radius };
    return null;
  }, [airportQuery, location, radius]);

  const nearby = useQuery({
    queryKey: ["atc-frequencies", params],
    queryFn: () => airframesApi.atcFrequencies(params!),
    enabled: !!params,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const groups = useMemo(() => {
    const byFacility = new Map<string, AtcFrequency[]>();
    for (const f of nearby.data?.data ?? []) {
      const list = byFacility.get(f.facilityId) ?? [];
      list.push(f);
      byFacility.set(f.facilityId, list);
    }
    return Array.from(byFacility.values())
      .map((list) => list.sort((a, b) => (SERVICE_WEIGHT[b.service] ?? 0) - (SERVICE_WEIGHT[a.service] ?? 0) || a.frequencyMhz - b.frequencyMhz))
      .sort((a, b) => (a[0].distanceKm ?? 0) - (b[0].distanceKm ?? 0))
      .slice(0, 12);
  }, [nearby.data]);

  const selected = new Set(value.map((c) => Number(c.mhz).toFixed(3)));
  // The listed airports' channels the airband radios can't also hear.
  const missing = useMemo(() => {
    if (!value.length) return null;
    const listed = groups.flat();
    const picked = pickable(listed).filter((f) => selected.has(f.frequencyMhz.toFixed(3)));
    const extra = value
      .filter((c) => !picked.some((f) => f.frequencyMhz.toFixed(3) === Number(c.mhz).toFixed(3)))
      .map((c) => ({ frequencyMhz: Number(c.mhz), streamable: true, band: "VHF", service: "", distanceKm: 0 }) as AtcFrequency);
    const left = leftOver(listed, [...picked, ...extra], rooms);
    return left.moreRadios > 0 ? left : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, value, rooms]);
  const allocation = useMemo(() => allocateChannels(value, rooms), [value, rooms]);

  const add = (mhz: number, label: string) => {
    if (rejectReason(mhz, value, rooms)) return;
    onChange(
      [...value, { mhz: mhz.toFixed(3), label: cleanLabel(label) }].sort((a, b) => Number(a.mhz) - Number(b.mhz)),
    );
  };
  const remove = (mhz: string) => onChange(value.filter((c) => c.mhz !== mhz));
  const toggle = (f: AtcFrequency) => {
    const k = f.frequencyMhz.toFixed(3);
    if (selected.has(k)) remove(k);
    else add(f.frequencyMhz, labelFor(f));
  };

  // Hand-added channels must be reported to Airframes so the directory can
  // be updated. A channel the directory already has nearby is added from the
  // directory instead.
  const manualMhz = Number(freqInput.trim());
  const manualProblem = freqInput.trim() ? rejectReason(manualMhz, value, rooms) : null;
  const facility = facilityInput.trim().toUpperCase();
  const manualReady = !!freqInput.trim() && !manualProblem && !!serviceInput && /^[A-Z0-9]{3,4}$/.test(facility);
  const addManual = async () => {
    if (!manualReady || reporting) return;
    const label = `${facility} ${SERVICE_NAMES[serviceInput] ?? serviceInput}`;
    setReporting(true);
    setReportError(null);
    try {
      const result = await airframesApi.reportFrequency({
        frequency_mhz: Number(manualMhz.toFixed(3)),
        label,
        service: serviceInput,
        facility,
        // Only the device's own position: the browser's or the IP-based
        // one is for searching the directory and never leaves this page.
        ...(deviceLocation ? { lat: deviceLocation.lat, lon: deviceLocation.lon } : {}),
      });
      const known = result.status === "known" ? result.known[0] : undefined;
      add(manualMhz, known?.name ? cleanLabel(known.name) : label);
      toast(
        known
          ? { title: "Already in the directory", description: `Added ${manualMhz.toFixed(3)} as ${known.name ?? known.facilityId}.` }
          : { title: "Thanks, we'll take a look", description: `${manualMhz.toFixed(3)} MHz was sent to Airframes to add to the directory.` },
      );
      setFreqInput("");
      setServiceInput("");
      setFacilityInput("");
      setManualOpen(false);
    } catch (e) {
      setReportError(
        `Couldn't send it to Airframes, so it wasn't added. ${e instanceof Error ? e.message : ""}`.trim(),
      );
    } finally {
      setReporting(false);
    }
  };

  const autoPick = () => {
    const best = pickMany(nearby.data?.data ?? [], rooms);
    if (best.length) onChange(best.map((f) => ({ mhz: f.frequencyMhz.toFixed(3), label: labelFor(f) })));
  };

  return (
    <div className="space-y-6">
      {/* Chosen channels, per radio */}
      {value.length === 0 ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <Label>{radioCount > 1 ? `Channels for ${radioCount} radios` : "Channels this radio listens to"}</Label>
            <span className="text-xs text-muted-foreground" data-testid="span-label">
              {radioCount > 1
                ? sameSpan
                  ? `Each radio hears channels within ${fmtMhz(spans[0])} MHz of each other`
                  : `Each radio hears channels within its own span (${spans.map(fmtMhz).join(", ")} MHz)`
                : `Pick channels within ${fmtMhz(spans[0])} MHz of each other`}
            </span>
          </div>
          <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
            No channels yet. Pick them from the directory below
            {radioCount > 1 ? "; they are shared out across the radios automatically." : "."}
          </p>
        </div>
      ) : (
        <div className={cn("grid gap-4", radioCount > 1 && "lg:grid-cols-2")}>
          {Array.from({ length: Math.max(radioCount, allocation.groups.length) }, (_, i) => {
            const group = allocation.groups[i] ?? [];
            const radio = radios[i];
            const mhz = group.map(chMhz);
            const used = spanOf(mhz);
            const over = i >= radioCount;
            const span = over ? MAX_SPAN_MHZ : spans[i] ?? MAX_SPAN_MHZ;
            return (
              <div key={radio?.id ?? `extra-${i}`} className="space-y-2" data-testid="radio-channels">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <Label className="flex items-center gap-1.5">
                    {radioCount > 1 && <RadioIcon className="h-3.5 w-3.5 text-muted-foreground" />}
                    {over ? "Needs another radio" : radioCount > 1 ? radio?.name ?? `Radio ${i + 1}` : "Channels this radio listens to"}
                  </Label>
                  <span className={cn("text-xs", over ? "text-destructive" : "text-muted-foreground")} data-testid="span-label">
                    {group.length
                      ? `${Math.min(...mhz).toFixed(3)} to ${Math.max(...mhz).toFixed(3)} MHz · ${used.toFixed(2)} of ${fmtMhz(span)} MHz used`
                      : "No channels"}
                  </span>
                </div>
                <Progress value={Math.min(100, (used / span) * 100)} className={cn("h-1.5", over && "[&>div]:bg-destructive")} />
                {group.length === 0 ? (
                  <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">
                    Nothing left for this radio. Add channels, or use it for another mode.
                  </p>
                ) : (
                  <ul className={cn("divide-y rounded-md border", over && "border-destructive/50")}>
                    {group.map((c) => (
                      <li key={c.mhz} className="flex items-center gap-3 px-3 py-2">
                        <span className="w-20 shrink-0 font-mono text-sm">{c.mhz}</span>
                        <span className="min-w-0 flex-1 truncate text-sm">
                          {c.label || <span className="text-muted-foreground">Unnamed</span>}
                        </span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 shrink-0"
                          aria-label={`Remove ${c.mhz} MHz`}
                          onClick={() => remove(c.mhz)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
      {allocation.problem && value.length > 0 && (
        <p className="text-sm text-destructive" data-testid="allocation-problem">
          {allocation.problem}
        </p>
      )}

      {/* Directory */}
      <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <MapPin className="h-4 w-4" />
            {airportQuery ? `Frequencies at ${airportQuery}` : location ? "Nearby ATC frequencies" : "Find ATC frequencies"}
            {!airportQuery && locationSource && (
              <span className="font-normal text-muted-foreground">
                · around{" "}
                {locationSource === "device"
                  ? "this device"
                  : locationSource === "browser"
                    ? "your browser's location"
                    : `${approxPlace || "this device's network"} (approximate)`}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {location && !airportQuery && (
              <Select value={radius} onValueChange={setRadius}>
                <SelectTrigger className="h-8 w-[110px]" aria-label="Search radius">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["20", "40", "80", "150"].map((r) => (
                    <SelectItem key={r} value={r}>
                      {r} nm
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <form
              className="flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                setAirportQuery(airport.trim().toUpperCase());
              }}
            >
              <Input
                aria-label="Airport code"
                className="h-8 w-24 uppercase placeholder:normal-case"
                placeholder="KSFO"
                value={airport}
                onChange={(e) => setAirport(e.target.value)}
              />
              <Button type="submit" variant="outline" size="icon" className="h-8 w-8" aria-label="Look up airport">
                <Search className="h-4 w-4" />
              </Button>
              {airportQuery && location && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8"
                  onClick={() => {
                    setAirport("");
                    setAirportQuery("");
                  }}
                >
                  Nearby
                </Button>
              )}
            </form>
            <Button size="sm" className="h-8" onClick={autoPick} disabled={!nearby.data?.data.length}>
              <Sparkles className="mr-1 h-4 w-4" /> Pick for me
            </Button>
          </div>
        </div>

        {missing && (
          <p className="text-sm text-muted-foreground" data-testid="pick-more-radios">
            Hearing every channel listed here takes{" "}
            {missing.moreRadios === 1 ? "1 more airband radio" : `${missing.moreRadios} more airband radios`}: each
            radio hears only a slice of the band ({sameSpan ? `${fmtMhz(spans[0])} MHz` : `${spans.map(fmtMhz).join(", ")} MHz`}). Not picked:{" "}
            {missing.channels
              .slice(0, 3)
              .map((f) => `${labelFor(f)} ${f.frequencyMhz.toFixed(3)}`)
              .join(", ")}
            {missing.channels.length > 3 ? ` and ${missing.channels.length - 3} more` : ""}. Set more radios to airband
            above, then Pick for me again.
          </p>
        )}
        {locationSource === "approx" && !airportQuery && (
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
            <span>
              Found from this device's internet address, so only roughly. Set the exact location in{" "}
              <Link href="/settings" className="text-primary hover:underline">
                Settings
              </Link>
              .
            </span>
            {browser.available && (
              <Button size="sm" variant="ghost" className="h-7" onClick={browser.ask} disabled={browser.state === "asking"}>
                <LocateFixed className="mr-1 h-3.5 w-3.5" /> Use my location
              </Button>
            )}
          </div>
        )}
        {!params && !detected.isLoading && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed bg-background/60 p-3">
            <p className="max-w-xl text-sm text-muted-foreground">
              {browser.state === "denied"
                ? "The browser didn't share its location. "
                : browser.state === "failed"
                  ? "The browser couldn't find its location. "
                  : ""}
              Set this device's location in{" "}
              <Link href="/settings" className="text-primary hover:underline">
                Settings
              </Link>{" "}
              to see the channels around it
              {browser.available ? ", use this browser's location for now," : ""} or look up an airport by its code.
            </p>
            {browser.available && (
              <Button size="sm" variant="outline" className="h-8" onClick={browser.ask} disabled={browser.state === "asking"}>
                {browser.state === "asking" ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <LocateFixed className="mr-1 h-4 w-4" />
                )}
                Use my location
              </Button>
            )}
          </div>
        )}
        {nearby.isLoading && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Looking up frequencies...
          </p>
        )}
        {nearby.isError && (
          <p className="text-sm text-destructive">
            Couldn't reach the Airframes frequency directory. Check the internet connection and try again.
          </p>
        )}
        {nearby.data && groups.length === 0 && (
          <p className="text-sm text-muted-foreground">No ATC frequencies found{airportQuery ? ` for ${airportQuery}` : " in this radius"}.</p>
        )}

        <div className="space-y-3">
          {groups.map((list) => {
            const fac = list[0].facility;
            return (
              <div key={fac.id} className="space-y-1.5">
                <div className="flex items-baseline gap-2 text-sm">
                  <span className="font-mono font-semibold">{fac.ident}</span>
                  <span className="truncate text-muted-foreground">{fac.name}</span>
                  {list[0].distanceNm !== undefined && (
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{Math.round(list[0].distanceNm)} nm</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {list.map((f) => {
                    const k = f.frequencyMhz.toFixed(3);
                    const on = selected.has(k);
                    const reason = !f.streamable
                      ? f.streamPolicyReason || "Not streamed in this area"
                      : on
                        ? null
                        : rejectReason(f.frequencyMhz, value, rooms);
                    const disabled = !on && !!reason;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        title={reason ?? (on ? "Remove" : `Add ${labelFor(f)}`)}
                        disabled={disabled}
                        onClick={() => toggle(f)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors",
                          on
                            ? "border-primary bg-primary text-primary-foreground"
                            : "bg-background hover:bg-accent",
                          disabled && "cursor-not-allowed opacity-40 hover:bg-background",
                        )}
                      >
                        {on && <Check className="h-3 w-3" />}
                        <span className="font-medium">{SERVICE_NAMES[f.service] ?? f.service}</span>
                        <span className="font-mono">{k}</span>
                        {f.liveFeedCount > 0 && !on && (
                          <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                            {f.liveFeedCount} live
                          </Badge>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Hand-added channel, reported to Airframes */}
      <div className="space-y-3">
        <button
          type="button"
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          aria-expanded={manualOpen}
          onClick={() => setManualOpen((o) => !o)}
        >
          <ChevronDown className={cn("h-4 w-4 transition-transform", manualOpen && "rotate-180")} />
          A channel is missing from the directory?
        </button>
        {manualOpen && (
          <div className="space-y-3 rounded-lg border p-4">
            <p className="text-sm text-muted-foreground">
              Add it here and it's sent to Airframes, so we can check it and add it to the directory for everyone.
            </p>
            <div className="flex flex-wrap items-start gap-2">
              <Input
                aria-label="Frequency in MHz"
                className="w-28 font-mono"
                inputMode="decimal"
                placeholder="118.700"
                value={freqInput}
                onChange={(e) => setFreqInput(e.target.value)}
              />
              <Select value={serviceInput} onValueChange={setServiceInput}>
                <SelectTrigger className="w-[140px]" aria-label="Service">
                  <SelectValue placeholder="Service" />
                </SelectTrigger>
                <SelectContent>
                  {MANUAL_SERVICES.map((sv) => (
                    <SelectItem key={sv} value={sv}>
                      {SERVICE_NAMES[sv] ?? sv}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                aria-label="Airport or facility code"
                className="w-28 uppercase placeholder:normal-case"
                placeholder="KLVK"
                maxLength={4}
                value={facilityInput}
                onChange={(e) => setFacilityInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addManual()}
              />
              <Button variant="outline" onClick={addManual} disabled={!manualReady || reporting}>
                {reporting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}
                Report and add
              </Button>
            </div>
            {manualProblem && <p className="text-xs text-destructive">{manualProblem}</p>}
            {reportError && <p className="text-xs text-destructive">{reportError}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
