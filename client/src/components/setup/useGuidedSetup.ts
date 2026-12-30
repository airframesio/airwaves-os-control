import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useAppCatalog,
  useConfig,
  useContainers,
  useInstallApp,
  useSystemInfo,
  useUpdateAppConfig,
  useUsbBuses,
  useWriteSerials,
} from "@/hooks/useAirwavesApi";
import type { CatalogApp, WriteSerialsResponse, XngRadio } from "@/lib/api";
import { isFactorySerial, sharedSerials } from "@/lib/radioOrder";
import { useXngSetup } from "@/components/xng/useXngSetup";
import { modeInfo, type ModeId, type RadioPlan } from "@/components/xng/xngModel";
import {
  buildRows,
  functionForMode,
  generateSerials,
  isWritable,
  type FunctionStyle,
} from "@/components/radios/serialModel";
import {
  XNG,
  decoderFor,
  decoderOptions,
  jobEnv,
  jobReclaims,
  neededFields,
  keptRadios,
  planApps,
  recordedEnv,
  recordedIds,
  type AppJob,
  type DecoderContext,
  type DecoderOption,
} from "./decoderPlan";
import { WIZARD_MODES, canReceive, defaultInterests, emptyPlan, loadNotes, planLoad, planRadios, plannable, type SetupPlan } from "./setupPlan";

export type ApplyPhase = "idle" | "serials" | "refresh" | "apps" | "done" | "error";
const SERIALS = "serials";

export type StepState = "running" | "done" | "failed";

/** Everything one Apply does, fixed when it starts. */
export interface Run {
  /** xng decodes something in this plan. */
  xng: boolean;
  xngInstalled: boolean;
  /** Other apps take every radio xng has, so it stops. */
  stopXng: boolean;
  jobs: AppJob[];
  /** Radios each app takes from another. */
  reclaims: Record<string, string[]>;
  radios: Record<string, XngRadio>;
}

/** Remembered so the Overview stops offering the wizard. */
export const GUIDED_SETUP_DONE_KEY = "airwaves_guided_setup_done";

/**
 * The guided setup: the xng setup's state (radios, station, airband), plus
 * what the wizard adds: the modes the user wants, which decoder receives each,
 * the plan made from them, optional serials, and applying it all in order.
 */
