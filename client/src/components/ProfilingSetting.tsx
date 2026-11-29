import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Gauge } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { profilingIntervalLabel } from "@/components/ProfilingExplainer";
import { profilingApi, type ProfilingStatus } from "@/lib/api";

/** One line in Settings: is hardware profiling on, and a link to its page. */
export default function ProfilingSetting({ apiAvailable }: { apiAvailable: boolean }) {
  const { data: status } = useQuery<ProfilingStatus>({
    queryKey: ["profiling"],
    queryFn: profilingApi.status,
    enabled: apiAvailable,
  });
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="space-y-0.5">
        <Label className="text-base">Hardware profiling</Label>
        <p className="text-sm text-muted-foreground">
          {!status
            ? "Optional anonymous load reports that help recommend hardware."
            : status.enabled
              ? `On. Sends ${status.linked && status.attach_device ? "a summary attached to your linked device" : "an anonymous summary"} ${profilingIntervalLabel(status.interval_hours).toLowerCase()}.`
              : "Off. Nothing is collected or sent."}
        </p>
      </div>
      <Link href="/profiling">
        <Button variant="outline">
          <Gauge className="mr-2 h-4 w-4" /> {status?.enabled ? "Manage" : "Learn more"}
        </Button>
      </Link>
    </div>
  );
}
