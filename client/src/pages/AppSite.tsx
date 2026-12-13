import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "wouter";
import { ExternalLink, Globe, Loader2, RotateCw, AppWindow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppSites } from "@/hooks/useAppSites";

/**
 * An installed app's own web page (a catalog `web_app`), framed in the main
 * content area under a slim bar that opens it in its own browser tab.
 */
export default function AppSite() {
  const { appId, featureId } = useParams<{ appId: string; featureId: string }>();
  const { sites, loading } = useAppSites();
  const s = sites.find((x) => x.appId === appId && x.featureId === featureId);
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => setLoaded(false), [s?.url, reload]);

  if (!s) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="max-w-md text-center space-y-3">
          {loading ? (
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
          ) : (
            <>
              <AppWindow className="mx-auto h-8 w-8 text-muted-foreground" />
              <h1 className="text-lg font-semibold">This page isn't available</h1>
              <p className="text-sm text-muted-foreground">
                The app isn't installed, or its web interface is turned off in the app's settings.
              </p>
              <Button asChild variant="outline" size="sm">
                <Link href={`/store/${appId}`}>Open the app's page</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center gap-3 border-b border-border bg-card/70 px-3 text-sm backdrop-blur">
        <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="truncate font-medium">{s.label}</span>
          {!s.label.toLowerCase().includes(s.appName.toLowerCase()) && (
            <span className="shrink-0 text-xs text-muted-foreground">{s.appName}</span>
          )}
          <span className="hidden truncate font-mono text-xs text-muted-foreground md:inline">{s.url}</span>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {!s.demoImage && (
            <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => setReload((n) => n + 1)} title="Reload">
              <RotateCw className="h-3.5 w-3.5" />
            </Button>
          )}
          <Button asChild variant="outline" size="sm" className="h-7 gap-1.5 px-2.5 text-xs">
            <a href={s.url} target="_blank" rel="noreferrer">
              <ExternalLink className="h-3.5 w-3.5" /> Open in new tab
            </a>
          </Button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1 bg-background">
        {!s.running ? (
          <div className="flex h-full items-center justify-center p-8 text-center">
            <div className="max-w-md space-y-3">
              <h2 className="text-lg font-semibold">{s.appName} isn't running</h2>
              <p className="text-sm text-muted-foreground">Start it to see this page.</p>
              <Button asChild variant="outline" size="sm">
                <Link href={`/store/${s.appId}`}>Open {s.appName}</Link>
              </Button>
            </div>
          </div>
        ) : s.demoImage ? (
          <img src={s.demoImage} alt={s.label} className="h-full w-full object-cover object-top" />
        ) : (
          <>
            {!loaded && (
              <div className="absolute inset-0 flex items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            )}
            <iframe
              key={`${s.url}#${reload}`}
              ref={frame}
              src={s.url}
              title={s.label}
              onLoad={() => setLoaded(true)}
              className="h-full w-full border-0"
              allow="autoplay; fullscreen; clipboard-write"
            />
          </>
        )}
      </div>
    </div>
  );
}
