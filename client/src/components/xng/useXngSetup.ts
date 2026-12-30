import { optedIn, plannedModes } from "@/lib/xngSharing";
import { type AirbandRoom, MAX_SPAN_MHZ, airbandSpanMhz } from "@/components/feed/airbandAllocation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useConfig, useXngRadios } from "@/hooks/useAirwavesApi";
import { airframesApi, type XngRadio } from "@/lib/api";
import { demoModeEnabled, demoOnly } from "@/lib/demoMode";
import { DEMO_XNG_RADIOS } from "@/lib/demoXng";
import { sortRadios } from "@/lib/radioOrder";
import { radioCapture } from "@/lib/sdrCapabilities";
import {
  allocateChannels,
  parseChannels,
  serializeChannels,
  type AirbandChannel,
} from "@/components/feed/AirbandChannels";
import {
  STATION_ID_RE,
  baseStationIds,
  buildRadioEnv,
  channelProblem,
  initialPlan,
  DRONE_MODES,
  isTrue,
  isUsable,
  modeInfo,
  radioFit,
  planModes,
  recordedXngEnv,
  type RadioPlan,
} from "./xngModel";

/**
 * An airband radio's room for channels (manager `xng::AirbandRoom`): its
 * span, and on a radio that also runs other modes, only channels that fit
 * one capture beside them, placed the way the manager checks it.
 */
function airbandRoom(
  radio: XngRadio,
  plan: RadioPlan,
  wide: boolean,
): { span: number; fits?: (lo: number, hi: number) => boolean } {
  const others = planModes(plan).filter((m) => m.mode !== "airband");
  // xng before 0.31.0 captures airband at its plan rate and exits on a
  // channel outside it: 2 MHz per radio there (manager WIDE_AIRBAND_XNG).
  const span = wide ? airbandSpanMhz(radio) : Math.min(airbandSpanMhz(radio), MAX_SPAN_MHZ);
  if (others.length === 0) return { span };
  // radioFit's usable already leaves xng's 25 kHz DC offset spare.
  const room = (fit: { usable: number }) => fit.usable;
  const airband = { mode: "airband" as const, channels: [] };
  const usable = room(radioFit(radio, [airband]));
  return {
    span: Math.min(span, usable),
    fits: (lo, hi) => {
      const fit = radioFit(radio, [airband, ...others], [lo.toFixed(3), hi.toFixed(3)]);
      return fit.span <= room(fit) + 1e-9;
    },
  };
}

/**
 * All of the xng setup's state: radios and what each should do, the station,
 * sharing and ATC audio. Starts from xng's saved settings when it is
 * installed, otherwise from suggestions (the linked station's ident, a mode
 * per free radio).
 */
/** Why the radiosonde upload settings can't be saved, if they can't
 * (manager `xng::sonde_outputs`). */
export function sondeProblem(callsign: string, sondehub: boolean, aprs: boolean, aprsCallsign: string): string | null {
  const call = callsign.trim();
  if (sondehub && !call) return "Set a callsign or station name for SondeHub.";
  if (aprs) {
    // CALL or CALL-SSID; APRS-IS takes a one or two character SSID.
    const m = /^([A-Z0-9]{3,6})(?:-[A-Z0-9]{1,2})?$/.exec((aprsCallsign.trim() || call).toUpperCase());
    if (!m || !/\d/.test(m[1]) || ["N0CALL", "NOCALL", "MYCALL"].includes(m[1]))
      return "APRS needs an amateur radio callsign, for example KE7ABC-11.";
  }
  return null;
}

