import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { fleetApi, type FleetStatus } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export default function ManagedFleet({ fleet, refresh }: { fleet: FleetStatus; refresh: () => void }) {
  const [approval, setApproval] = useState("");
  const [code, setCode] = useState("");
  const [ticket, setTicket] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [node, setNode] = useState("");
  const primary = fleet.managed_role === "primary";
  const action = !primary ? "join" : !fleet.vpn ? "primary" : node ? "revoke" : "invite";
  const normalized = code.replace(/[\s-]/g, "").toLowerCase();
  useEffect(() => {
    if (!ticket) return;
    const timeout = window.setTimeout(() => {
      setTicket("");
      setMessage("Invitation expired. Create a new code to continue.");
    }, 295000);
    return () => window.clearTimeout(timeout);
  }, [ticket]);
  if (!window.isSecureContext) return <p>Open this receiver over HTTPS to approve managed pairing.</p>;
  if (fleet.vpn && (!primary || (!fleet.vpn.ready && !fleet.vpn.paused))) return null;
  const Detector = (window as Window & {
    BarcodeDetector?: new (options: { formats: string[] }) => {
      detect: (image: ImageBitmap) => Promise<Array<{rawValue: string}>>;
    };
  }).BarcodeDetector;
  async function readCode(file: File) {
    if (!Detector) return;
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error();
      const image = await createImageBitmap(file, { resizeWidth: 960 });
      try {
        const matches = await new Detector({ formats: ["qr_code"] }).detect(image);
        if (matches.length !== 1 || !/^[0-9a-f]{20}$/.test(matches[0].rawValue)) throw new Error();
        setCode(matches[0].rawValue);
        setMessage("Code read locally. Confirm that you trust the primary before joining.");
      } finally {
        image.close();
      }
    } catch {
      setCode("");
      setMessage("Could not read a Fleet code. Enter it manually.");
    }
  }
  async function submit() {
    if (action === "revoke" && !window.confirm("Remove this receiver from the VPN? It will need fresh enrollment to reconnect.")) return;
    setBusy(true);
    setMessage("");
    setTicket("");
    try {
      const result = await fleetApi.managed(approval, action, normalized, node);
      if (result.code) setTicket(result.code);
      else setMessage(action === "revoke" ? "VPN access revoked. Remove the offline entry from Fleet." : "Connecting. Check Fleet for the connection status.");
      setNode("");
      setCode("");
      refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Check the coordinator and try again.");
    } finally {
      setApproval("");
      setBusy(false);
    }
  }
  return <section className="space-y-3 rounded-md border p-3 text-sm text-foreground">
    <strong>Managed Fleet · {primary ? "Primary" : "Secondary"}</strong>
    {!fleet.vpn && <p>Connecting disables LAN polling and forwarding. You can choose which messages to share after pairing.</p>}
    {!primary && <label className="block">Code from the primary
      <Input autoComplete="off" spellCheck={false} value={code} onChange={e => setCode(e.target.value)} placeholder="Five groups of four characters" />
    </label>}
    {!primary && Detector && <label className="block">Read a QR photo on this device
      <Input type="file" accept="image/*" capture="environment" onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void readCode(file);
      }} />
    </label>}
    {primary && fleet.vpn && <select aria-label="Fleet action" className="w-full rounded border bg-background p-2" value={node} onChange={e => {setNode(e.target.value); setTicket("");}}>
      <option value="">{fleet.vpn.paused ? "Select a receiver to revoke" : "Invite a secondary"}</option>
      {fleet.peers.filter(p => p.vpn_id).map(p => <option key={p.id} value={p.vpn_id}>Revoke access for {p.name} ({p.vpn_id})</option>)}
    </select>}
    <label className="block">Device approval secret
      <Input type="password" autoComplete="off" value={approval} onChange={e => setApproval(e.target.value)} />
    </label>
    <Button type="button" variant={node ? "destructive" : "default"} disabled={busy || (!!fleet.vpn?.paused && !node) || approval.length < 32 || (!primary && !/^[a-f0-9]{20}$/.test(normalized))} onClick={submit}>
      {busy ? "Working…" : ({join:"Join this fleet", primary:"Connect primary", invite:"Create pairing code", revoke:"Revoke VPN access"})[action]}
    </Button>
    {ticket && <div className="space-y-2">
      <p>Scan or enter this code on the secondary within five minutes. Keep it private. Creating another code cancels this one.</p>
      <QRCodeSVG value={ticket} size={156} className="rounded bg-white p-2" />
      <code className="block select-all break-all">{ticket.match(/.{4}/g)?.join("-")}</code>
    </div>}
    <p role="status">{message}</p>
  </section>;
}
