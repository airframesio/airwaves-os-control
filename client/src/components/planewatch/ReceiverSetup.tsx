import { useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { useAppCatalog, useInstallApp } from "@/hooks/useAirwavesApi";
import ReceiverInstallWizard from "./ReceiverInstallWizard";

export type ReceiverId = "plane-watch" | "airplanes-live";

export function isReceiverId(id: string): id is ReceiverId {
  return id === "plane-watch" || id === "airplanes-live";
}

/**
 * Set up Plane.Watch or Airplanes.live through the guarded wizard: it checks
 * the receiver is still absent, shows what location is shared, and installs
 * only the receiver revision it reviewed. Falls back to the catalog link when
 * the catalog entry can't take an ADS-B source.
 */
export function ReceiverSetupButton({ id, name, onInstalled, size = "sm", label }: {
  id: ReceiverId;
  name: string;
  onInstalled: () => void;
  size?: "sm" | "default";
  label?: string;
}) {
  const catalog = useAppCatalog();
  const app = catalog.data?.find(a => a.id === id);
  const install = useInstallApp();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function confirm(env: Record<string, string>, imageTag: string, receiverRevision?: string) {
    if (!receiverRevision || busy) return;
    setBusy(true);
    setError("");
    try {
      await install.mutateAsync({ appId: id, env, imageTag, receiverRevision });
      onInstalled();
    } catch {
      setError("Could not confirm installation. Check My apps and your source settings before retrying.");
    } finally {
      setBusy(false);
      setOpen(false);
    }
  }

  return (
    <>
      {app?.requires?.[0]?.kind === "beast" ? (
        <Button size={size} disabled={busy} onClick={() => setOpen(true)}>{label ?? "Set up " + name}</Button>
      ) : (
        <Button size={size} asChild>
          <Link href={"/store/" + id}>{label ?? "Set up " + name}</Link>
        </Button>
      )}
      {error && <p role="alert" className="text-sm">{error}</p>}
      {app && open && <ReceiverInstallWizard app={app} guarded open onOpenChange={v => !busy && setOpen(v)}
        installing={busy} onConfirm={confirm} />}
    </>
  );
}
