// Demo mode only: a believable local picture around the demo station, so the
// Military page can be shown without a device. Never used when a manager answers.

import type { MilitaryAircraft, MilitaryOrbit, MilitaryResponse, MilitaryVessel } from "@/lib/api";
import { destination } from "@/lib/mapLayers";

type P = { lat: number; lng: number };

/** A path flown from (steps, turn per step) segments, one point every 30 s. */
function fly(start: P, heading: number, segs: [number, number][], kt: number): [number, number][] {
  let p = start;
  let h = heading;
  const out: [number, number][] = [[p.lat, p.lng]];
  for (const [n, turn] of segs) {
    for (let i = 0; i < n; i++) {
      h = (h + turn + 360) % 360;
      const [lat, lng] = destination(p, h, (kt * 30 * 1852) / 3600);
      p = { lat, lng };
      out.push([lat, lng]);
    }
  }
  return out;
}

const headingOf = (a: [number, number], b: [number, number]) => {
  const y = Math.sin(((b[1] - a[1]) * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180);
  const x =
    Math.cos((a[0] * Math.PI) / 180) * Math.sin((b[0] * Math.PI) / 180) -
    Math.sin((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.cos(((b[1] - a[1]) * Math.PI) / 180);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
};

function orbitOf(path: [number, number][], o: Partial<MilitaryOrbit>, now: number): MilitaryOrbit {
  const lat = path.reduce((s, p) => s + p[0], 0) / path.length;
  const lng = path.reduce((s, p) => s + p[1], 0) / path.length;
  return {
    kind: "orbit",
    shape: "racetrack",
    direction: "right",
    laps: 3,
    started: now - 3 * 3600,
    ended: now - 30,
    duration_minutes: 178,
    center_lat: lat,
    center_lng: lng,
    length_nm: 62,
    width_nm: 14,
    axis_bearing: 120,
    altitude_min: 25800,
    altitude_max: 26200,
    altitude_median: 26000,
    ground_speed: 410,
    path,
    ...o,
  };
}

export function demoMilitary(center: P): MilitaryResponse {
  const now = Math.floor(Date.now() / 1000);
  const at = (brg: number, km: number): P => {
    const [lat, lng] = destination(center, brg, km * 1000);
    return { lat, lng };
  };
  const dist = (p: P) => {
    const dLat = ((p.lat - center.lat) * Math.PI) / 180;
    const dLng = ((p.lng - center.lng) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos((center.lat * Math.PI) / 180) * Math.cos((p.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    return Math.round(2 * 3440.065 * Math.asin(Math.sqrt(a)) * 10) / 10;
  };

  // A tanker on a racetrack, an RC-135 circling, a C-17 passing through,
  // a VIP jet, a helicopter and a fighter pair.
  const lap: [number, number][] = [[28, 0], [12, 15], [28, 0], [12, 15]];
  const tankerPath = fly(at(300, 120), 120, [...lap, ...lap, ...lap, [10, 0]], 410);
  const circle = fly(at(40, 150), 0, [[96, -7.5]], 330);
  const c17 = fly(at(200, 260), 20, [[60, 0]], 440);
  const vip = fly(at(250, 90), 70, [[30, 0.5]], 460);
  const helo = fly(at(150, 30), 300, [[25, 2]], 120);
  const fighter = fly(at(80, 60), 210, [[10, 0], [8, 20], [12, 0]], 380);

  const ac = (
    id: string,
    callsign: string,
    type: string,
    role: string,
    country: string,
    path: [number, number][],
    alt: number,
    speed: number,
    extra: Partial<MilitaryAircraft> = {},
  ): MilitaryAircraft => {
    const last = path[path.length - 1];
    const pos = { lat: last[0], lng: last[1] };
    return {
      id,
      callsign,
      aircraft_type: type,
      registration: null,
      country,
      role,
      reason: "decoder",
      lat: pos.lat,
      lng: pos.lng,
      altitude: alt,
      speed,
      heading: headingOf(path[path.length - 2], last),
      squawk: null,
      distance_nm: dist(pos),
      first_seen: now - path.length * 30,
      last_seen: now - 4,
      track: path.slice(-180).map(([a, b]) => [a, b, alt] as [number, number, number]),
      ...extra,
    };
  };

  const tankerOrbit = orbitOf(tankerPath.slice(0, -10), {}, now);
  const isrOrbit = orbitOf(circle.slice(-48), {
    shape: "circle",
    direction: "left",
    laps: 2,
    started: now - 48 * 60,
    duration_minutes: 48,
    length_nm: 25,
    width_nm: 23,
    axis_bearing: 10,
    altitude_min: 29000,
    altitude_max: 31000,
    altitude_median: 30000,
    ground_speed: 330,
  }, now);

  const aircraft: MilitaryAircraft[] = [
    ac("ae04c5", "QUID47", "K35R", "tanker", "United States", tankerPath, 26000, 410, { orbit: tankerOrbit, squawk: "4642" }),
    ac("43c6a2", "RRR6574", "A332", "tanker", "United Kingdom", fly(at(320, 200), 90, [[40, 0]], 450), 31000, 450, { reason: "address_block", aircraft_type: "A332" }),
    ac("ae01c7", "JAKE11", "R135", "isr", "United States", circle, 30000, 330, { orbit: isrOrbit }),
    ac("ae1461", "RCH871", "C17", "airlift", "United States", c17, 34000, 440),
    ac("adfdf9", "SAM44", "C32", "vip", "United States", vip, 39000, 460, { reason: "callsign" }),
    ac("ae5932", "PAT21", "H60", "helicopter", "United States", helo, 1500, 120),
    ac("3f6b1c", "GAF684", "EUFI", "fighter", "Germany", fighter, 22000, 380, { reason: "address_block" }),
    ac("a1b2c3", "N606GU", "C12", "other", "United States", fly(at(110, 45), 30, [[20, 0]], 250), 14000, 250, {
      reason: "watchlist",
      watch_label: "Guard C-12 on a civil address",
    }),
  ];

  const vessels: MilitaryVessel[] = [
    {
      mmsi: "211212000",
      name: "NAVY 211",
      country: "Germany",
      ...at(260, 40),
      speed: 14.2,
      heading: 95,
      length: 143,
      distance_nm: dist(at(260, 40)),
      first_seen: now - 5400,
      last_seen: now - 20,
      track: fly(at(260, 55), 95, [[40, 0]], 14).map(([a, b]) => [a, b, 0] as [number, number, number]),
    },
    {
      mmsi: "232003310",
      name: "WARSHIP 31",
      country: "United Kingdom",
      ...at(230, 70),
      speed: 0.1,
      heading: 0,
      length: 152,
      distance_nm: dist(at(230, 70)),
      first_seen: now - 20000,
      last_seen: now - 60,
      track: [],
    },
  ];

  const recent = aircraft.map((a) => ({
    kind: "aircraft" as const,
    id: a.id,
    callsign: a.callsign,
    callsigns: [a.callsign],
    registration: a.registration,
    aircraft_type: a.aircraft_type,
    country: a.country,
    role: a.role,
    reason: a.reason,
    first_seen: a.first_seen,
    last_seen: a.last_seen,
    max_altitude: a.altitude,
    closest_nm: a.distance_nm,
    orbits: a.orbit ? 1 : 0,
    current: true,
  }));
  recent.push(
    { kind: "aircraft", id: "ae0412", callsign: "FORTE10", callsigns: ["FORTE10"], registration: null, aircraft_type: "Q4", country: "United States", role: "uav", reason: "decoder", first_seen: now - 9 * 3600, last_seen: now - 5 * 3600, max_altitude: 53000, closest_nm: 61.3, orbits: 2, current: false },
    { kind: "aircraft", id: "ae07e1", callsign: "SNTRY60", callsigns: ["SNTRY60"], registration: null, aircraft_type: "E3CF", country: "United States", role: "isr", reason: "decoder", first_seen: now - 14 * 3600, last_seen: now - 11 * 3600, max_altitude: 29000, closest_nm: 88.4, orbits: 1, current: false },
    { kind: "aircraft", id: "ae49d2", callsign: "BOLT31", callsigns: ["BOLT31", "BOLT31A"], registration: null, aircraft_type: "KC46", country: "United States", role: "tanker", reason: "decoder", first_seen: now - 20 * 3600, last_seen: now - 18 * 3600, max_altitude: 24000, closest_nm: 33.9, orbits: 1, current: false },
  );
  for (const v of vessels) {
    recent.push({ kind: "vessel", id: v.mmsi, callsign: v.name, callsigns: [v.name], registration: null, aircraft_type: null, country: v.country, role: null, reason: null, first_seen: v.first_seen, last_seen: v.last_seen, max_altitude: null, closest_nm: v.distance_nm, orbits: 0, current: true } as any);
  }
  recent.sort((a, b) => b.last_seen - a.last_seen);

  const orbits = [
    { ...tankerOrbit, id: "ae04c5", callsign: "QUID47", aircraft_type: "K35R", role: "tanker", active: true },
    { ...isrOrbit, id: "ae01c7", callsign: "JAKE11", aircraft_type: "R135", role: "isr", active: true },
    {
      ...orbitOf(fly(at(10, 110), 0, [[80, -9]], 320).slice(-40), { shape: "circle", direction: "left", laps: 6, length_nm: 30, width_nm: 28, altitude_median: 53000, altitude_min: 52000, altitude_max: 54000, duration_minutes: 260, started: now - 9 * 3600, ended: now - 5 * 3600, ground_speed: 320 }, now),
      id: "ae0412", callsign: "FORTE10", aircraft_type: "Q4", role: "uav", active: false,
    },
    {
      ...orbitOf(fly(at(330, 140), 60, [...lap, ...lap], 360).slice(0, 80), { laps: 4, length_nm: 70, width_nm: 15, altitude_median: 29000, altitude_min: 29000, altitude_max: 29000, duration_minutes: 165, started: now - 14 * 3600, ended: now - 11 * 3600 - 600, ground_speed: 360 }, now),
      id: "ae07e1", callsign: "SNTRY60", aircraft_type: "E3CF", role: "isr", active: false,
    },
  ];

  return {
    generated_at: now,
    sampled_at: now - 3,
    station: [center.lat, center.lng],
    aircraft_source: true,
    ais_source: true,
    aircraft,
    vessels,
    orbits,
    recent,
    watchlist: [{ hex: "a1b2c3", label: "Guard C-12 on a civil address" }],
  };
}
