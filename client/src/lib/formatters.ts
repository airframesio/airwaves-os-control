/** Display names for message types the manager reports. */
const TYPE_LABELS: Record<string, string> = {
  acars: "ACARS",
  vdl2: "VDL2",
  hfdl: "HFDL",
  adsb: "ADS-B",
  uat: "UAT",
  ais: "AIS",
  iridium: "Iridium",
  "std-c": "Inmarsat STD-C",
  sonde: "Radiosonde",
  airband: "Airband",
  ism: "ISM",
  satellite: "Satellite",
};

export function messageTypeLabel(type: string): string {
  return TYPE_LABELS[type.toLowerCase()] ?? type.toUpperCase();
}

/** 1234 -> "1,234"; 12345 -> "12.3k"; 1234567 -> "1.2M". */
export function compactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return Math.round(n).toLocaleString("en-US");
}

/** A rate per minute, with one decimal below 10. */
export function perMinute(n: number): string {
  return n < 10 ? n.toFixed(1).replace(/\.0$/, "") : compactNumber(n);
}

export function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

/** A node's name for use inside a sentence: the local node is "this device". */
export function nodeInSentence(name: string): string {
  return name === "This device" ? "this device" : name;
}
