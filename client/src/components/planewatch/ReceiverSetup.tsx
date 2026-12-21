import { useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { useAppCatalog, useInstallApp } from "@/hooks/useAirwavesApi";
import { appsApi } from "@/lib/api";
import ReceiverInstallWizard from "./ReceiverInstallWizard";

export default function ReceiverSetup({ id, name, onInstalled }: {
  id: "plane-watch" | "airplanes-live";
  name: string;
  onInstalled: () => void;
}) {
  const catalog = useAppCatalog();
  const app = catalog.data?.find(a => a.id === id);
  const install = useInstallApp();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function confirm(env: Record<string, string>, imageTag: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const status = await (id === "plane-watch" ? appsApi.planeWatchStatus() : appsApi.airplanesLiveStatus());
      if (status.installed !== false) {
        setError("An existing installation was found. Check My apps before continuing.");
        return;
      }
      await install.mutateAsync({ appId: id, env, imageTag });
      onInstalled();
    } catch {
      setError("Could not confirm installation. Check My apps and your source settings before retrying.");
    } finally {
      setBusy(false);
      setOpen(false);
    }
  }

  return (
    <div className="rounded-xl border p-4 space-y-2">
      <h3 className="font-semibold">{name}</h3>
      <p className="text-sm text-muted-foreground">
        {id === "plane-watch" ? "Requires a Beast source and feeder key." : "Requires a Beast source. No account needed."}
        {" "}MLAT is optional.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {app?.requires?.[0]?.kind === "beast" && (
          <Button size="sm" disabled={busy} onClick={() => setOpen(true)}>Set up {name}</Button>
        )}
        <Link className="text-sm underline" href={"/store/" + id}>Open in catalog</Link>
      </div>
      {error && <p role="alert" className="text-sm">{error}</p>}
      {app && open && <ReceiverInstallWizard app={app} open onOpenChange={v => !busy && setOpen(v)}
        installing={busy} onConfirm={confirm} />}
    </div>
  );
}
