/**
 * Pulls the fields people look for (registration, flight, label, address,
 * position...) out of a decoded message's metadata. Each decoder reports
 * them in its own shape, so this knows the common ones:
 *
 * - xng: `{mode, signal: {rssi_db, snr_db, noise_db}, decode: {crc_ok},
 *   body: {type: "acars" | "mode_s" | "ais", ...}}`
 * - acarsdec: flat `{tail, flight, label, text, msgno, block_id, ack, level}`
 * - dumpvdl2: `{vdl2: {avlc: {src, acars: {reg, flight, label, msg_text}}}}`
 * - dumphfdl: `{hfdl: {lpdu: {hfnpdu: {acars: {...}}}}}`
 * - AIS-catcher: flat `{mmsi, shipname, lat, lon, speed, course}`
 */

export interface MessageFields {
  /** ACARS block, when the message carries one. */
  acars?: {
    label: string;
    sublabel?: string;
    text: string;
    mode?: string;
    blockId?: string;
    ack?: string;
    msgNum?: string;
  };
  tail?: string;
  flight?: string;
  /** ICAO 24-bit address, MMSI or VDL2 source address. */
  address?: string;
  addressKind?: "ICAO" | "MMSI" | "VDL2";
  callsign?: string;
  vesselName?: string;
  lat?: number;
  lon?: number;
  altitudeFt?: number;
  speedKt?: number;
  trackDeg?: number;
  squawk?: string;
  snrDb?: number;
  noiseDb?: number;
  crcOk?: boolean;
  /** Application layer xng already decoded (ADS-C, CPDLC...). */
  app?: unknown;
}

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : undefined;

const str = (v: unknown): string | undefined => {
  if (typeof v === "number") return String(v);
  if (typeof v !== "string") return undefined;
  const s = v.trim().replace(/^\.+/, "");
  return s ? s : undefined;
};

const num = (v: unknown): number | undefined => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};

function acarsFrom(a: Obj | undefined, textKey: string): MessageFields["acars"] | undefined {
  if (!a) return undefined;
  const label = str(a.label);
  if (!label) return undefined;
  return {
    label,
    sublabel: str(a.sublabel),
    text: typeof a[textKey] === "string" ? (a[textKey] as string) : "",
    mode: str(a.mode),
    blockId: str(a.block_id ?? a.blk_id),
    ack: str(a.ack),
    msgNum: str(a.msgno ?? a.msg_num),
  };
}

export function messageFields(metadata: unknown): MessageFields {
  const m = obj(metadata);
  if (!m) return {};
  const f: MessageFields = {};

  // xng
  const body = obj(m.body);
  if (body && typeof body.type === "string") {
    const signal = obj(m.signal);
    f.snrDb = num(signal?.snr_db);
    f.noiseDb = num(signal?.noise_db);
    const decode = obj(m.decode);
    if (typeof decode?.crc_ok === "boolean") f.crcOk = decode.crc_ok;
    if (body.type === "acars") {
      f.acars = acarsFrom(body, "text");
      f.tail = str(body.tail);
      f.flight = str(body.flight);
      if (body.app) f.app = body.app;
    } else if (body.type === "mode_s") {
      f.address = str(body.icao)?.toUpperCase();
      f.addressKind = f.address ? "ICAO" : undefined;
      f.callsign = str(body.callsign);
      f.altitudeFt = num(body.altitude_ft);
      f.squawk = str(body.squawk);
      f.lat = num(body.lat);
      f.lon = num(body.lon);
      f.speedKt = num(body.speed_kt);
      f.trackDeg = num(body.track_deg);
    } else if (body.type === "ais") {
      const mmsi = str(body.mmsi);
      if (mmsi) {
        f.address = mmsi;
        f.addressKind = "MMSI";
      }
      const d = obj(body.details);
      f.vesselName = str(d?.shipname ?? d?.name);
      f.callsign = str(d?.callsign);
      f.lat = num(d?.lat);
      f.lon = num(d?.lon);
      f.speedKt = num(d?.speed ?? d?.sog);
      f.trackDeg = num(d?.course ?? d?.cog);
    }
    return f;
  }

  // dumpvdl2
  const vdl2 = obj(m.vdl2);
  if (vdl2) {
    const avlc = obj(vdl2.avlc);
    const a = obj(avlc?.acars);
    f.acars = acarsFrom(a, "msg_text");
    f.tail = str(a?.reg);
    f.flight = str(a?.flight);
    const src = obj(avlc?.src);
    if (str(src?.addr) && src?.type === "Aircraft") {
      f.address = str(src.addr)!.toUpperCase();
      f.addressKind = "VDL2";
    }
    const sig = num(vdl2.sig_level);
    f.noiseDb = num(vdl2.noise_level);
    if (sig !== undefined && f.noiseDb !== undefined) {
      f.snrDb = Math.round((sig - f.noiseDb) * 10) / 10;
    }
    return f;
  }

  // dumphfdl
  const hfdl = obj(m.hfdl);
  if (hfdl) {
    const hfnpdu = obj(obj(hfdl.lpdu)?.hfnpdu);
    const a = obj(hfnpdu?.acars);
    f.acars = acarsFrom(a, "msg_text");
    f.tail = str(a?.reg);
    f.flight = str(a?.flight ?? hfnpdu?.flight_id);
    const pos = obj(hfnpdu?.pos);
    f.lat = num(pos?.lat);
    f.lon = num(pos?.lon);
    f.noiseDb = num(hfdl.noise_level);
    return f;
  }

  // AIS-catcher
  if (m.mmsi !== undefined) {
    f.address = str(m.mmsi);
    f.addressKind = "MMSI";
    f.vesselName = str(m.shipname);
    f.callsign = str(m.callsign);
    f.lat = num(m.lat);
    f.lon = num(m.lon);
    f.speedKt = num(m.speed);
    f.trackDeg = num(m.course);
    return f;
  }

  // acarsdec (flat)
  f.acars = acarsFrom(m, "text");
  f.tail = str(m.tail);
  f.flight = str(m.flight);
  if (str(m.icao)) {
    f.address = str(m.icao)!.toUpperCase();
    f.addressKind = "ICAO";
  }
  return f;
}

/** Carriers whose payload is ACARS and can go through acars-decoder. */
export const ACARS_MODES = new Set(["ACARS", "VDL2", "HFDL", "AERO", "SATCOM", "IRIDIUM", "INMARSAT"]);