export function useXngSetup(enabled = true) {
  const radiosQuery = useXngRadios(enabled && !demoOnly);
  const { data: config, isError: configFailed } = useConfig();
  const account = useQuery({
    queryKey: ["airframes", "account"],
    queryFn: airframesApi.account,
    staleTime: 30_000,
    retry: 1,
    enabled: enabled && !demoOnly,
  });
  const device = useQuery({
    queryKey: ["airframes", "device"],
    queryFn: () => airframesApi.device(),
    staleTime: 60_000,
    retry: 1,
    enabled: enabled && !demoOnly && !!account.data?.signed_in,
  });

  // Sample radios only in demo builds, and only when no manager answers.
  // (sharedRadios / host are read from the response below.)
  const demo = demoOnly || (demoModeEnabled && radiosQuery.isError);
  const response = demo ? DEMO_XNG_RADIOS : radiosQuery.data;
  const radios: XngRadio[] = useMemo(() => sortRadios(response?.radios ?? []), [response]);
  const recorded = useMemo(() => recordedXngEnv(config?.apps), [config?.apps]);
  const installed = !!response?.installed || Object.keys(recorded).length > 0;
  // Older managers say nothing: they predate shared radios.
  const sharedRadios = response?.shared_radios ?? false;
  const host = response?.host ?? null;
  const anyAppReclaims = response?.any_app_reclaims ?? false;

  const [plans, setPlans] = useState<Record<string, RadioPlan>>({});
  const [reclaimed, setReclaimed] = useState<Record<string, boolean>>({});
  const [stationId, setStationId] = useState("");
  const [feed, setFeed] = useState(false);
  const [channels, setChannels] = useState<AirbandChannel[]>([]);
  const [atcFeed, setAtcFeed] = useState(false);
  const [atcName, setAtcName] = useState("");
  const [transcribe, setTranscribe] = useState(false);
  const [sondeCallsign, setSondeCallsign] = useState("");
  const [sondehub, setSondehub] = useState(false);
  const [sondehubEmail, setSondehubEmail] = useState("");
  const [aprs, setAprs] = useState(false);
  const [aprsCallsign, setAprsCallsign] = useState("");
  const [webUi, setWebUi] = useState(true);
  // On by default: drones go only once Airframes takes them.
  const [feedStdc, setFeedStdc] = useState(false);
  const [feedDrones, setFeedDrones] = useState(false);
  const [forgotten, setForgotten] = useState<string[]>([]);
  const settingsLoaded = useRef(false);
  const stationTouched = useRef(false);

  // Saved settings, once.
  useEffect(() => {
    if (settingsLoaded.current || (!config && !demo)) return;
    settingsLoaded.current = true;
    if (recorded.XNG_STATION_ID) {
      setStationId(recorded.XNG_STATION_ID);
      stationTouched.current = true;
    }
    setFeed(optedIn(recorded.XNG_FEED_AIRFRAMES));
    setChannels(parseChannels(recorded.XNG_AIRBAND_CHANNELS ?? ""));
    setAtcFeed(optedIn(recorded.XNG_ATC_FEED));
    setAtcName(recorded.XNG_ATC_STATION_NAME ?? "");
    setTranscribe(isTrue(recorded.XNG_TRANSCRIBE, false));
    setSondeCallsign(recorded.XNG_SONDE_CALLSIGN ?? "");
    setSondehub(optedIn(recorded.XNG_SONDEHUB));
    setSondehubEmail(recorded.XNG_SONDEHUB_EMAIL ?? "");
    setAprs(optedIn(recorded.XNG_APRS));
    setAprsCallsign(recorded.XNG_APRS_CALLSIGN ?? "");
    setWebUi(isTrue(recorded.XNG_WEB_UI, true));
    setFeedStdc(optedIn(recorded.XNG_AIRFRAMES_STDC));
    setFeedDrones(optedIn(recorded.XNG_AIRFRAMES_DRONES));
  }, [config, recorded, demo]);

  // A plan for each radio as it shows up; choices already made stay.
  useEffect(() => {
    setPlans((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const r of radios) {
        if (!next[r.id]) {
          next[r.id] = initialPlan(r);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [radios]);

  // Station IDs the account already has, base idents first.
  const stationSuggestions = useMemo(() => {
    const own = device.data?.device?.station?.ident;
    const all = baseStationIds([own, ...(device.data?.stations ?? []).map((s) => s.ident)]);
    const ownBase = baseStationIds([own])[0];
    return ownBase ? [ownBase, ...all.filter((s) => s !== ownBase)] : all;
  }, [device.data]);

  // Prefill from the linked station when nothing was saved or typed.
  useEffect(() => {
    if (feed && !stationTouched.current && !stationId && stationSuggestions[0]) setStationId(stationSuggestions[0]);
  }, [feed, stationSuggestions, stationId]);

  const updateStationId = (v: string) => {
    stationTouched.current = true;
    setStationId(v.toUpperCase().replace(/[^A-Z0-9_-]/g, ""));
  };

  const setPlan = (id: string, patch: Partial<RadioPlan>) =>
    setPlans((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  /** Radios got new ids (new serials): keep what was chosen for them. */
  const renameRadios = (ids: Record<string, string>) => {
    const move = <T,>(prev: Record<string, T>) => {
      const next = { ...prev };
      for (const [from, to] of Object.entries(ids)) {
        if (from !== to && from in next) {
          next[to] = next[from];
          delete next[from];
        }
      }
      return next;
    };
    setPlans(move);
    setReclaimed(move);
  };
  const setReclaim = (id: string, take: boolean) => {
    setReclaimed((prev) => ({ ...prev, [id]: take }));
    if (!take) setPlan(id, { use: false });
  };

  // Radios that actually run under xng with these choices.
  const active = radios.filter((r) => {
    const p = plans[r.id];
    if (!p?.use || r.modes.length === 0 || !isUsable(r)) return false;
    return r.usage.state !== "reclaimable" || reclaimed[r.id];
  });
  const reclaim = active.filter((r) => r.usage.state === "reclaimable").map((r) => r.id);
  // In the manager's order for sharing out channels: by key, byte order
  // (xng::assign_airband).
  const airbandRadios = active
    .filter((r) => planModes(plans[r.id]).some((m) => m.mode === "airband"))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const location = useMemo(() => {
    const st = config?.station;
    return st && (st.latitude !== 0 || st.longitude !== 0) ? { lat: st.latitude, lon: st.longitude } : null;
  }, [config?.station]);

  const env = useMemo(() => {
    const radioEnv = buildRadioEnv(
      radios.map((r) =>
        // A reclaimable radio the user didn't take stays out of the settings.
        r.usage.state === "reclaimable" && !reclaimed[r.id] ? { ...r, modes: [] } : r,
      ),
      plans,
      { modes: recorded.XNG_MODES, channels: recorded.XNG_CHANNELS },
      forgotten,
    );
    return {
      XNG_STATION_ID: stationId.trim().toUpperCase(),
      XNG_FEED_AIRFRAMES: String(feed),
      ...radioEnv,
      XNG_AIRBAND_CHANNELS: serializeChannels(channels),
      XNG_ATC_FEED: String(atcFeed),
      XNG_ATC_STATION_NAME: atcName.trim(),
      XNG_TRANSCRIBE: String(transcribe),
      XNG_SONDE_CALLSIGN: sondeCallsign.trim().toUpperCase(),
      XNG_SONDEHUB: String(sondehub),
      XNG_SONDEHUB_EMAIL: sondehubEmail.trim(),
      XNG_APRS: String(aprs),
      XNG_APRS_CALLSIGN: aprsCallsign.trim().toUpperCase(),
      XNG_WEB_UI: String(webUi),
      XNG_AIRFRAMES_STDC: String(feedStdc),
      XNG_AIRFRAMES_DRONES: String(feedDrones),
    };
  }, [radios, plans, reclaimed, recorded, forgotten, stationId, feed, channels, atcFeed, atcName, transcribe,
    sondeCallsign, sondehub, sondehubEmail, aprs, aprsCallsign, webUi, feedDrones, feedStdc]);

  // Saved modes of radios that aren't plugged in; kept unless forgotten.
  const absent = useMemo(() => {
    const present = new Set(radios.map((r) => r.key).concat(radios.map((r) => r.id)));
    return (recorded.XNG_MODES ?? "")
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((item) => {
        const [key, value = ""] = item.split("=");
        return { key: key.trim(), mode: value.trim() };
      })
      .filter((a) => a.key && !present.has(a.key) && !forgotten.includes(a.key));
  }, [recorded.XNG_MODES, radios, forgotten]);
  const forget = (key: string) => setForgotten((prev) => [...prev, key]);

  const radiosProblem = (() => {
    if (!demo && radiosQuery.isLoading) return "Looking for radios…";
    if (!demo && radiosQuery.isError) return "Couldn't list the radios. Check that the device is reachable.";
    if (active.length === 0)
      return radios.length === 0 ? "Plug in a radio to get started." : "Choose at least one radio for xng.";
    for (const r of active) {
      const p = plans[r.id];
      if (p.preset === "custom") {
        const why = channelProblem(p.mode, p.channels);
        if (why) return `${r.name}: ${why}`;
      }
      for (const e of p.extra) {
        if (e.preset === "custom") {
          const why = channelProblem(e.mode, e.channels);
          if (why) return `${r.name}: ${why}`;
        }
      }
      if (p.extra.length) {
        const fit = radioFit(r, planModes(p));
        if (!fit.fits)
          return `${r.name}: ${planModes(p)
            .map((m) => modeInfo(m.mode)?.short ?? m.mode)
            .join(" + ")} need ${fit.span.toFixed(1)} MHz; this radio holds ${fit.usable.toFixed(1)} MHz.`;
        if (!sharedRadios) return `${r.name}: several modes on one radio needs a newer xng. Update xng first.`;
      }
    }
    return null;
  })();
  const stationProblem = (feed || env.XNG_STATION_ID !== "") && !STATION_ID_RE.test(env.XNG_STATION_ID)
    ? "Enter a station ID: letters, digits, - and _."
    : null;
  // Each airband radio with its room; kept stable so the channel picker
  // doesn't recompute on every render.
  const airbandRoomList = useMemo(
    () =>
      airbandRadios.map((r) => {
        const room = airbandRoom(r, plans[r.id], sharedRadios);
        return { id: r.id, name: r.name, spanMhz: room.span, fits: room.fits };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [airbandRadios.map((r) => `${r.id}:${radioCapture(r).usable_mhz}:${JSON.stringify(planModes(plans[r.id]))}`).join("|"), sharedRadios],
  );
  const airbandAllocation = useMemo(
    () =>
      allocateChannels(
        channels,
        airbandRoomList.map((r): AirbandRoom => (r.fits ? { span: r.spanMhz, fits: r.fits } : r.spanMhz)),
      ),
    [channels, airbandRoomList],
  );
  const atcProblem =
    airbandRadios.length === 0
      ? null
      : channels.length === 0
        ? "Pick the airband channels to listen to."
        : airbandAllocation.problem;

  return {
    demo,
    radios,
    radiosQuery,
    installed,
    sharedRadios,
    anyAppReclaims,
    host,
    absent,
    forget,
    configFailed,
    plans,
    setPlan,
    renameRadios,
    reclaimed,
    setReclaim,
    active,
    reclaim,
    airband: airbandRadios.length > 0,
    /** Some radio decodes radiosondes. */
    sonde: active.some((r) => planModes(plans[r.id]).some((m) => m.mode === "sonde")),
    /** Some radio looks for drones. */
    drones: active.some((r) => planModes(plans[r.id]).some((m) => DRONE_MODES.includes(m.mode))),
    feedStdc,
    setFeedStdc,
    feedDrones,
    setFeedDrones,
    webUi,
    setWebUi,
    /** The web interface is published now (as saved, not as edited). */
    webUiLive: installed && !demo && isTrue(recorded.XNG_WEB_UI, true),
    /** Saved settings have loaded; switches wait for them so an early edit isn't overwritten. */
    settingsReady: demo || !!config,
    sondeCallsign,
    setSondeCallsign,
    sondehub,
    setSondehub,
    sondehubEmail,
    setSondehubEmail,
    aprs,
    setAprs,
    aprsCallsign,
    setAprsCallsign,
    sondeProblem: sondeProblem(sondeCallsign, sondehub, aprs, aprsCallsign),
    airbandRadios: airbandRoomList,
    /** Each airband radio's share of the channels, as the manager splits them. */
    airbandShares: Object.fromEntries(
      airbandRadios.map((r, i) => [r.id, airbandAllocation.groups[i] ?? []]),
    ) as Record<string, AirbandChannel[]>,
    stationId,
    setStationId: updateStationId,
    stationSuggestions,
    feed,
    setFeed,
    channels,
    setChannels,
    atcFeed,
    setAtcFeed,
    atcName,
    setAtcName,
    transcribe,
    setTranscribe,
    signedIn: !!account.data?.signed_in,
    accountName: account.data?.username ?? null,
    deviceName: config?.device.name ?? "",
    location,
    sharing: config?.station.sharing,
    planned: plannedModes(env.XNG_MODES),
    env,
    radiosProblem,
    stationProblem,
    atcProblem,
  };
}

export type XngSetup = ReturnType<typeof useXngSetup>;
