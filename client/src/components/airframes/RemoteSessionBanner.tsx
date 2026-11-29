import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { MonitorSmartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApiStatus } from "@/hooks/useApiStatus";
import { useToast } from "@/hooks/use-toast";
import { remoteApi } from "@/lib/api";
import { REMOTE_QUERY_KEY, clientLabel } from "./RemoteControlCard";

/**
 * Shown on every page while someone uses this device through Airframes
 * remote control (a remote request in the last 2 minutes).
 */
export default function RemoteSessionBanner() {
  const apiAvailable = useApiStatus();
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data } = useQuery({
    queryKey: REMOTE_QUERY_KEY,
    queryFn: remoteApi.get,
    enabled: apiAvailable,
    refetchInterval: 15_000,
    retry: false,
  });
  const off = useMutation({
    mutationFn: () => remoteApi.set(false),
    onSuccess: async (r) => {
      await qc.cancelQueries({ queryKey: REMOTE_QUERY_KEY });
      qc.setQueryData(REMOTE_QUERY_KEY, r);
    },
    onError: (err) =>
      toast({
        title: "Could not turn off remote control",
        description: `${err instanceof Error ? err.message : String(err)}. Check the switch on the Airframes account page.`,
        variant: "destructive",
      }),
  });
  const s = data?.enabled ? data.session : null;
  if (!s?.active) return null;
  return (
    <div
      role="status"
      data-testid="remote-session-banner"
      className="flex flex-col gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between lg:px-6"
    >
      <span className="flex items-center gap-3">
        <MonitorSmartphone className="h-4 w-4 shrink-0 text-amber-500" />
        <span>
          Remote session open: <strong>{s.username ?? "your Airframes account"}</strong> is using this device from{" "}
          {clientLabel(s.client)}.
        </span>
      </span>
      <span className="flex gap-2">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/account">Details</Link>
        </Button>
        <Button variant="outline" size="sm" onClick={() => off.mutate()} disabled={off.isPending}>
          Turn off remote control
        </Button>
      </span>
    </div>
  );
}
