import type { SensorChip, SensorReading, SensorsReport, SensorStatus } from "@/lib/api";

/** Demo mode only: an Intel N100 mini PC with an NVMe drive and a SATA SSD. */
function temp(label: string, value: number, warn: number, crit: number, extra: Partial<SensorReading> = {}): SensorReading {
  const status: SensorStatus = value >= crit ? "crit" : value >= warn ? "warn" : "ok";
  return {
    kind: "temperature",
    label,
    value,
    unit: "°C",
    warn_at: warn,
    crit_at: crit,
    status,
    note: status === "warn" ? "Running hot" : status === "crit" ? "At its critical temperature" : undefined,
    ...extra,
  };
}

function chip(c: Omit<SensorChip, "status">): SensorChip {
  const order: SensorStatus[] = ["ok", "warn", "crit"];
  const status = c.readings.reduce<SensorStatus>(
    (worst, r) => (order.indexOf(r.status) > order.indexOf(worst) ? r.status : worst),
    "ok",
  );
  return { ...c, status };
}

export function demoSensors(): SensorsReport {
  const j = (base: number, spread = 1.5) => Math.round((base + (Math.random() - 0.5) * spread) * 10) / 10;
  const chips: SensorChip[] = [
    chip({
      id: "coretemp-isa-0000",
      name: "coretemp",
      title: "CPU",
      category: "cpu",
      adapter: "ISA adapter",
      readings: [
        temp("Package id 0", j(58), 95, 105, { max: 105, crit: 105 }),
        temp("Core 0", j(56), 95, 105, { max: 105, crit: 105 }),
        temp("Core 1", j(57), 95, 105, { max: 105, crit: 105 }),
        temp("Core 2", j(55), 95, 105, { max: 105, crit: 105 }),
        temp("Core 3", j(58), 95, 105, { max: 105, crit: 105 }),
      ],
    }),
    chip({
      id: "nvme-pci-0100",
      name: "nvme",
      title: "NVMe drive",
      category: "storage",
      adapter: "PCI adapter",
      readings: [
        temp("Composite", j(46), 81.85, 84.85, { max: 81.85, crit: 84.85 }),
        temp("Sensor 1", j(46), 81.85, 84.85, { max: 81.85, crit: 84.85 }),
      ],
    }),
    chip({
      id: "drivetemp-scsi-0-0",
      name: "drivetemp",
      title: "Drive",
      category: "storage",
      adapter: "SCSI adapter",
      readings: [temp("Drive", j(61, 0.5), 60, 70, { default_limits: true })],
    }),
    chip({
      id: "it8613-isa-0a30",
      name: "it8613",
      title: "Motherboard",
      category: "board",
      adapter: "ISA adapter",
      readings: [
        temp("System", j(39), 80, 90, { default_limits: true }),
        { kind: "fan", label: "CPU fan", value: Math.round(j(1840, 60)), unit: "RPM", min: 400, status: "ok" },
        { kind: "voltage", label: "Vcore", value: j(0.86, 0.02), unit: "V", status: "ok" },
        { kind: "voltage", label: "+3.3V", value: j(3.32, 0.02), unit: "V", min: 3.14, max: 3.47, status: "ok" },
        { kind: "voltage", label: "+12V", value: j(12.1, 0.05), unit: "V", min: 11.4, max: 12.6, status: "ok" },
      ],
    }),
    chip({
      id: "acpitz-acpi-0",
      name: "acpitz",
      title: "ACPI thermal zone",
      category: "board",
      adapter: "ACPI interface",
      readings: [temp("ACPI thermal zone", 27.8, 80, 90, { default_limits: true })],
    }),
    chip({
      id: "iwlwifi_1-virtual-0",
      name: "iwlwifi_1",
      title: "Network",
      category: "network",
      adapter: "Virtual device",
      readings: [temp("Network", j(44), 80, 90, { default_limits: true })],
    }),
  ];
  const all = chips.flatMap((c) => c.readings.map((r) => ({ c, r })));
  const temps = all.filter((x) => x.r.kind === "temperature" && x.r.value != null);
  const hot = temps.reduce((a, b) => ((b.r.value ?? 0) > (a.r.value ?? 0) ? b : a));
  const warnings = all.filter((x) => x.r.status === "warn").length;
  const critical = all.filter((x) => x.r.status === "crit").length;
  return {
    source: "lm-sensors",
    host_lm_sensors: true,
    arch: "x86_64",
    chips,
    summary: {
      cpu_temperature: chips[0].readings[0].value ?? undefined,
      hottest: { chip: hot.c.title, label: hot.r.label, value: hot.r.value ?? 0 },
      temperatures: temps.length,
      fans: all.filter((x) => x.r.kind === "fan").length,
      voltages: all.filter((x) => x.r.kind === "voltage").length,
      warnings,
      critical,
      status: critical ? "crit" : warnings ? "warn" : "ok",
    },
    read_at: new Date().toISOString(),
  };
}
