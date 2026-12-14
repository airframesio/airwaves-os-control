// Roles, reasons and labels for the Military page. Roles match the other
// apps (tanker, ISR, VIP, ...); the manager decides each aircraft's role.

import type { MilitaryReason } from "@/lib/api";

export type MilitaryRole =
  | "tanker"
  | "isr"
  | "vip"
  | "bomber"
  | "uav"
  | "fighter"
  | "airlift"
  | "patrol"
  | "helicopter"
  | "trainer"
  | "other";

export const ROLES: { role: MilitaryRole; label: string; short: string; color: string; hint: string }[] = [
  { role: "tanker", label: "Tankers", short: "Tanker", color: "#0ea5e9", hint: "Air-to-air refueling: KC-135, KC-46, A330 MRTT" },
  { role: "isr", label: "ISR and AEW", short: "ISR", color: "#a855f7", hint: "Reconnaissance, surveillance and early warning: RC-135, E-3, P-8 on patrol" },
  { role: "vip", label: "VIP and government", short: "VIP", color: "#f59e0b", hint: "Special air missions: SAM, SPAR, VENUS" },
  { role: "bomber", label: "Bombers", short: "Bomber", color: "#ef4444", hint: "B-52, B-1, B-2" },
  { role: "uav", label: "Drones", short: "UAV", color: "#14b8a6", hint: "RQ-4 Global Hawk, MQ-9 Reaper" },
  { role: "fighter", label: "Fighters", short: "Fighter", color: "#f43f5e", hint: "F-15, F-16, F-35, Typhoon" },
  { role: "airlift", label: "Airlift", short: "Airlift", color: "#22c55e", hint: "C-17, C-130, A400M and REACH missions" },
  { role: "patrol", label: "Maritime patrol", short: "Patrol", color: "#3b82f6", hint: "P-8 Poseidon, P-3 Orion" },
  { role: "helicopter", label: "Rotorcraft", short: "Rotor", color: "#84cc16", hint: "Helicopters and tiltrotors" },
  { role: "trainer", label: "Trainers", short: "Trainer", color: "#94a3b8", hint: "T-38, T-6 and other trainers" },
  { role: "other", label: "Other", short: "Military", color: "#64748b", hint: "Military, role not known" },
];

export const roleInfo = (r: string | null | undefined) => ROLES.find((x) => x.role === r) ?? ROLES[ROLES.length - 1];

export const NAVAL_COLOR = "#0284c7";

export const REASONS: Record<MilitaryReason, { label: string; hint: string }> = {
  watchlist: { label: "Watch list", hint: "You added this address to the watch list." },
  decoder: { label: "Decoder", hint: "The decoder flags it military (its address range or aircraft database)." },
  address_block: { label: "Military address", hint: "Its ICAO address is in a range set aside for military aircraft." },
  callsign: { label: "Callsign", hint: "It flies a callsign only military flights use." },
};

/** "2 min ago", "1 h 20 min ago" from Unix seconds. */
export function agoLabel(unix: number, now = Date.now() / 1000): string {
  const s = Math.max(0, Math.round(now - unix));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min ago` : `${h} h ago`;
}

/** "1 h 25 min" from minutes. */
export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} min`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Local clock time for Unix seconds. */
export const clockTime = (unix: number) =>
  new Date(unix * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export const isHex = (s: string) => /^~?[0-9a-fA-F]{6}$/.test(s.trim());
