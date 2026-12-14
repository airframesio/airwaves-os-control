import { ExternalLink, FileCheck2, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useSetSdrplayLicense } from "@/hooks/useAirwavesApi";
import { useToast } from "@/hooks/use-toast";
import type { SdrplayLicense } from "@/lib/api";

/**
 * SDRplay radios need SDRplay's API, which can't be shipped with Airwaves
 * OS. Accepting SDRplay's license lets xng download it from sdrplay.com on
 * this device.
 */
export default function SdrplayLicenseCard({ license }: { license: SdrplayLicense }) {
  const accept = useSetSdrplayLicense();
  const { toast } = useToast();
  return (
    <Card className="border-sky-500/30 bg-sky-500/5">
      <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <FileCheck2 className="mt-0.5 h-5 w-5 shrink-0 text-sky-600" />
          <div className="space-y-1 text-sm">
            <div className="font-medium">SDRplay radios need SDRplay's API</div>
            <p className="text-muted-foreground">
              SDRplay's license doesn't let us ship it, so xng downloads it from sdrplay.com on this device once you
              accept the license. Needs xng {license.min_xng} or newer.
            </p>
            <a
              href={license.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
            >
              Read SDRplay's license <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
        <Button
          size="sm"
          className="shrink-0 gap-2"
          disabled={accept.isPending}
          onClick={() =>
            accept.mutate(true, {
              onSuccess: (r) =>
                toast({
                  title: "SDRplay license accepted",
                  description: r.restarting?.length
                    ? "xng is restarting and downloads SDRplay's API the first time."
                    : "xng downloads SDRplay's API when it next starts.",
                }),
              onError: (e: Error) =>
                toast({ title: "Couldn't save that", description: e.message, variant: "destructive" }),
            })
          }
        >
          {accept.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          Accept and download
        </Button>
      </CardContent>
    </Card>
  );
}
