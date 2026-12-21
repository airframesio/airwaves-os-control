// Match the manager's opt-in parser, including older recorded string values.
export const optedIn = (value?: string) => /^(true|1|yes|on)$/i.test(value?.trim() ?? "");

// Use the actual XNG_MODES payload so excluded radios, gain suffixes and
// retained disconnected radios follow the same rules as the saved plan.
export function plannedModes(records: string) {
  return Array.from(new Set(records.split(/[,\n]/).flatMap((record) =>
    (record.split("=")[1] ?? "").split("@")[0].split("+")
      .map((mode) => mode.trim()).filter((mode) => mode && mode !== "off")
  )));
}
