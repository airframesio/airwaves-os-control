import type { FleetStatus } from "@/lib/api";
import { Button } from "@/components/ui/button";

const bytes = (n?: number) => n == null ? "—" : n < 1024 ? n + " B" : n < 1048576 ?
  (n / 1024).toFixed(1) + " KiB" : (n / 1048576).toFixed(1) + " MiB";

export default function FleetLinks({ fleet, check }: { fleet: FleetStatus; check: () => void }) {
  const vpn = fleet.vpn;
  if (!vpn?.backend) return null;
  const peers = fleet.peers.filter(p => p.vpn_id);
  const advice = vpn.paused ? "Resume sharing on this receiver to reconnect."
    : vpn.backend === "NeedsLogin" ? "Check key expiry and renew enrollment with your coordinator."
    : vpn.backend === "NeedsMachineAuth" ? "Approve this device at the coordinator."
    : vpn.backend !== "Running" ? "Check enrollment and the VPN service."
    : !vpn.ready ? "Check primary identity and coordinator access rules."
    : vpn.online === false ? "The coordinator reports this device offline. Check internet access."
    : null;
  return <div className="space-y-2 border-t pt-3">
    <div className="flex items-center justify-between">
      <strong>Connection checks</strong>
      <Button size="sm" variant="outline" onClick={check}>Check again</Button>
    </div>
    {advice && <p role="status" className="text-amber-700 dark:text-amber-300">{advice}</p>}
    {vpn.role === "secondary" && <p>{vpn.queued ?? 0} of 1,000 events waiting · {vpn.dropped_since_poll ?? 0} dropped since the last delivery poll</p>}
    {peers.map(p => <div key={p.id} className="rounded-md border p-3">
      <div className="flex flex-wrap justify-between gap-2">
        <strong>{p.name || p.hostname}</strong>
        <span>{p.link?.direct ? "Direct" : p.link?.relay_region ? "Relay available · " + p.link.relay_region : "Path unknown"}</span>
      </div>
      <p className="tabular-nums text-muted-foreground">Received {bytes(p.link?.rx_bytes)} · Sent {bytes(p.link?.tx_bytes)}{p.poll_ms != null && " · Health check " + p.poll_ms + " ms"}</p>
      {p.status !== "online" && !vpn.paused && <p>{p.link?.online === false ? "Check power and connectivity on the secondary." : "Check sharing, primary identity and TCP 9443 access."}</p>}
    </div>)}
  </div>;
}
