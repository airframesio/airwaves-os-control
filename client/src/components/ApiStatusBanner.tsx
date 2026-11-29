import { useQuery } from "@tanstack/react-query";
import { FlaskConical, Loader2, WifiOff } from "lucide-react";
import { isApiAvailable } from "@/lib/api";
import { demoModeEnabled } from "@/lib/demoMode";

/** localStorage key set by the System Update page while an update is applying. */
export const UPDATING_FLAG = "airwaves_updating_until";

/** True if an update was marked in-progress within the last few minutes. */
function isUpdating(): boolean {
  try {
    const until = Number(localStorage.getItem(UPDATING_FLAG) || 0);
    return Date.now() < until;
  } catch {
    return false;
  }
}

/**
 * Full-width banner shown when the manager API is unreachable. Distinguishes
 * two cases:
 *  - an update is in progress (manager/gateway briefly restarting) → "updating"
 *  - demo mode is enabled → demo-data notice
 *  - otherwise → disconnected notice without replacing real data
 *
 * Shares the ['api-status'] query cache with useApiStatus() so it neither
 * issues a duplicate request nor flashes before the first probe resolves.
 */
export default function ApiStatusBanner() {
  const { data: available, isFetched } = useQuery({
    queryKey: ["api-status"],
    queryFn: isApiAvailable,
    staleTime: 30_000,
    // Poll faster while unavailable so the banner clears quickly post-update.
    refetchInterval: (q) => (q.state.data ? 60_000 : 5_000),
    retry: false,
  });

  if (!isFetched || available) return null;

  if (isUpdating()) {
    return (
      <div className="mb-6 rounded-lg border border-primary/30 bg-primary/10 text-primary text-sm px-4 py-2.5 flex items-center gap-2">
        <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
        <span>
          <span className="font-medium">Updating Airwaves OS.</span> The device is briefly unavailable and reconnects by itself.
        </span>
      </div>
    );
  }

  if (demoModeEnabled) {
    return (
      <div className="mb-6 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 text-sm px-4 py-2.5 flex items-center gap-2">
        <FlaskConical className="w-4 h-4 shrink-0" />
        <span>
          <span className="font-medium">Demo.</span> Everything here is sample data. On a real device, this page shows your own radios and apps.
        </span>
      </div>
    );
  }

  return (
    <div className="mb-6 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-sm px-4 py-2.5 flex items-center gap-2">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>
        <span className="font-medium">Can't reach the device.</span> Showing the last data received and retrying.
      </span>
    </div>
  );
}
