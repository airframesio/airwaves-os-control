import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Check, ExternalLink, MonitorSmartphone } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { AIRFRAMES_BILLING_URL, remoteApi, type DeviceEntitlements, type RemoteStatus } from "@/lib/api";

export const REMOTE_QUERY_KEY = ["remote"] as const;

const CLIENT_LABEL: Record<string, string> = {
  web: "the web app",
  desktop: "Desktop",
  mobile: "Mobile",
};

export function clientLabel(client: string): string {
  return CLIENT_LABEL[client] ?? client;
}

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

/** A manager API call as an owner would say it. */
function describe(method: string, path: string): string {
  const p = path.replace(/^\/api\/v1/, "");
  const restart = /^\/containers\/airwaves-([^/]+)\/restart$/.exec(p);
  if (restart) return `Restarted ${restart[1]}`;
  if (p === "/system/reboot") return "Rebooted the device";
  if (p === "/system/update/apply") return "Started an Airwaves OS update";
  if (p === "/system/update/channel") return "Changed the update channel";
  if (p === "/apps/auto-update/run") return "Updated apps";
  if (p === "/backups/cloud") return "Started a cloud backup";
  if (p.startsWith("/apps/install")) return "Installed an app";
  if (/^\/apps\/[^/]+$/.test(p) && method === "DELETE") return "Removed an app";
  if (/^\/apps\/[^/]+\/config$/.test(p)) return "Changed app settings";
  if (p.startsWith("/feeds")) return "Changed feeds";
  if (p.startsWith("/config")) return "Changed device settings";
  if (p.startsWith("/wifi")) return "Changed Wi-Fi";
  if (p.startsWith("/hardware/sdr")) return "Changed a radio";
  return `${method} ${p}`;
}

function statusLine(r: RemoteStatus | undefined, allowed: boolean, failed: boolean): string {
  if (!r) return failed ? "Could not read the remote control setting." : "Checking…";
  if (!r.enabled) return "Off. Nobody can reach this device through Airframes.";
  if (!allowed || r.error === "plan") return "On, but your plan does not include remote control.";
  if (r.error === "unauthorized") return "On, but Airframes no longer accepts this device's link. Sign out and in again.";
  if (r.connected) return "On and connected. You can manage this device from airframes.io, Desktop and Mobile.";
  if (r.error === "unreachable") return "On. Airframes is not reachable right now; retrying.";
  return "On. Connecting to Airframes…";
}

/**
 * The device-side switch for remote control (off by default). Lives here, on
 * the device, and cannot be changed remotely.
 */
export default function RemoteControlCard({ entitlements }: { entitlements: DeviceEntitlements | undefined }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [confirm, setConfirm] = useState(false);
  const remote = useQuery({
    queryKey: REMOTE_QUERY_KEY,
    queryFn: remoteApi.get,
    refetchInterval: 15_000,
  });
  const set = useMutation({
    mutationFn: remoteApi.set,
    onSuccess: async (r) => {
      await qc.cancelQueries({ queryKey: REMOTE_QUERY_KEY });
      qc.setQueryData(REMOTE_QUERY_KEY, r);
      toast({
        title: r.enabled ? "Remote control turned on" : "Remote control turned off",
        description: r.enabled
          ? "This device connects to your Airframes account. Turn it off here at any time."
          : "Any remote session was disconnected.",
      });
    },
    onError: (err) =>
      toast({
        title: "Could not change remote control",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });
  const r = remote.data;
  const allowed = !!entitlements?.remote.enabled;
  const on = !!r?.enabled;

  return (
    <Card className="bg-card/50 backdrop-blur-sm border-border/50" data-testid="remote-control-card">
      <CardHeader className="flex flex-col sm:flex-row sm:items-start sm:justify-between space-y-0 gap-4">
        <div className="space-y-1.5 sm:max-w-2xl">
          <CardTitle className="flex items-center gap-2 text-base">
            <MonitorSmartphone className="h-4 w-4" /> Remote control
          </CardTitle>
          <CardDescription>
            Manage this device from airframes.io, Desktop and Mobile: status, apps, feeds, settings, restarts and
            updates. It connects out to Airframes, so no port forwarding is needed.
          </CardDescription>
        </div>
        {r?.enabled && (
          <Badge
            variant="outline"
            className={
              r.connected && allowed
                ? "self-start bg-emerald-500/10 text-emerald-500 border-emerald-500/30"
                : "self-start text-muted-foreground"
            }
          >
            {r.connected && allowed ? "Connected" : "Not connected"}
          </Badge>
        )}
      </CardHeader>
      <CardContent className="space-y-6 text-sm">
        <div className="flex items-center justify-between gap-6 rounded-lg border border-border/60 p-4">
          <div className="space-y-1">
            <Label className="text-base" htmlFor="remote-switch">
              Allow remote control from my Airframes account
            </Label>
            <p className="text-muted-foreground" data-testid="remote-status">{statusLine(r, allowed, remote.isError)}</p>
            {!r && remote.isError && (
              <Button variant="link" size="sm" className="h-auto p-0" onClick={() => remote.refetch()}>
                Try again
              </Button>
            )}
          </div>
          <Switch
            id="remote-switch"
            checked={on}
            disabled={!r || set.isPending || (!on && !allowed)}
            onCheckedChange={(next) => (next ? setConfirm(true) : set.mutate(false))}
          />
        </div>

        {!allowed && (
          <div className="flex flex-col gap-3 rounded-lg border border-border/60 p-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-muted-foreground">Remote control is included with Airframes Pro and Business.</span>
            <Button variant="outline" size="sm" className="self-start" asChild>
              <a href={AIRFRAMES_BILLING_URL} target="_blank" rel="noreferrer">
                See plans <ExternalLink className="ml-2 h-3.5 w-3.5" />
              </a>
            </Button>
          </div>
        )}

        <ul className="grid gap-x-6 gap-y-2.5 text-muted-foreground sm:grid-cols-2">
          {[
            "Only you, signed in to your Airframes account, can connect.",
            "A banner shows on this device while a remote session is open.",
            "The terminal, SSH, sign-in and this switch only change here.",
            "Every remote change is logged here and in your account.",
          ].map((t) => (
            <li key={t} className="flex gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              <span>{t}</span>
            </li>
          ))}
        </ul>

        {!!r?.recent.length && (
          <div>
            <div className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">Recent remote changes</div>
            <ul className="divide-y divide-border/60 rounded-lg border border-border/60" data-testid="remote-recent">
              {r.recent.slice(0, 8).map((a, i) => (
                <li key={i} className="flex items-center justify-between gap-4 px-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate font-medium">
                      {describe(a.method, a.path)}
                      {a.status >= 400 && <span className="ml-2 text-xs font-normal text-amber-500">failed ({a.status})</span>}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-muted-foreground">
                      {a.username ?? "You"} from {clientLabel(a.client)}
                    </div>
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">{ago(a.at)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Allow remote control?</AlertDialogTitle>
            <AlertDialogDescription>
              Anyone signed in to your Airframes account will be able to see this device, change its apps, feeds and
              settings, restart it and start updates from airframes.io, Desktop or Mobile. The terminal, SSH and
              sign-in still only change here. You can turn this off here at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => set.mutate(true)}>Allow remote control</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
