import { useState } from "react";
import { ArrowRight, ChevronDown, Plus, Minus, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { CatalogChange, ComponentUpdate, ReleaseNote, UpdateStatus } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Which note areas each update row shows. Host files ride along with any
 *  update, so "system" lines show under the System manager. */
const AREAS_FOR: Record<string, string[]> = {
  manager: ["manager", "system"],
  gateway: ["control"],
  catalog: ["catalog"],
};

const AREA_LABEL: Record<string, string> = {
  manager: "System manager",
  control: "Control panel",
  catalog: "App catalog",
  system: "System",
};

type Ver = { core: number[]; pre: string | null };

export function parseVersion(v: string | undefined): Ver | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec((v ?? "").trim());
  if (!m) return null;
  return { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? null };
}

function comparePre(a: string, b: string): number {
  const pa = a.split(".");
  const pb = b.split(".");
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i] === undefined) return -1;
    if (pb[i] === undefined) return 1;
    const na = /^\d+$/.test(pa[i]) ? Number(pa[i]) : NaN;
    const nb = /^\d+$/.test(pb[i]) ? Number(pb[i]) : NaN;
    if (!Number.isNaN(na) && !Number.isNaN(nb)) {
      if (na !== nb) return na < nb ? -1 : 1;
    } else if (!Number.isNaN(na)) {
      return -1; // numeric identifiers rank below alphanumeric ones
    } else if (!Number.isNaN(nb)) {
      return 1;
    } else if (pa[i] !== pb[i]) {
      return pa[i] < pb[i] ? -1 : 1;
    }
  }
  return 0;
}

/** semver order; a release outranks its prereleases (1.0.57-dev.3 < 1.0.57). */
export function compareVersions(a: Ver, b: Ver): number {
  for (let i = 0; i < 3; i++) {
    if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i] ? -1 : 1;
  }
  if (a.pre === b.pre) return 0;
  if (a.pre === null) return 1;
  if (b.pre === null) return -1;
  return comparePre(a.pre, b.pre);
}

/** Notes for versions after `installed` up to `available` (a dev or beta
 *  target counts as its release version). */
export function notesBetween(notes: ReleaseNote[], installed: string, available: string): ReleaseNote[] {
  const lo = parseVersion(installed);
  const hiFull = parseVersion(available);
  if (!lo || !hiFull) return [];
  const hi: Ver = { core: hiFull.core, pre: null };
  return notes.filter((n) => {
    const v = parseVersion(n.version);
    return !!v && compareVersions(v, lo) > 0 && compareVersions(v, hi) <= 0;
  });
}

/** Lines for one update row: per version, the changes in that row's areas. */
export function notesForComponent(status: UpdateStatus | null, c: ComponentUpdate): ReleaseNote[] {
  const notes = status?.release_notes ?? [];
  const areas = AREAS_FOR[c.name];
  if (!areas || !notes.length) return [];
  // The catalog is a revision number, so take the range from the release.
  const range =
    c.kind === "image"
      ? notesBetween(notes, c.installed, c.available)
      : notes;
  return range
    .map((n) => ({ ...n, changes: n.changes.filter((ch) => areas.includes(ch.area)) }))
    .filter((n) => n.changes.length > 0);
}

export function hasWhatsNew(status: UpdateStatus | null): boolean {
  return (status?.release_notes?.length ?? 0) > 0 || (status?.catalog_changes?.length ?? 0) > 0;
}

function releasedLabel(n: ReleaseNote): string {
  return dateLabel(n.released) ?? "Not released yet";
}

function dateLabel(released: string | undefined): string | null {
  if (!released) return null;
  const t = Date.parse(`${released}T12:00:00Z`);
  return Number.isNaN(t) ? released : new Date(t).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" });
}

