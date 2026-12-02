import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { AppScreenshot, CatalogApp } from "@/lib/api";

type Feature = NonNullable<CatalogApp["bundled_features"]>[number];

/** Label for the screen a screenshot shows: its bundled feature, if any. */
function surfaceLabel(shot: AppScreenshot, features: Feature[]) {
  const feature = shot.feature
    ? features.find((f) => f.id === shot.feature)
    : undefined;
  if (!feature) return null;
  return feature.kind === "web_app"
    ? `${feature.label} (web app)`
    : `${feature.label} (Airwaves OS)`;
}

/**
 * Screenshot filmstrip for an app's catalog page. Clicking a shot opens a
 * full-size gallery with arrow-key and swipe navigation.
 */
export function AppScreenshots({
  appName,
  screenshots: all,
  features = [],
}: {
  appName: string;
  screenshots: AppScreenshot[];
  features?: Feature[];
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [touchX, setTouchX] = useState<number | null>(null);
  // A catalog can name images this control app doesn't ship yet (catalog
  // updated before the gateway): drop the ones that fail to load.
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const screenshots = all.filter((s) => !failed.has(s.src));
  const count = screenshots.length;
  const markFailed = (src: string) =>
    setFailed((prev) => (prev.has(src) ? prev : new Set(prev).add(src)));

  const show = (i: number) => {
    setIndex(i);
    setOpen(true);
  };
  const step = useCallback(
    (delta: number) => setIndex((i) => (i + delta + count) % count),
    [count],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, step]);

  if (count === 0) return null;
  const current = screenshots[Math.min(index, count - 1)];
  const currentSurface = surfaceLabel(current, features);

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold">Screenshots</h3>
        <span className="text-xs text-muted-foreground">
          {count} {count === 1 ? "image" : "images"}
        </span>
      </div>
      <div
        className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2"
        role="list"
        aria-label={`${appName} screenshots`}
      >
        {screenshots.map((shot, i) => {
          const surface = surfaceLabel(shot, features);
          return (
            <button
              key={shot.src}
              type="button"
              role="listitem"
              onClick={() => show(i)}
              className="group w-64 shrink-0 snap-start overflow-hidden rounded-md border border-border/60 bg-background/35 text-left transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:w-72"
            >
              <div className="aspect-[16/10] overflow-hidden bg-muted/40">
                <img
                  src={shot.src}
                  alt={shot.alt ?? shot.caption}
                  loading="lazy"
                  onError={() => markFailed(shot.src)}
                  className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </div>
              <div className="space-y-1 p-2">
                <p className="line-clamp-2 text-xs font-medium leading-snug">
                  {shot.caption}
                </p>
                {surface && (
                  <p className="text-[11px] text-muted-foreground">{surface}</p>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-w-[min(96vw,1400px)] gap-3 border-border/60 bg-background/95 p-3 sm:p-4 [&>button:last-child]:hidden"
          onTouchStart={(e) => setTouchX(e.touches[0]?.clientX ?? null)}
          onTouchEnd={(e) => {
            if (touchX === null) return;
            const dx = (e.changedTouches[0]?.clientX ?? touchX) - touchX;
            if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
            setTouchX(null);
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <DialogTitle className="text-base leading-snug">
                {current.caption}
              </DialogTitle>
              <DialogDescription className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                <span>
                  {appName} · {index + 1} of {count}
                </span>
                {currentSurface && (
                  <Badge variant="secondary" className="font-normal">
                    {currentSurface}
                  </Badge>
                )}
              </DialogDescription>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Close gallery"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="relative flex items-center justify-center overflow-hidden rounded-md bg-black/40">
            <img
              key={current.src}
              src={current.src}
              alt={current.alt ?? current.caption}
              className="max-h-[72vh] w-auto max-w-full object-contain animate-in fade-in duration-200"
            />
            {count > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => step(-1)}
                  className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-background/80 p-2 shadow-md backdrop-blur hover:bg-background"
                  aria-label="Previous screenshot"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => step(1)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-background/80 p-2 shadow-md backdrop-blur hover:bg-background"
                  aria-label="Next screenshot"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            )}
          </div>

          {count > 1 && (
            <div className="flex justify-center gap-2 overflow-x-auto pb-1">
              {screenshots.map((shot, i) => (
                <button
                  key={shot.src}
                  type="button"
                  onClick={() => setIndex(i)}
                  className={cn(
                    "h-12 w-20 shrink-0 overflow-hidden rounded border transition-opacity",
                    i === index
                      ? "border-primary opacity-100"
                      : "border-border/60 opacity-60 hover:opacity-100",
                  )}
                  aria-label={`Show screenshot ${i + 1}`}
                  aria-current={i === index}
                >
                  <img
                    src={shot.src}
                    alt=""
                    className="h-full w-full object-cover object-top"
                  />
                </button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