export function useGuidedSetup() {
  const setup = useXngSetup();
  const queryClient = useQueryClient();
  const info = useSystemInfo();
  const usb = useUsbBuses(!setup.demo);
  const buses = usb.data?.buses;

  const [phase, setPhase] = useState<ApplyPhase>("idle");

  // ---- What to receive --------------------------------------------------
  const reclaimable = setup.radios.filter((r) => r.usage.state === "reclaimable");
  const [takeIdle, setTakeIdle] = useState(true);
  const candidates = useMemo(() => plannable(setup.radios, takeIdle), [setup.radios, takeIdle]);
  const [interests, setInterests] = useState<ModeId[] | null>(null);
  // Suggested modes once the radios are known.
  useEffect(() => {
    if (interests === null && setup.radios.length > 0)
      setInterests(defaultInterests(candidates, !!setup.location));
  }, [interests, setup.radios.length, candidates, setup.location]);
  const wanted = interests ?? [];
  const toggleInterest = (m: ModeId, on: boolean) => {
    startOver();
    setInterests((prev) => {
      const list = prev ?? [];
      return on ? (list.includes(m) ? list : [...list, m]) : list.filter((x) => x !== m);
    });
  };

  // ---- Decoders ---------------------------------------------------------
  const catalog = useAppCatalog();
  // Without the catalog xng would look like the only decoder there is.
  const catalogProblem =
    setup.demo || catalog.data ? null
    : catalog.isError ? "Couldn't load the app catalog. Reload the page to try again."
    : "Loading the app catalog…";
  const containers = useContainers();
  const { data: config } = useConfig();
  const ctx: DecoderContext = useMemo(
    () => ({
      radios: setup.radios,
      candidates,
      catalog: catalog.data ?? [],
      containers: containers.data ?? [],
      installed: new Set(recordedIds(config?.apps)),
      anyAppReclaims: setup.anyAppReclaims,
    }),
    [setup.radios, candidates, catalog.data, containers.data, config?.apps, setup.anyAppReclaims],
  );
  const optionsByMode = useMemo(
    () => Object.fromEntries(WIZARD_MODES.map((m) => [m, decoderOptions(m, ctx)])) as Record<ModeId, DecoderOption[]>,
    [ctx],
  );
  const [picked, setPicked] = useState<Partial<Record<ModeId, string>>>({});
  const pickDecoder = (m: ModeId, id: string) => {
    startOver();
    setPicked((prev) => ({ ...prev, [m]: id }));
  };
  const decoders = Object.fromEntries(
    wanted.map((m) => [m, decoderFor(optionsByMode[m] ?? [], picked[m])]),
  ) as Partial<Record<ModeId, string | null>>;
  /** Some decoder can receive it here. */
  const canDecode = (m: ModeId) => !!optionsByMode[m]?.some((o) => !o.problem);
  /** Wanted modes more than one decoder could receive. */
  const decoderChoices = wanted.filter((m) => (optionsByMode[m]?.length ?? 0) > 1);
  // Radios the user gave an app, by app id.
  const [pins, setPins] = useState<Record<string, string>>({});
  const pinRadio = (appId: string, radioId: string) => {
    startOver();
    setPins((prev) => ({ ...prev, [appId]: radioId }));
  };
  const [typed, setTyped] = useState<Record<string, Record<string, string>>>({});
  const setAppValue = (appId: string, key: string, value: string) => {
    startOver();
    setTyped((prev) => ({ ...prev, [appId]: { ...prev[appId], [key]: value } }));
  };
  /** The settings an app needs: typed here, else saved, else its defaults. */
  const valuesFor = (app: CatalogApp): Record<string, string> => {
    const saved = recordedEnv(config?.apps, app.id);
    return Object.fromEntries(
      neededFields(app).map((f) => [f.key, typed[app.id]?.[f.key] ?? (saved[f.key] || f.default || "")]),
    );
  };

  // ---- The plan ---------------------------------------------------------
  const decoderKey = JSON.stringify(decoders);
  const apps = useMemo(
    () => planApps(wanted.map((mode) => ({ mode, decoder: decoders[mode] ?? null })), ctx, pins),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [decoderKey, ctx, pins],
  );
  /** Radios of apps left as they are: not for other apps, xng or new serials. */
  const kept = keptRadios(apps.running, setup.radios);
  const appRadios = new Set([...apps.jobs.map((j) => j.radioId), ...Array.from(kept)]);
  const appRadiosKey = Array.from(appRadios).sort().join();
  const proposal: SetupPlan = useMemo(() => {
    const own = planRadios(
      candidates.filter((r) => !appRadios.has(r.id)),
      wanted.filter((m) => decoders[m] === XNG),
      { sharedRadios: setup.sharedRadios },
    );
    // Turned on, but the radio for it has gone or been taken since.
    const stuck = wanted
      .filter((m) => decoders[m] === null && !canDecode(m))
      .map((mode) => ({ mode, reason: "No free radio here can receive it." }));
    // Radios other decoders took aren't in xng's list, so say they're taken.
    const left = own.unplaced.map((u) =>
      canReceive(candidates, u.mode) && !canReceive(candidates.filter((r) => !appRadios.has(r.id)), u.mode)
        ? { ...u, reason: "The radios that can receive it went to other decoders. Plug in another radio for it." }
        : u,
    );
    return { ...own, unplaced: [...stuck, ...apps.unplaced, ...left] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidates, decoderKey, appRadiosKey, apps.unplaced, setup.sharedRadios]);
  // Copy the proposal into the xng setup whenever its inputs change; edits
  // made on the radio cards afterwards stay until then.
  const planKey = JSON.stringify([decoders, appRadiosKey, takeIdle, candidates.map((r) => r.id), setup.sharedRadios]);
  const appliedKey = useRef("");
  const ready = interests !== null && Object.keys(setup.plans).length >= setup.radios.length && setup.radios.length > 0;
  useEffect(() => {
    if (!ready || appliedKey.current === planKey) return;
    appliedKey.current = planKey;
    // Radios renamed by new serials mid-apply keep the plan they have.
    if (phase !== "idle") return;
    for (const r of setup.radios) {
      const p = proposal.plans[r.id];
      if (r.usage.state === "reclaimable") setup.setReclaim(r.id, takeIdle && !!p?.use);
      if (p) setup.setPlan(r.id, { ...p, extra: p.extra.map((e) => ({ ...e })) });
      else if (setup.plans[r.id]?.use && r.usage.state !== "in_use") setup.setPlan(r.id, { use: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, planKey]);
  const replan = () => {
    startOver();
    setPins({});
    appliedKey.current = "";
    setInterests((prev) => (prev ? [...prev] : prev));
  };

  /** Radios xng ends up running with this plan. */
  const usesXng = setup.active.some((r) => !appRadios.has(r.id));
  const stopXng = !usesXng && setup.anyAppReclaims && apps.jobs.length > 0 && setup.radios.some((r) => r.usage.state === "xng");
  // What each radio runs, whichever app runs it, for the load estimate.
  const allPlans = useMemo(() => {
    const plans: Record<string, RadioPlan> = { ...setup.plans };
    for (const j of [...apps.jobs, ...apps.running]) {
      const r = setup.radios.find((x) => x.id === j.radioId);
      if (!r) continue;
      const [first, ...rest] = j.modes;
      plans[r.id] = {
        ...emptyPlan(r, first, true),
        extra: rest.map((mode) => ({ mode, preset: "auto", channels: [] })),
      };
    }
    return plans;
  }, [setup.plans, setup.radios, apps]);
  const load = useMemo(() => planLoad(setup.radios, allPlans, buses), [setup.radios, allPlans, buses]);
  const notes = useMemo(() => loadNotes(load, setup.host), [load, setup.host]);

  // ---- Serials ----------------------------------------------------------
  const rtl = candidates.filter((r) => isWritable(r) && !kept.has(r.id));
  const serialTrouble = rtl.some((r) => isFactorySerial(r.serial)) || sharedSerials(rtl).size > 0;
  const [serialize, setSerialize] = useState<boolean | null>(null);
  const serialsOn = serialize ?? serialTrouble;
  const [serialStyle, setSerialStyle] = useState<FunctionStyle>("prefix");
  const serialRows = useMemo(() => {
    const included = new Set(rtl.map((r) => r.id));
    const functions = Object.fromEntries(
      rtl.map((r) => [r.id, allPlans[r.id]?.use ? functionForMode(allPlans[r.id].mode) : "other"]),
    );
    const generated = generateSerials(rtl, included, functions, {
      scheme: "function",
      prefix: "",
      start: 1,
      digits: 3,
      style: serialStyle,
    });
    // Radios outside the plan count too: a serial must not clash with theirs.
    return buildRows(setup.radios, included, generated, {}).filter((row) => included.has(row.radio.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rtl.map((r) => r.id).join(), setup.radios, allPlans, serialStyle]);
  const serialChanges = serialsOn ? serialRows.filter((r) => r.changed) : [];
  const serialProblem = serialChanges.find((r) => r.problem)?.problem ?? null;

  // ---- Apply ------------------------------------------------------------
  const writeSerials = useWriteSerials();
  const install = useInstallApp();
  const update = useUpdateAppConfig();
  const [error, setError] = useState<string | null>(null);
  const [serialResult, setSerialResult] = useState<WriteSerialsResponse | null>(null);
  // What Apply set out to do. Kept apart from the live plan: the radios it
  // is made from change hands while the apps are set up.
  const [run, setRun] = useState<Run | null>(null);
  const [steps, setSteps] = useState<Record<string, StepState>>({});
  const finished = useRef(new Set<string>());

  const draft: Run = {
    xng: usesXng,
    xngInstalled: setup.installed,
    stopXng,
    jobs: apps.jobs,
    reclaims: jobReclaims(apps.jobs, setup.radios, stopXng),
    radios: Object.fromEntries(setup.radios.map((r) => [r.id, r])),
  };
  const shown = run ?? draft;

  /** A new choice after a failed run starts over from what is set up by now. */
  const startOver = () => {
    if (phase !== "error") return;
    // Serials already written stay as they are.
    if (finished.current.has(SERIALS)) setSerialize(false);
    setRun(null);
    setSteps({});
    setError(null);
    setSerialResult(null);
    finished.current.clear();
    appliedKey.current = "";
    setPhase("idle");
  };

  const runStep = async (id: string, work: () => Promise<unknown>) => {
    if (finished.current.has(id)) return;
    setSteps((prev) => ({ ...prev, [id]: "running" }));
    try {
      await work();
    } catch (e) {
      setSteps((prev) => ({ ...prev, [id]: "failed" }));
      throw e;
    }
    finished.current.add(id);
    setSteps((prev) => ({ ...prev, [id]: "done" }));
  };

  // xng first: that frees the radios it no longer uses for the other apps.
  const setUp = async (plan: Run) => {
    setPhase("apps");
    // Read once, before anything changes hands.
    const xngVars = { appId: XNG, env: setup.env, reclaim: setup.reclaim };
    const jobs = plan.jobs.map((job) => {
      const radio = setup.radios.find((r) => r.id === job.radioId);
      return { job, radio, env: radio ? jobEnv(job.app, radio, valuesFor(job.app)) : {} };
    });
    try {
      if (plan.xng)
        await runStep(XNG, () => (plan.xngInstalled ? update : install).mutateAsync(xngVars));
      for (const { job, radio, env } of jobs) {
        await runStep(job.app.id, async () => {
          if (!radio) throw new Error(`The radio for ${job.app.name} isn't connected any more.`);
          const vars = { appId: job.app.id, env, reclaim: plan.reclaims[job.app.id] };
          await (ctx.installed.has(job.app.id) ? update : install).mutateAsync(vars);
        });
      }
      setPhase("done");
      try {
        localStorage.setItem(GUIDED_SETUP_DONE_KEY, new Date().toISOString());
      } catch {
        // Private window: the Overview may offer the wizard again.
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPhase("error");
    }
  };

  // After the serials are written the radios come back under new ids and
  // keys: wait for the fresh list, then save with settings built from it.
  useEffect(() => {
    if (phase !== "refresh" || !run) return;
    void setUp(run);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const apply = () => {
    setError(null);
    const plan = run ?? draft;
    setRun(plan);
    // Radios change hands as this runs; keep the live plan from reshuffling.
    setPins((prev) => ({ ...prev, ...Object.fromEntries(plan.jobs.map((j) => [j.app.id, j.radioId])) }));
    if (serialChanges.length === 0 || finished.current.has(SERIALS)) {
      void setUp(plan);
      return;
    }
    setPhase("serials");
    setSteps((prev) => ({ ...prev, serials: "running" }));
    const failed = (message: string) => {
      setSteps((prev) => ({ ...prev, serials: "failed" }));
      setError(message);
      setPhase("error");
    };
    writeSerials.mutate(
      { serials: serialChanges.map((r) => ({ device_id: r.radio.id, serial: r.serial })) },
      {
        onSuccess: async (data) => {
          setSerialResult(data);
          const renamed: Record<string, string> = {};
          for (const r of data.results)
            if (r.new_device_id && r.new_device_id !== r.device_id) renamed[r.device_id] = r.new_device_id;
          setup.renameRadios(renamed);
          const to = (id: string) => renamed[id] ?? id;
          setPins((prev) => Object.fromEntries(Object.entries(prev).map(([app, id]) => [app, to(id)])));
          setRun({
            ...plan,
            jobs: plan.jobs.map((j) => ({ ...j, radioId: to(j.radioId) })),
            reclaims: Object.fromEntries(Object.entries(plan.reclaims).map(([app, ids]) => [app, ids.map(to)])),
            radios: Object.fromEntries(Object.entries(plan.radios).map(([id, r]) => [to(id), r])),
          });
          if (data.results.some((r) => r.status === "failed")) {
            failed("Some serials couldn't be written. Nothing else was changed.");
            return;
          }
          finished.current.add(SERIALS);
          setSteps((prev) => ({ ...prev, serials: "done" }));
          await queryClient.refetchQueries({ queryKey: ["xng", "radios"] });
          setPhase("refresh");
        },
        onError: (e: Error) => failed(e.message),
      },
    );
  };

  // ---- What stands in the way -------------------------------------------
  const undecided = wanted.find((m) => decoders[m] === null && canDecode(m));
  const decodersProblem = undecided ? `Choose a decoder for ${modeInfo(undecided)?.short ?? undecided}.` : null;
  const appProblem = (() => {
    for (const job of apps.jobs) {
      const r = setup.radios.find((x) => x.id === job.radioId);
      if (!r?.serial?.trim() && !serialChanges.some((c) => c.radio.id === job.radioId))
        return `${job.app.name} finds its radio by serial, and ${r?.name ?? "this radio"} has none. Give it one below, or pick another radio.`;
      const values = valuesFor(job.app);
      const blank = neededFields(job.app).find((f) => !values[f.key]?.trim());
      if (blank) return `${job.app.name}: fill in ${blank.label}.`;
    }
    return null;
  })();
  const radiosProblem =
    !setup.demo && (setup.radiosQuery.isLoading || setup.radiosQuery.isError)
      ? setup.radiosProblem
      : usesXng
        ? setup.radiosProblem ?? appProblem
        : apps.jobs.length > 0
          ? appProblem
          : apps.running.length > 0
            ? null
            : "Choose at least one radio to set up.";
  const nothingToDo = !usesXng && apps.jobs.length === 0;
  const applyProblem = setup.configFailed ? "Could not load saved settings."
    : !setup.settingsReady ? "Loading settings…"
    : // A failed run goes on with what it set out to do.
      run ? null
    : catalogProblem ?? decodersProblem ?? radiosProblem ??
      (nothingToDo ? "Everything you chose is already running." : null) ??
      (usesXng ? setup.stationProblem ?? (setup.sonde ? setup.sondeProblem : null) ?? setup.atcProblem : null) ??
      (serialProblem ? `Serials: ${serialProblem}` : null);

  // Editing xng's settings after a failed run counts as a new choice too, or
  // Try again would skip xng and leave the edit unsaved.
  const editable = Object.fromEntries(
    Object.entries(setup).map(([name, value]) =>
      typeof value === "function" && /^(set|forget)/.test(name)
        ? [name, (...args: unknown[]) => {
            startOver();
            return (value as (...a: unknown[]) => unknown)(...args);
          }]
        : [name, value],
    ),
  ) as typeof setup;

  return {
    setup: editable,
    system: info.data ?? null,
    buses,
    busesLoading: usb.isLoading,
    reclaimable,
    takeIdle,
    setTakeIdle: (on: boolean) => {
      startOver();
      setTakeIdle(on);
    },
    candidates,
    interests: wanted,
    toggleInterest,
    ctx,
    optionsByMode,
    decoders,
    decoderChoices,
    canDecode,
    pickDecoder,
    apps,
    kept,
    pinRadio,
    valuesFor,
    setAppValue,
    usesXng,
    proposal,
    replan,
    load,
    notes,
    serialsOn,
    setSerialize: (on: boolean) => {
      startOver();
      setSerialize(on);
    },
    serialTrouble,
    serialStyle,
    setSerialStyle: (style: FunctionStyle) => {
      startOver();
      setSerialStyle(style);
    },
    serialRows,
    serialChanges,
    phase,
    error,
    serialResult,
    run: shown,
    steps,
    apply,
    catalogProblem,
    decodersProblem,
    radiosProblem,
    applyProblem,
  };
}

export type GuidedSetup = ReturnType<typeof useGuidedSetup>;