/** Every version of one app between the installed one and the new one. */
function AppVersionNotes({ c }: { c: CatalogChange }) {
  const notes = c.notes ?? [];
  // Installed apps open with their changes showing; the rest on request.
  const [open, setOpen] = useState(c.installed);
  if (!notes.length) return null;
  const label =
    notes.length === 1
      ? `What's new in ${notes[0].version}`
      : `What's new in ${notes.length} versions since ${c.from ?? "yours"}`;
  return (
    <div className="basis-full pl-5">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
        {label}
      </button>
      {open && (
        <ol className="mt-2 space-y-3 border-l-2 border-primary/25 pl-3">
          {notes.map((n) => (
            <li key={n.version} className="space-y-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-mono text-xs font-medium text-foreground">{n.version}</span>
                {dateLabel(n.released) && <span className="text-xs text-muted-foreground">{dateLabel(n.released)}</span>}
              </div>
              <ul className="space-y-1 text-sm text-muted-foreground">
                {n.changes.map((t, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-muted-foreground/60" />
                    <span className="min-w-0">{t}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function CatalogChangeList({ changes }: { changes: CatalogChange[] }) {
  return (
    <ul className="space-y-2.5 text-sm">
      {changes.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {c.change === "added" ? (
            <Plus className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : c.change === "removed" ? (
            <Minus className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-primary" />
          )}
          <span className="font-medium">{c.name}</span>
          {c.change === "updated" && (
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
              {c.from ?? "?"} <ArrowRight className="h-3 w-3" />
              <span className="rounded bg-primary/10 px-1 py-0.5 text-primary">{c.to ?? "?"}</span>
            </span>
          )}
          {c.change === "added" && <span className="text-xs text-muted-foreground">New in the catalog{c.to ? ` (${c.to})` : ""}</span>}
          {c.change === "removed" && <span className="text-xs text-muted-foreground">Leaves the catalog</span>}
          {c.installed && (
            <Badge variant="outline" className="h-5 border-primary/30 bg-primary/5 px-1.5 text-[10px] font-medium text-primary">
              Installed
            </Badge>
          )}
          <AppVersionNotes c={c} />
        </li>
      ))}
    </ul>
  );
}

function NoteBlock({ n, showAreas }: { n: ReleaseNote; showAreas?: boolean }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="font-mono text-sm font-medium">{n.version}</span>
        {n.title && <span className="text-sm font-medium">{n.title}</span>}
        <span className="text-xs text-muted-foreground">{releasedLabel(n)}</span>
      </div>
      {n.changes.length > 0 ? (
        <ul className="space-y-1.5 text-sm text-muted-foreground">
          {n.changes.map((ch, i) => (
            <li key={i} className="flex gap-2">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-muted-foreground/60" />
              <span className="min-w-0">
                {showAreas && (
                  <span className="mr-1.5 text-xs font-medium text-foreground/80">{AREA_LABEL[ch.area] ?? ch.area}:</span>
                )}
                {ch.text}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        n.summary && <p className="text-sm text-muted-foreground">{n.summary}</p>
      )}
    </div>
  );
}

/** The "What's new" fold under one update row. */
export function ComponentWhatsNew({ status, c }: { status: UpdateStatus | null; c: ComponentUpdate }) {
  const [open, setOpen] = useState(false);
  const notes = notesForComponent(status, c);
  const apps = c.name === "catalog" ? status?.catalog_changes ?? [] : [];
  if (!notes.length && !apps.length) return null;
  const versions = notes.length;
  const label =
    c.name === "catalog"
      ? apps.length
        ? `${apps.length} ${apps.length === 1 ? "app changes" : "apps change"}`
        : "What's new"
      : versions > 1
        ? `What's new in ${versions} releases`
        : "What's new";
  return (
    <div className="px-6 pb-4 pl-20 -mt-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
        {label}
      </button>
      {open && (
        <div className="mt-3 space-y-4 rounded-lg border border-border/60 bg-muted/30 p-4 animate-in fade-in slide-in-from-top-1 duration-200">
          {apps.length > 0 && <CatalogChangeList changes={apps} />}
          {notes.map((n) => (
            <NoteBlock key={n.version} n={n} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Button + side sheet with everything coming in this update. */
export function WhatsNewSheet({ status, variant = "outline", size = "lg" }: {
  status: UpdateStatus | null;
  variant?: "outline" | "ghost";
  size?: "lg" | "sm";
}) {
  const [open, setOpen] = useState(false);
  if (!hasWhatsNew(status)) return null;
  const notes = status?.release_notes ?? [];
  const apps = status?.catalog_changes ?? [];
  const inst = status?.installed;
  // The notes start after the oldest installed component, so say so.
  const from = inst
    ? [inst.os_version, inst.manager, inst.control_app]
        .map((v) => ({ v, p: parseVersion(v) }))
        .filter((x): x is { v: string; p: Ver } => !!x.p)
        .sort((a, b) => compareVersions(a.p, b.p))[0]?.v
    : undefined;
  const to = status?.available_os_version;
  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)} className="gap-2">
        <Sparkles className="h-4 w-4" /> What's new
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full overflow-y-auto p-0 sm:max-w-lg">
          <SheetHeader className="space-y-1 border-b border-border/60 p-6 text-left">
            <SheetTitle>What's new</SheetTitle>
            <SheetDescription>
              {from && to ? (
                <>
                  Everything between <span className="font-mono text-foreground">{from}</span> and{" "}
                  <span className="font-mono text-foreground">{to}</span>.
                </>
              ) : (
                "What the waiting updates bring."
              )}
            </SheetDescription>
          </SheetHeader>
          <div className="space-y-6 p-6">
            {apps.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">App catalog</h3>
                <CatalogChangeList changes={apps} />
              </section>
            )}
            {notes.length > 0 && (
              <section className="space-y-5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Releases</h3>
                {notes.map((n) => (
                  <div key={n.version} className="space-y-2 border-l-2 border-primary/30 pl-4">
                    <NoteBlock n={n} showAreas />
                  </div>
                ))}
              </section>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
