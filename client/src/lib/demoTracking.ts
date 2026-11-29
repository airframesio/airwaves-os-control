// Demo only (VITE_AIRWAVES_DEMO): radiosondes, distress beacons, mesh nodes
// and Iridium fixes around the demo station, so the map shows every data
// type. Never used with a real manager.

import { destination } from "@/lib/mapLayers";

/* eslint-disable @typescript-eslint/no-explicit-any */
export function demoExtraVehicles(center: { lat: number; lng: number }): any[] {
  const at = (bearing: number, km: number) => {
    const [lat, lng] = destination(center, bearing, km * 1000);
    return { lat, lng };
  };
  const trail = (bearing: number, km: number, drift: number) =>
    Array.from({ length: 12 }, (_, i) => {
      const [lat, lng] = destination(center, bearing + drift * (i / 11 - 1), km * (0.55 + (0.45 * i) / 11) * 1000);
      return [lat, lng] as [number, number];
    });
  return [
    {
      id: "demo-sonde-1",
      type: "sonde",
      callsign: "V2340517",
      subtype: "sonde",
      ...at(62, 46),
      alt: 61_200,
      vrate: 5.1,
      speed: 38,
      heading: 71,
      source: "Simulated sonde",
      trail: trail(62, 46, 6),
      details: { model: "RS41-SG", frequency: "403.000 MHz" },
    },
    {
      id: "demo-sonde-2",
      type: "sonde",
      callsign: "T1810844",
      subtype: "sonde",
      ...at(118, 92),
      alt: 18_400,
      vrate: -14.2,
      speed: 22,
      heading: 95,
      source: "Simulated sonde",
      trail: trail(118, 92, 9),
      details: { model: "DFM-17", frequency: "404.500 MHz" },
    },
    {
      id: "demo-sonde-3",
      type: "sonde",
      callsign: "V2330196",
      subtype: "sonde",
      ...at(200, 130),
      alt: 820,
      vrate: 0,
      seen: 1500,
      speed: 0,
      heading: 0,
      source: "Simulated sonde",
      details: { model: "RS41-SGP" },
    },
    {
      id: "demo-beacon-1",
      type: "beacon",
      callsign: "ADCD0228C500401",
      subtype: "sarsat",
      ...at(246, 70),
      speed: 0,
      heading: 0,
      source: "Simulated beacon",
      details: { protocol: "EPIRB, serial" },
    },
    ...[
      ["Ridge Repeater", "RDG", "RAK4631", 0, 330, 18],
      ["Harbor Base", "HBR", "Heltec V3", 1, 210, 9],
      ["KJ6ABC Pocket", "KJ6", "T-Echo", 2, 15, 24],
      ["Summit Relay", "SMT", "Station G2", 1, 95, 31],
    ].map(([name, short, hw, hops, bearing, km], i) => ({
      id: `demo-mesh-${i}`,
      type: "mesh",
      callsign: name,
      subtype: i === 2 ? "meshcore" : "meshtastic",
      ...at(bearing as number, km as number),
      speed: 0,
      heading: 0,
      source: "Simulated mesh",
      details: { short, hw, hops },
    })),
    {
      id: "demo-iridium-1",
      type: "iridium",
      callsign: "Iridium terminal",
      subtype: "3",
      ...at(280, 160),
      speed: 0,
      heading: 0,
      source: "Simulated Iridium",
    },
  ];
}
