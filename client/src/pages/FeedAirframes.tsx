import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Loader2, Send } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import AirframesAccountCard from "@/components/airframes/AirframesAccountCard";
import { useToast } from "@/hooks/use-toast";
import { useInstallApp, useUpdateAppConfig } from "@/hooks/useAirwavesApi";
import { useXngSetup } from "@/components/xng/useXngSetup";
import { AtcStep, RadiosStep, StationStep } from "@/components/xng/XngSteps";

const XNG = "xng";

/**
 * xng's settings after install: the same radios, station and ATC steps as
 * the install flow, on one page.
 */
export default function FeedAirframes() {
  const { toast } = useToast();
  const setup = useXngSetup();
  const install = useInstallApp();
  const update = useUpdateAppConfig();

  const problem = setup.configFailed
    ? "Couldn't load the saved settings."
    : setup.radiosProblem ?? setup.stationProblem ?? setup.atcProblem;
  const busy = install.isPending || update.isPending;

  const save = () => {
    const opts = {
      onSuccess: () =>
        toast({
          title: setup.installed ? "xng restarted with the new settings" : "xng is starting",
          description: `Feeding as ${setup.env.XNG_STATION_ID}.`,
        }),
      onError: (e: Error) => toast({ title: "Couldn't apply the settings", description: e.message, variant: "destructive" }),
    };
    const vars = { appId: XNG, env: setup.env, reclaim: setup.reclaim };
    if (setup.installed) update.mutate(vars, opts);
    else install.mutate(vars, opts);
  };

  return (
    <div className="max-w-5xl space-y-10 pb-28">
      <PageHeader
        title="Feed Airframes"
        badge={setup.installed ? <Badge variant="secondary">xng installed</Badge> : undefined}
        description="xng decodes every radio you give it in one app and shares the results under your station ID."
      />

      <RadiosStep setup={setup} />

      <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
        <StationStep setup={setup} />
        <div className="lg:pt-11">
          <AirframesAccountCard />
        </div>
      </div>

      {setup.airband && <AtcStep setup={setup} />}

      <Card className="sticky bottom-4 z-10 border-border/70 bg-background/95 py-0 shadow-lg backdrop-blur">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <span className="text-sm text-muted-foreground">
            {problem ??
              `${setup.active.length} radio${setup.active.length === 1 ? "" : "s"} ready${
                setup.airbandRadios.length ? `, ${setup.airbandRadios.length} on airband` : ""
              }${
                setup.reclaim.length ? `, ${setup.reclaim.length} taken from other apps` : ""
              }.`}
          </span>
          <Button onClick={save} disabled={!!problem || busy || setup.demo} size="lg">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            {setup.installed ? "Save and restart xng" : "Start feeding"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
