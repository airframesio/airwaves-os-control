import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Loader2, Send } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import AirframesAccountCard from "@/components/airframes/AirframesAccountCard";
import { useToast } from "@/hooks/use-toast";
import { useInstallApp, useUpdateAppConfig } from "@/hooks/useAirwavesApi";
import { useXngSetup } from "@/components/xng/useXngSetup";
import { AtcStep, RadiosStep, SondeStep, StationStep } from "@/components/xng/XngSteps";
import { AirframesConnectionCard, WebInterfaceStep, xngWebUrl } from "@/components/xng/XngConnection";
import { ExternalLink } from "lucide-react";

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
    : setup.radiosProblem ?? setup.stationProblem ?? setup.atcProblem ?? (setup.sonde ? setup.sondeProblem : null);
  const busy = install.isPending || update.isPending;

  const save = () => {
    const opts = {
      onSuccess: () =>
        toast({
          title: setup.installed ? "xng restarted with the new settings" : "xng is starting",
          description: setup.feed ? `Airframes sharing enabled for ${setup.env.XNG_STATION_ID}.` : "Airframes message sharing is off.",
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
        description="xng decodes every radio you give it in one app and lets you choose what to share."
        actions={
          setup.webUiLive ? (
            <Button asChild variant="outline" className="gap-2">
              <a href={xngWebUrl()} target="_blank" rel="noreferrer">
                Open xng <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          ) : undefined
        }
      />

      <RadiosStep setup={setup} />

      <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
        <StationStep setup={setup} />
        <div className="space-y-4 lg:pt-11">
          <AirframesAccountCard />
          <AirframesConnectionCard setup={setup} />
        </div>
      </div>

      {setup.airband && <AtcStep setup={setup} />}

      {setup.sonde && <SondeStep setup={setup} />}

      <WebInterfaceStep setup={setup} />

      {/* The save bar floats over the radio cards, so it gets its own band:
          a fade above, a tinted surface and a border the cards don't use. */}
      <div className="sticky bottom-0 z-10 -mx-1 pb-4 pt-6" data-save-bar>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-2 bottom-0 bg-gradient-to-t from-background via-background/90 to-transparent"
        />
        <Card className="relative border-primary/30 bg-muted/90 py-0 shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.35)] ring-1 ring-black/5 backdrop-blur dark:bg-zinc-900/95 dark:ring-white/10">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${problem ? "bg-amber-500" : "bg-emerald-500"}`}
              aria-hidden
            />
            {problem ??
              `${setup.active.length} radio${setup.active.length === 1 ? "" : "s"} ready${
                setup.airbandRadios.length ? `, ${setup.airbandRadios.length} on airband` : ""
              }${
                setup.reclaim.length ? `, ${setup.reclaim.length} taken from other apps` : ""
              }.`}
          </span>
          <Button onClick={save} disabled={!!problem || !setup.settingsReady || busy || setup.demo} size="lg">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            {setup.installed ? "Save and restart xng" : "Start xng"}
          </Button>
        </CardContent>
        </Card>
      </div>
    </div>
  );
}
