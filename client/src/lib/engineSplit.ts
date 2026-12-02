// Pairs left/right engine values ("L N1" 84.5 %, "R N1" 84.6 %) from a decoded
// maintenance report into one row with the difference, so engine trend reports
// read as a table instead of a list of single values. Same rules as the
// Airframes web app, Desktop and xng.

export interface EngineSplitRow {
  name: string;
  left: string;
  right: string;
  difference: string;
}

interface Param {
  name: string;
  value: number | string;
  unit?: string;
}

interface DecodedItem {
  label: string;
  value: string;
  type?: string;
}

const UNITS: Record<string, string> = { C: "°C", F: "°F", DEG: "°" };

function num(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 3 });
}

export function withUnit(value: string, unit?: string): string {
  if (!unit) return value;
  const u = UNITS[unit.toUpperCase()] ?? unit;
  return u === "%" || u === "°" ? `${value}${u}` : `${value} ${u}`;
}

function signed(n: number): string {
  if (n === 0) return "0";
  return n > 0 ? `+${num(n)}` : `−${num(Math.abs(n))}`;
}

function params(decoded: unknown): Param[] {
  const raw = (decoded as { raw?: { maintenance?: { parameters?: unknown } } })?.raw;
  const list = raw?.maintenance?.parameters;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (p): p is Param => typeof p === "object" && p != null && typeof (p as Param).name === "string" && "value" in p,
  );
}

/** Left/right pairs in report order; empty when the report has none. */
export function engineSplit(decoded: unknown): EngineSplitRow[] {
  const ps = params(decoded);
  const byName = new Map(ps.map((p) => [p.name, p]));
  const rows: EngineSplitRow[] = [];
  for (const l of ps) {
    if (!l.name.startsWith("L ")) continue;
    const name = l.name.slice(2);
    const r = byName.get(`R ${name}`);
    if (!r || typeof l.value !== "number" || typeof r.value !== "number") continue;
    const unit = l.unit ?? r.unit;
    rows.push({
      name,
      left: withUnit(num(l.value), unit),
      right: withUnit(num(r.value), unit),
      difference: withUnit(signed(Math.round((l.value - r.value) * 1000) / 1000), unit),
    });
  }
  // One pair is not an engine trend page; keep the plain list then.
  return rows.length >= 2 ? rows : [];
}

/** The decoded items without the left/right parameters the split table shows. */
export function itemsWithoutSplit<T extends DecodedItem>(items: T[], split: EngineSplitRow[]): T[] {
  if (split.length === 0) return items;
  const shown = new Set(split.flatMap((r) => [`L ${r.name}`, `R ${r.name}`]));
  return items.filter((i) => !(i.type === "maintenance_parameter" && shown.has(i.label)));
}
