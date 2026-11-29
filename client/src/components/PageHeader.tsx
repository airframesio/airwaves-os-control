import type React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * The one page header every page uses: an optional eyebrow, a sentence-case
 * title, a short description and the page's actions on the right.
 */
export function PageHeader({
  title,
  description,
  eyebrow,
  badge,
  actions,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  eyebrow?: React.ReactNode;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-4 md:flex-row md:items-end md:justify-between", className)}>
      <div className="min-w-0">
        {eyebrow && <p className="text-sm text-muted-foreground">{eyebrow}</p>}
        <h1 className={cn("flex items-center gap-3 text-3xl font-semibold tracking-tight", eyebrow && "mt-1")}>
          <span className="truncate">{title}</span>
          {badge}
        </h1>
        {description && <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** A number with a label, used in the row of tiles under a page header. */
export function StatTile({
  label,
  value,
  unit,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  hint?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  /** Colors the value, for counts that need attention. */
  tone?: "default" | "good" | "warn" | "bad";
}) {
  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-5">
        <div className="flex items-center justify-between text-muted-foreground">
          <span className="text-xs font-medium uppercase tracking-wider">{label}</span>
          {Icon && <Icon className="h-4 w-4" />}
        </div>
        <div className="mt-3 flex items-baseline gap-1.5">
          <span
            className={cn(
              "text-3xl font-semibold tabular-nums tracking-tight",
              tone === "good" && "text-emerald-500",
              tone === "warn" && "text-amber-500",
              tone === "bad" && "text-red-500",
            )}
          >
            {value}
          </span>
          {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
        </div>
        {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );
}
