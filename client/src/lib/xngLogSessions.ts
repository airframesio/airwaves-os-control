/**
 * xng runs every radio in one container, so its log mixes all sessions.
 * This splits the lines by session so the Logs tab can show one radio's
 * lines (for example only Iridium) next to the whole log.
 *
 * A session is known from its start line
 * (`station session: iridium with 3 channel(s) at 2500000 S/s centered 1626.271 MHz`)
 * or from decoded message lines (`10:00:44 [vdl2] 136.825 MHz ...`). A line
 * belongs to a session when it carries the session's `[mode]` tag, names it
 * in its start line, or names its capture centre (`at 1626.271 MHz`, as xng
 * read errors do since 0.41). Other lines (startup, outputs) belong to all.
 */

export interface XngLogSession {
  mode: string;
  /** Capture centre as xng prints it ("1626.271"), when the start line was seen. */
  center?: string;
}

const START = /station session: ([a-z0-9-]+) with .*? centered ([0-9.]+) MHz/i;
const TAG = /\[([a-z0-9-]+)\]/gi;

export function xngLogSessions(lines: string[]): XngLogSession[] {
  const found = new Map<string, XngLogSession>();
  for (const line of lines) {
    const start = START.exec(line);
    if (start) {
      found.set(start[1].toLowerCase(), { mode: start[1].toLowerCase(), center: start[2] });
      continue;
    }
    for (const m of Array.from(line.matchAll(TAG))) {
      const mode = m[1].toLowerCase();
      // Log levels and SoapySDR prefixes are not sessions.
      if (["info", "warn", "warning", "error", "debug", "r82xx"].includes(mode)) continue;
      if (!found.has(mode)) found.set(mode, { mode });
    }
  }
  return Array.from(found.values()).sort((a, b) => a.mode.localeCompare(b.mode));
}

/** True when `line` is about `session`. */
export function lineIsSession(line: string, session: XngLogSession): boolean {
  const lower = line.toLowerCase();
  if (lower.includes(`[${session.mode}]`)) return true;
  if (lower.includes(`station session: ${session.mode} `)) return true;
  if (session.center && lower.includes(`at ${session.center} mhz`)) return true;
  return false;
}

/** The lines to show for `mode` ("all" keeps everything): the session's own
 *  lines and the shared ones, without the other sessions' lines. */
export function filterXngLog(lines: string[], sessions: XngLogSession[], mode: string): string[] {
  if (mode === "all") return lines;
  const session = sessions.find((s) => s.mode === mode);
  if (!session) return lines;
  const others = sessions.filter((s) => s.mode !== mode);
  return lines.filter((line) => lineIsSession(line, session) || !others.some((o) => lineIsSession(line, o)));
}
