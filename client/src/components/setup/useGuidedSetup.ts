import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useInstallApp, useSystemInfo, useUpdateAppConfig, useUsbBuses, useWriteSerials } from "@/hooks/useAirwavesApi";
import type { WriteSerialsResponse } from "@/lib/api";
import { isFactorySerial, sharedSerials } from "@/lib/radioOrder";
import { useXngSetup } from "@/components/xng/useXngSetup";
import type { ModeId } from "@/components/xng/xngModel";
import {
  buildRows,
  functionForMode,
  generateSerials,
  isWritable,
  type FunctionStyle,
} from "@/components/radios/serialModel";
import { defaultInterests, loadNotes, planLoad, planRadios, plannable, type SetupPlan } from "./setupPlan";

export type ApplyPhase = "idle" | "serials" | "refresh" | "xng" | "done" | "error";

/** Remembered so the Overview stops offering the wizard. */
export const GUIDED_SETUP_DONE_KEY = "airwaves_guided_setup_done";

/**
 * The guided setup: the xng setup's state (radios, station, airband), plus
 * what the wizard adds: the modes the user wants, the plan made from them,
 * optional serials, and applying it all in order.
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
  const toggleInterest = (m: ModeId, on: boolean) =>
    setInterests((prev) => {
      const list = prev ?? [];
      return on ? (list.includes(m) ? list : [...list, m]) : list.filter((x) => x !== m);
    });

  // ---- The plan ---------------------------------------------------------
  const proposal: SetupPlan = useMemo(
    () => planRadios(candidates, wanted, { sharedRadios: setup.sharedRadios }),
    [candidates, wanted, setup.sharedRadios],
  );
  // Copy the proposal into the xng setup whenever its inputs change; edits
  // made on the radio cards afterwards stay until then.
  const planKey = JSON.stringify([wanted, takeIdle, candidates.map((r) => r.id), setup.sharedRadios]);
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
    appliedKey.current = "";
    setInterests((prev) => (prev ? [...prev] : prev));
  };

  const load = useMemo(() => planLoad(setup.radios, setup.plans, buses), [setup.radios, setup.plans, buses]);
  const notes = useMemo(() => loadNotes(load, setup.host), [load, setup.host]);

  // ---- Serials ----------------------------------------------------------
  const rtl = candidates.filter(isWritable);
  const serialTrouble = rtl.some((r) => isFactorySerial(r.serial)) || sharedSerials(rtl).size > 0;
  const [serialize, setSerialize] = useState<boolean | null>(null);
  const serialsOn = serialize ?? serialTrouble;
  const [serialStyle, setSerialStyle] = useState<FunctionStyle>("prefix");
  const serialRows = useMemo(() => {
    const included = new Set(rtl.map((r) => r.id));
    const functions = Object.fromEntries(
      rtl.map((r) => [r.id, setup.plans[r.id]?.use ? functionForMode(setup.plans[r.id].mode) : "other"]),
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
  }, [rtl.map((r) => r.id).join(), setup.radios, setup.plans, serialStyle]);
  const serialChanges = serialsOn ? serialRows.filter((r) => r.changed) : [];
  const serialProblem = serialChanges.find((r) => r.problem)?.problem ?? null;

  // ---- Apply ------------------------------------------------------------
  const writeSerials = useWriteSerials();
  const install = useInstallApp();
  const update = useUpdateAppConfig();
  const [error, setError] = useState<string | null>(null);
  const [serialResult, setSerialResult] = useState<WriteSerialsResponse | null>(null);
  const wasInstalled = useRef(setup.installed);

  const saveXng = () => {
    setPhase("xng");
    const vars = { appId: "xng", env: setup.env, reclaim: setup.reclaim };
    const opts = {
      onSuccess: () => {
        setPhase("done");
        try {
          localStorage.setItem(GUIDED_SETUP_DONE_KEY, new Date().toISOString());
        } catch {
          // Private window: the Overview may offer the wizard again.
        }
      },
      onError: (e: Error) => {
        setError(e.message);
        setPhase("error");
      },
    };
    if (setup.installed) update.mutate(vars, opts);
    else install.mutate(vars, opts);
  };

  // After the serials are written the radios come back under new ids and
  // keys: wait for the fresh list, then save xng with settings built from it.
  useEffect(() => {
    if (phase !== "refresh") return;
    saveXng();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const apply = () => {
    setError(null);
    wasInstalled.current = setup.installed;
    if (serialChanges.length === 0) {
      saveXng();
      return;
    }
    setPhase("serials");
    writeSerials.mutate(
      { serials: serialChanges.map((r) => ({ device_id: r.radio.id, serial: r.serial })) },
      {
        onSuccess: async (data) => {
          setSerialResult(data);
          const renamed: Record<string, string> = {};
          for (const r of data.results)
            if (r.new_device_id && r.new_device_id !== r.device_id) renamed[r.device_id] = r.new_device_id;
          setup.renameRadios(renamed);
          if (data.results.some((r) => r.status === "failed")) {
            setError("Some serials couldn't be written. Nothing else was changed.");
            setPhase("error");
            return;
          }
          await queryClient.refetchQueries({ queryKey: ["xng", "radios"] });
          setPhase("refresh");
        },
        onError: (e: Error) => {
          setError(e.message);
          setPhase("error");
        },
      },
    );
  };

  const applyProblem = setup.configFailed ? "Could not load saved settings."
    : !setup.settingsReady ? "Loading settings…"
    :
    setup.radiosProblem ?? setup.stationProblem ?? (setup.sonde ? setup.sondeProblem : null) ?? setup.atcProblem ?? (serialProblem ? `Serials: ${serialProblem}` : null);

  return {
    setup,
    system: info.data ?? null,
    buses,
    busesLoading: usb.isLoading,
    reclaimable,
    takeIdle,
    setTakeIdle,
    candidates,
    interests: wanted,
    toggleInterest,
    proposal,
    replan,
    load,
    notes,
    serialsOn,
    setSerialize,
    serialTrouble,
    serialStyle,
    setSerialStyle,
    serialRows,
    serialChanges,
    phase,
    error,
    serialResult,
    wasInstalled: wasInstalled.current,
    apply,
    applyProblem,
  };
}

export type GuidedSetup = ReturnType<typeof useGuidedSetup>;
