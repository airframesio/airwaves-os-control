/**
 * The xng setup model shared by the install flow and the Feed Airframes page:
 * what each mode does, frequency presets, and how choices become the app's
 * settings (XNG_MODES, XNG_CHANNELS, ...). The manager checks the same rules
 * (airwaves-manager src/xng.rs).
 */
import type { XngRadio } from "@/lib/api";
import { radioCapture } from "@/lib/sdrCapabilities";

export type ModeId =
  | "acars"
  | "vdl2"
  | "hfdl"
  | "adsb"
  | "uat"
  | "ads-l"
  | "airband"
  | "aero"
  | "iridium"
  | "std-c"
  | "ais"
  | "vdes"
  | "dsc"
  | "navtex"
  | "sonde"
  | "sarsat"
  | "vor"
  | "ils"
  | "dme"
  | "aprs"
  | "meshtastic"
  | "meshcore"
  | "pocsag"
  | "flex"
  | "eot"
  | "atcs"
  | "ft8"
  | "ft4"
  | "wspr"
  | "time"
  | "fanet"
  | "itc"
  | "rid-wifi"
  | "dji-droneid"
  | "drone-link"
  | "fpv"
  | "analog-video"
  | "ble"
  | "ble5"
  | "bt-classic";

/** How the mode picker groups the modes. */
export type ModeGroup = "aviation" | "satellite" | "marine" | "safety" | "navaids" | "radio" | "drones";

export const MODE_GROUPS: { id: ModeGroup; label: string; more?: boolean }[] = [
  { id: "aviation", label: "Aviation" },
  { id: "satellite", label: "Satellite" },
  { id: "marine", label: "Marine" },
  { id: "safety", label: "Weather and safety" },
  { id: "navaids", label: "Navaid monitoring", more: true },
  { id: "radio", label: "Amateur, mesh, paging and rail", more: true },
  { id: "drones", label: "Drones and Bluetooth (HackRF)", more: true },
];

/** Where a mode's results go when sharing is on. */
export type Destination = "airframes" | "atc" | "local";

export interface Preset {
  id: string;
  label: string;
  hint?: string;
  /** MHz with three or four decimals; empty = xng's own plan. */
  channels: string[];
}

export interface ModeInfo {
  id: ModeId;
  label: string;
  short: string;
  band: string;
  description: string;
  destination: Destination;
  group: ModeGroup;
  /** Antenna or radio the mode needs beyond a basic VHF setup. */
  needs?: string;
  /** No built-in plan: the radio needs its own channel list. */
  channelsRequired?: boolean;
  /** What to type when the channels are the user's own. */
  channelHint?: string;
  /** Where its channels may sit (MHz). */
  range?: [number, number];
  /** Whole-capture modes take no channel list. */
  wideband?: boolean;
  /** Channels one capture holds (MHz). */
  span?: number;
  presets?: Preset[];
  /** Custom channel lists allowed. */
  custom?: boolean;
  gainHint?: string;
}

const AUTO_PRESET: Preset = {
  id: "auto",
  label: "Automatic",
  hint: "xng listens on the busiest channels of its built-in plan.",
  channels: [],
};

function weakSignalMode(
  id: "ft8" | "ft4" | "wspr",
  description: string,
  low: number,
  forty: string,
  twenty: string,
): ModeInfo {
  return {
    id,
    group: "radio",
    label: id.toUpperCase(),
    short: id.toUpperCase(),
    band: `${low} to 29.7 MHz`,
    description,
    destination: "local",
    needs: "An HF receiver and antenna, with the device clock synchronized.",
    span: 0.6,
    range: [low, 29.7],
    custom: true,
    channelHint: `USB dial frequency in MHz, for example ${twenty}`,
    presets: [
      { ...AUTO_PRESET, hint: "Let xng select a band from its dial frequencies." },
      { id: "40m", label: `40 m · ${forty} MHz`, channels: [forty] },
      { id: "20m", label: `20 m · ${twenty} MHz`, channels: [twenty] },
    ],
  };
}

export const MODES: ModeInfo[] = [
  {
    id: "acars",
    group: "aviation",
    label: "ACARS",
    short: "ACARS",
    band: "129 to 132 MHz",
    description: "Text messages between aircraft and airlines on VHF. The most common place to start.",
    range: [118, 137],
    destination: "airframes",
    span: 1.9,
    custom: true,
    presets: [
      AUTO_PRESET,
      {
        id: "core",
        label: "Core channels",
        hint: "131.550 worldwide, plus the busiest US and European channels.",
        channels: ["130.025", "131.125", "131.550", "131.725"],
      },
      {
        id: "na",
        label: "North America",
        channels: ["130.025", "130.425", "130.450", "131.125", "131.550"],
      },
      {
        id: "eu",
        label: "Europe",
        channels: ["131.525", "131.550", "131.725", "131.825", "131.850"],
      },
    ],
  },
  {
    id: "vdl2",
    group: "aviation",
    label: "VDL Mode 2",
    short: "VDL2",
    band: "136.6 to 137 MHz",
    description: "The faster digital successor to ACARS, busy near airports and along airways.",
    range: [136, 137.5],
    destination: "airframes",
    span: 1.9,
    custom: true,
    presets: [
      { ...AUTO_PRESET, hint: "All seven common VDL2 channels; one radio hears them all." },
      {
        id: "eu",
        label: "Europe",
        channels: ["136.725", "136.775", "136.875", "136.975"],
      },
      {
        id: "na",
        label: "North America",
        channels: ["136.650", "136.700", "136.800", "136.975"],
      },
    ],
  },
  {
    id: "hfdl",
    group: "aviation",
    label: "HFDL",
    short: "HFDL",
    band: "3 to 22 MHz",
    description: "Long-range HF data link, heard over oceans and far beyond line of sight.",
    needs: "An HF antenna, and a radio that tunes HF (Airspy HF+, SDRplay, RTL-SDR Blog V4).",
    range: [2.8, 22],
    destination: "airframes",
    span: 0.6,
    custom: true,
    presets: [
      { ...AUTO_PRESET, hint: "xng picks a band from its plan." },
      { id: "5", label: "5.5 MHz", hint: "Best at night.", channels: ["5.502", "5.508", "5.514", "5.529", "5.538", "5.544", "5.547", "5.583", "5.589", "5.622", "5.652", "5.655", "5.720"] },
      { id: "6", label: "6.6 MHz", hint: "Best at night.", channels: ["6.529", "6.532", "6.535", "6.559", "6.565", "6.589", "6.596", "6.619", "6.646", "6.652", "6.661", "6.712"] },
      { id: "8", label: "8.9 MHz", hint: "Busy around the clock.", channels: ["8.825", "8.834", "8.843", "8.885", "8.886", "8.894", "8.912", "8.921", "8.927", "8.936", "8.939", "8.942", "8.948", "8.957", "8.977"] },
      { id: "10", label: "10 MHz", hint: "Busy around the clock.", channels: ["10.027", "10.030", "10.060", "10.063", "10.066", "10.075", "10.081", "10.084", "10.087", "10.093"] },
      { id: "11", label: "11.3 MHz", hint: "Best by day.", channels: ["11.184", "11.306", "11.312", "11.318", "11.321", "11.327", "11.348", "11.354", "11.384", "11.387"] },
      { id: "13", label: "13.3 MHz", hint: "Best by day.", channels: ["13.264", "13.270", "13.276", "13.303", "13.312", "13.315", "13.321", "13.324", "13.342", "13.351", "13.354"] },
      { id: "17", label: "17.9 MHz", hint: "Best by day.", channels: ["17.901", "17.912", "17.916", "17.919", "17.922", "17.928", "17.934", "17.958", "17.967", "17.985"] },
      { id: "21", label: "21.9 MHz", hint: "Daytime, high in the solar cycle.", channels: ["21.928", "21.931", "21.934", "21.937", "21.949", "21.955", "21.982", "21.990", "21.997"] },
    ],
  },
  {
    id: "adsb",
    group: "aviation",
    label: "ADS-B",
    short: "ADS-B",
    band: "1090 MHz",
    description: "Aircraft positions for the map on this device. Not shared with Airframes; add an ADS-B network under Feeds.",
    destination: "local",
    wideband: true,
    gainHint: "ADS-B usually decodes best between 35 and 45 dB. Automatic is a safe start.",
  },
  {
    id: "uat",
    group: "aviation",
    label: "UAT",
    short: "UAT",
    band: "978 MHz",
    description: "US general aviation positions and FIS-B weather, on this device's map.",
    destination: "local",
    wideband: true,
    gainHint: "Like ADS-B, UAT likes a fairly high gain. Automatic is a safe start.",
  },
  {
    id: "ais",
    group: "marine",
    label: "AIS",
    short: "AIS",
    band: "162 MHz",
    description: "Ship positions and voyages, on the map and shared with Airframes.",
    range: [156, 163],
    destination: "airframes",
    presets: [{ ...AUTO_PRESET, hint: "Channels A and B, 161.975 and 162.025 MHz." }],
  },
  {
    id: "iridium",
    group: "satellite",
    label: "Iridium",
    short: "Iridium",
    band: "1626 MHz",
    description: "Satellite ACARS and messages from the Iridium network.",
    range: [1616, 1627],
    needs: "An L-band antenna with a clear view of the sky, ideally with an LNA.",
    destination: "airframes",
  },
  {
    id: "std-c",
    group: "satellite",
    label: "Inmarsat STD-C",
    short: "STD-C",
    band: "1537 to 1542 MHz",
    description: "Maritime safety broadcasts (SafetyNET and FleetNET) from Inmarsat.",
    range: [1525, 1559],
    needs: "An L-band patch antenna and LNA pointed at an Inmarsat satellite.",
    destination: "local",
  },
  {
    id: "sonde",
    group: "safety",
    label: "Radiosondes",
    short: "Sondes",
    band: "400 to 406 MHz",
    description: "Weather balloon telemetry, on the map and shared with Airframes.",
    range: [400, 406],
    destination: "airframes",
    span: 1.9,
    custom: true,
    presets: [{ ...AUTO_PRESET, hint: "402.7 to 405 MHz, where most launches transmit." }],
  },
  {
    id: "airband",
    group: "aviation",
    label: "Airband voice",
    short: "ATC",
    band: "118 to 137 MHz",
    description:
      "Listen to tower, approach and other ATC channels near you, and optionally stream them. Set several radios to airband to cover more channels.",
    destination: "atc",
  },
  {
    id: "ads-l",
    group: "aviation",
    label: "ADS-L",
    short: "ADS-L",
    band: "868 MHz",
    description: "Electronic conspicuity from gliders, paragliders, drones and other light aircraft in Europe, on this device's map.",
    destination: "local",
    needs: "An 868 MHz antenna.",
    span: 1.6,
    range: [868, 868.6],
    presets: [{ ...AUTO_PRESET, hint: "868.2 MHz, the SRD860 channel." }],
  },
  {
    id: "aero",
    group: "satellite",
    label: "Inmarsat Aero",
    short: "Aero",
    band: "1545 to 1547 MHz",
    description:
      "Satellite ACARS, ADS-C and CPDLC from aircraft over oceans and remote areas, via Inmarsat Classic Aero. Shared with Airframes.",
    destination: "airframes",
    needs: "An L-band patch antenna and LNA pointed at an Inmarsat satellite.",
    channelsRequired: true,
    channelHint:
      "Enter the P-channel frequencies of the Inmarsat satellite in view, like 1545.880 and 1546.045. Pick ones within 1.9 MHz of each other.",
    custom: true,
    span: 1.9,
    range: [1525, 1559],
    presets: [],
    gainHint: "L-band signals are weak; a high gain after a good LNA usually works best.",
  },
  {
    id: "vdes",
    group: "marine",
    label: "VDES messages",
    short: "VDES",
    band: "161.950 and 162.000 MHz",
    description: "Application-specific messages from ships and shore stations on the VDES channels next to AIS.",
    destination: "local",
    range: [161.9, 162.1],
    presets: [{ ...AUTO_PRESET, hint: "ASM channels 1 and 2, 161.950 and 162.000 MHz." }],
  },
  {
    id: "dsc",
    group: "marine",
    label: "DSC",
    short: "DSC",
    band: "2 to 17 MHz",
    description: "Digital Selective Calling: distress alerts and calls between ships and coast stations on MF and HF.",
    destination: "local",
    needs: "An HF antenna, and a radio that tunes HF.",
    span: 0.6,
    range: [2.1, 16.9],
    custom: true,
    presets: [{ ...AUTO_PRESET, hint: "2187.5 kHz, the MF distress and calling channel." }],
  },
  {
    id: "navtex",
    group: "marine",
    label: "NAVTEX",
    short: "NAVTEX",
    band: "490 and 518 kHz",
    description: "Navigational and weather warnings broadcast to ships near the coast.",
    destination: "local",
    needs: "A long-wire or loop antenna for 518 kHz, and a radio that tunes MF (Airspy HF+, SDRplay, RTL-SDR Blog V4).",
    span: 0.6,
    range: [0.49, 0.52],
    presets: [{ ...AUTO_PRESET, hint: "518 kHz international and 490 kHz national broadcasts." }],
  },
  {
    id: "sarsat",
    group: "safety",
    label: "COSPAS-SARSAT",
    short: "SARSAT",
    band: "406 MHz",
    description: "406 MHz distress beacons (ELT, EPIRB and PLB): beacon ID and position, flagged on the map.",
    destination: "local",
    range: [406, 406.1],
    presets: [{ ...AUTO_PRESET, hint: "406.025 to 406.037 MHz beacon channels." }],
  },
  {
    id: "vor",
    group: "navaids",
    label: "VOR",
    short: "VOR",
    band: "108 to 118 MHz",
    description: "Monitor nearby VOR beacons: ident, status and the radial this receiver sits on. Not for navigation.",
    destination: "local",
    channelsRequired: true,
    channelHint: "Enter the frequencies of VORs in range, like 113.050 and 112.950, within 1.9 MHz of each other.",
    custom: true,
    span: 1.9,
    range: [108, 118],
    presets: [],
  },
  {
    id: "ils",
    group: "navaids",
    label: "ILS",
    short: "ILS",
    band: "108 to 112 and 329 to 335 MHz",
    description: "Monitor localizers and glide slopes of a nearby airport: ident, DDM and status. Not for navigation.",
    destination: "local",
    channelsRequired: true,
    channelHint:
      "Enter localizer frequencies (like 110.100 and 110.300) or glide slope frequencies (like 334.400). One radio covers 1.9 MHz, so localizers and glide slopes need a radio each.",
    custom: true,
    span: 1.9,
    range: [108.1, 335.4],
    presets: [],
  },
  {
    id: "dme",
    group: "navaids",
    label: "DME / TACAN",
    short: "DME",
    band: "962 to 1213 MHz",
    description: "Monitor DME and TACAN ground stations: reply rate, ident and the paired VOR or ILS. Not for navigation.",
    destination: "local",
    channelsRequired: true,
    channelHint: "Enter DME reply frequencies, like 1151.000 and 1152.000, within 1.9 MHz of each other.",
    custom: true,
    span: 1.9,
    range: [962, 1213],
    presets: [],
  },
  {
    id: "aprs",
    group: "radio",
    label: "APRS",
    short: "APRS",
    band: "144 to 146 MHz",
    description: "Amateur radio positions, weather and messages, including the ISS digipeater, on this device's map.",
    destination: "local",
    range: [144.3, 146],
    presets: [{ ...AUTO_PRESET, hint: "Every region's 2 m APRS channel, 144.390 to 145.825 MHz, in one capture." }],
  },
  {
    id: "meshtastic",
    group: "radio",
    label: "Meshtastic",
    short: "Meshtastic",
    band: "868 or 915 MHz",
    description: "Text, positions and telemetry from Meshtastic LoRa nodes on the public channel, on this device's map.",
    destination: "local",
    needs: "An antenna for your region's LoRa band.",
    span: 1.6,
    range: [863, 928],
    custom: true,
    presets: [
      { ...AUTO_PRESET, label: "Americas", hint: "LongFast on 906.875 MHz." },
      { id: "eu", label: "Europe", hint: "LongFast on 869.525 MHz.", channels: ["869.525"] },
    ],
  },
  {
    id: "meshcore",
    group: "radio",
    label: "MeshCore",
    short: "MeshCore",
    band: "868 or 915 MHz",
    description: "Adverts and public channel messages from MeshCore LoRa nodes.",
    destination: "local",
    needs: "An antenna for your region's LoRa band.",
    span: 1.6,
    range: [863, 928],
    custom: true,
    presets: [{ ...AUTO_PRESET, label: "Americas", hint: "910.525 MHz. Outside the Americas, enter your region's channel with Custom." }],
  },
  {
    id: "fanet",
    group: "radio",
    label: "FANET",
    short: "FANET",
    band: "868 or 921 MHz",
    description: "Paragliders, hang gliders, UAVs and weather stations sharing positions over LoRa, on this device's map.",
    destination: "local",
    needs: "An antenna for your region's LoRa band.",
    span: 1.6,
    range: [863, 928],
    custom: true,
    presets: [{ ...AUTO_PRESET, hint: "868.2 MHz in Europe and 920.8 MHz elsewhere, as xng's plan picks for this radio." }],
  },
  {
    id: "pocsag",
    group: "radio",
    label: "POCSAG pagers",
    short: "POCSAG",
    band: "138 to 931 MHz",
    description: "Pager messages on POCSAG networks.",
    destination: "local",
    range: [138, 932],
    custom: true,
    presets: [{ ...AUTO_PRESET, hint: "Common US and European pager channels. Add your local ones with Custom." }],
  },
  {
    id: "flex",
    group: "radio",
    label: "FLEX pagers",
    short: "FLEX",
    band: "929 to 931 MHz",
    description: "Pager messages on FLEX networks, mostly in North America.",
    destination: "local",
    range: [929, 932],
    custom: true,
    presets: [{ ...AUTO_PRESET, hint: "929 and 931 MHz." }],
  },
  {
    id: "eot",
    group: "radio",
    label: "Rail end of train",
    short: "EOT",
    band: "452 and 457 MHz",
    description: "Telemetry from North American end-of-train and head-of-train devices: brake pressure and motion.",
    destination: "local",
    range: [452.9, 458],
    presets: [{ ...AUTO_PRESET, hint: "457.9375 and 452.9375 MHz." }],
  },
  {
    id: "atcs",
    group: "radio",
    label: "Rail ATCS",
    short: "ATCS",
    band: "896 to 936 MHz",
    description: "Advanced Train Control System data radio used by North American railroads.",
    destination: "local",
    range: [896, 936],
    custom: true,
    presets: [AUTO_PRESET],
  },
  {
    id: "itc",
    group: "radio",
    label: "Rail ITC (PTC)",
    short: "ITC",
    band: "220 MHz",
    description: "The 220 MHz radio North American railroads use for Positive Train Control: wayside signal status, base station beacons and time.",
    destination: "local",
    range: [219.5, 223.1],
    presets: [{ ...AUTO_PRESET, hint: "The common ITC base channels near 220.1 MHz." }],
  },
  weakSignalMode("ft8", "Decode amateur radio contacts in 15-second intervals.", 1.8, "7.074", "14.074"),
  weakSignalMode("ft4", "Decode short amateur radio contest exchanges.", 3.5, "7.0475", "14.080"),
  weakSignalMode("wspr", "Hear low-power propagation beacons in two-minute intervals.", 1.8, "7.0386", "14.0956"),
  {
    id: "time",
    group: "radio",
    label: "Time signals",
    short: "Time",
    band: "2.5 to 20 MHz",
    description: "Time and frequency stations such as WWV, WWVH and CHU: decoded time and how well they come in.",
    destination: "local",
    needs: "An HF antenna, and a radio that tunes HF.",
    span: 0.6,
    range: [2.5, 20],
    presets: [{ ...AUTO_PRESET, hint: "CHU and WWV, which xng picks by what this radio can tune." }],
  },

  {
    id: "rid-wifi",
    group: "drones",
    label: "Drone Remote ID (Wi-Fi)",
    short: "Remote ID",
    band: "2.4 GHz",
    description: "Drones broadcasting Remote ID in Wi-Fi beacons and NAN: serial, position, height and the operator's location, on xng's Drones view.",
    destination: "local",
    wideband: true,
    needs: "A HackRF and a 2.4 GHz antenna, on a radio of its own.",
  },
  {
    id: "dji-droneid",
    group: "drones",
    label: "DJI DroneID",
    short: "DroneID",
    band: "2.4 and 5.8 GHz",
    description: "DJI drones' own DroneID bursts, with the drone's and pilot's positions.",
    destination: "local",
    wideband: true,
    needs: "A HackRF and a 2.4/5.8 GHz antenna, on a radio of its own.",
  },
  {
    id: "drone-link",
    group: "drones",
    label: "Drone control links",
    short: "Drone links",
    band: "2.4 GHz",
    description: "Encrypted drone control and video links (OcuSync, ELRS and others) found by their signal, plus Remote ID and maker-named Wi-Fi and Bluetooth drones in the same pass.",
    destination: "local",
    wideband: true,
    needs: "A HackRF and a 2.4 GHz antenna, on a radio of its own.",
  },
  {
    id: "fpv",
    group: "drones",
    label: "FPV video transmitters",
    short: "FPV",
    band: "5.8 GHz",
    description: "Analog FPV video transmitters on the 5.8 GHz racing and freestyle channels.",
    destination: "local",
    wideband: true,
    needs: "A HackRF and a 5.8 GHz antenna, on a radio of its own.",
  },
  {
    id: "analog-video",
    group: "drones",
    label: "Analog drone video",
    short: "Analog video",
    band: "5.8 GHz",
    description: "Watch analog PAL or NTSC drone video live in xng's web interface.",
    destination: "local",
    wideband: true,
    needs: "A HackRF and a 5.8 GHz antenna, on a radio of its own.",
  },
  {
    id: "ble",
    group: "drones",
    label: "Bluetooth LE",
    short: "BLE",
    band: "2.4 GHz",
    description: "Bluetooth Low Energy advertising: trackers, beacons, phones and drones broadcasting Remote ID over Bluetooth.",
    destination: "local",
    wideband: true,
    needs: "A HackRF and a 2.4 GHz antenna, on a radio of its own.",
  },
  {
    id: "ble5",
    group: "drones",
    label: "Bluetooth 5 long range",
    short: "BLE 5",
    band: "2.4 GHz",
    description: "Bluetooth 5 extended advertising and long range (Coded PHY), used by newer Remote ID modules.",
    destination: "local",
    wideband: true,
    needs: "A HackRF and a 2.4 GHz antenna, on a radio of its own.",
  },
  {
    id: "bt-classic",
    group: "drones",
    label: "Bluetooth Classic",
    short: "BT Classic",
    band: "2.4 GHz",
    description: "Bluetooth Classic (BR/EDR) devices nearby.",
    destination: "local",
    wideband: true,
    needs: "A HackRF and a 2.4 GHz antenna, on a radio of its own.",
  },
];

export const modeInfo = (id: string | null | undefined): ModeInfo | undefined =>
  MODES.find((m) => m.id === id);

/** Another mode sharing a radio's capture. */
export interface ExtraMode {
  mode: ModeId;
  /** "auto", a preset id, or "custom". */
  preset: string;
  channels: string[];
}

/** What the user chose for one radio. */
export interface RadioPlan {
  use: boolean;
  mode: ModeId;
  /** "auto", a preset id, or "custom". */
  preset: string;
  channels: string[];
  /** dB, or null for automatic gain. */
  gain: number | null;
  /** More modes on the same radio, when they fit its capture. */
  extra: ExtraMode[];
}

/** Most modes one radio runs at once (the manager's MAX_MODES_PER_RADIO). */
export const MAX_MODES_PER_RADIO = 4;

/**
 * Where each mode's channels sit (MHz), as the manager plans them
 * (airwaves-manager xng.rs mode_band_mhz). Narrower than ModeInfo.range,
 * which is where custom channels may go.
 */
export const MODE_BAND: Partial<Record<ModeId, [number, number]>> = {
  airband: [118, 137],
  acars: [129, 132],
  vdl2: [136.6, 137],
  hfdl: [2.9, 22],
  ais: [161.9, 162.1],
  iridium: [1616, 1627],
  "std-c": [1537, 1542],
  sonde: [400, 406],
  aero: [1525, 1559],
  "ads-l": [868, 868.6],
  vdes: [161.9, 162.1],
  dsc: [2.1, 16.9],
  navtex: [0.49, 0.52],
  sarsat: [406, 406.1],
  vor: [108, 118],
  ils: [108.1, 335.4],
  dme: [962, 1213],
  aprs: [144.3, 146],
  meshtastic: [863, 928],
  meshcore: [863, 928],
  pocsag: [138, 932],
  flex: [929, 932],
  eot: [452.9, 458],
  atcs: [896, 936],
  ft8: [1.8, 29.7],
  ft4: [3.5, 29.7],
  wspr: [1.8, 29.7],
  time: [2.5, 20],
  fanet: [868, 921],
  itc: [219.5, 223.1],
  "rid-wifi": [2400, 2483.5],
  "drone-link": [2400, 2483.5],
  "dji-droneid": [2399, 5832],
  fpv: [5645, 5945],
  "analog-video": [5645, 5945],
  ble: [2402, 2480],
  ble5: [2402, 2480],
  "bt-classic": [2402, 2480],
};

/** Modes that find drones; Airframes gets them only with drone sharing on. */
export const DRONE_MODES: ModeId[] = ["rid-wifi", "dji-droneid", "drone-link", "fpv", "analog-video"];

/**
 * Pairs that often share a radio, best first: suggested on the radio when
 * they fit its capture.
 */
export const GOOD_COMPANIONS: Partial<Record<ModeId, ModeId[]>> = {
  acars: ["vdl2", "airband"],
  vdl2: ["acars", "airband"],
  airband: ["acars", "vdl2"],
  ais: ["vdes"],
  vdes: ["ais"],
  sonde: ["sarsat"],
  sarsat: ["sonde"],
  "ads-l": ["meshtastic", "meshcore", "fanet"],
  fanet: ["ads-l", "meshtastic"],
  meshtastic: ["meshcore", "ads-l"],
  meshcore: ["meshtastic", "ads-l"],
  aero: ["std-c"],
  "std-c": ["aero"],
  pocsag: ["flex"],
  flex: ["pocsag"],
  hfdl: ["dsc", "time"],
};

/** Modes that can share a capture: not whole-capture ones. */
export const canShare = (mode: ModeId) => !modeInfo(mode)?.wideband;

export interface RadioFit {
  /** Lowest and highest frequency the radio needs (MHz). */
  lo: number;
  hi: number;
  span: number;
  usable: number;
  fits: boolean;
}

type ModeChannels = { mode: ModeId; channels: string[] };

/**
 * Where a mode's channels will sit: its own, else (plan modes) the part of
 * its band nearest `near`, as xng picks them. Airband before its channels
 * are picked takes no room yet.
 */
function extent(
  m: ModeChannels,
  near: number | null,
  airband: string[] = [],
  room: { lo: number; hi: number; usable: number } | null = null,
): [number, number] | null {
  const listed = (m.mode === "airband" ? airband : m.channels).map(Number).filter(Number.isFinite);
  if (listed.length) return [Math.min(...listed), Math.max(...listed)];
  // Airband before its channels are picked: it needs about 1 MHz of ATC
  // channels beside the other modes, and only inside the airband.
  if (m.mode === "airband") {
    if (!room) return null;
    if (room.hi < 118 || room.lo > 137) return [Math.min(room.lo, 136), Math.max(room.hi, 119)];
    return [room.lo, room.hi + 1];
  }
  const band = MODE_BAND[m.mode];
  if (!band) return null;
  const [lo, hi] = band;
  const own = Math.min(hi - lo, modeInfo(m.mode)?.span ?? 1.9);
  if (near != null && room) {
    // xng takes every plan channel that fits: the whole band when it does.
    if (Math.max(room.hi, hi) - Math.min(room.lo, lo) <= room.usable + 1e-9) return [lo, hi];
    const p = Math.min(hi, Math.max(lo, near));
    return [p, p];
  }
  return [lo, lo + own];
}

/**
 * How much of the radio's capture the plan's modes take (mirrors the
 * manager's check_shared_fit). `airband` is this radio's airband share.
 */
/** xng moves a shared capture's center 25 kHz off a channel on DC (MHz). */
export const SHARED_DC_MARGIN_MHZ = 0.05;

export function radioFit(radio: XngRadio, modes: ModeChannels[], airband: string[] = []): RadioFit {
  const usable = radioCapture(radio).usable_mhz - SHARED_DC_MARGIN_MHZ;
  const hasOwn = (m: ModeChannels) => (m.mode === "airband" ? airband.length > 0 : m.channels.length > 0);
  const ordered = [...modes.filter(hasOwn), ...modes.filter((m) => !hasOwn(m))];
  let lo = Infinity;
  let hi = -Infinity;
  for (const m of ordered) {
    const placed = Number.isFinite(lo);
    const e = extent(m, placed ? (lo + hi) / 2 : null, airband, placed ? { lo, hi, usable } : null);
    if (!e) continue;
    lo = Math.min(lo, e[0]);
    hi = Math.max(hi, e[1]);
  }
  if (!Number.isFinite(lo)) return { lo: 0, hi: 0, span: 0, usable, fits: true };
  const span = hi - lo;
  return { lo, hi, span, usable, fits: span <= usable + 1e-9 };
}

/** Every mode a plan runs on its radio, first mode first. */
export const planModes = (p: RadioPlan): ModeChannels[] => [
  { mode: p.mode, channels: p.channels },
  ...p.extra.map((e) => ({ mode: e.mode, channels: e.channels })),
];

/**
 * Modes that could join the plan on this radio, with whether they fit:
 * supported, able to share, not already there. Good companions first.
 */
export function companionOptions(radio: XngRadio, p: RadioPlan): { mode: ModeId; fit: RadioFit; suggested: boolean }[] {
  const have = new Set(planModes(p).map((m) => m.mode));
  if (!canShare(p.mode)) return [];
  const good = new Set(planModes(p).flatMap((m) => GOOD_COMPANIONS[m.mode] ?? []));
  return MODES.filter((m) => radio.modes.includes(m.id) && canShare(m.id) && !have.has(m.id) && !m.channelsRequired)
    .map((m) => {
      const fit = radioFit(radio, [...planModes(p), { mode: m.id, channels: [] }]);
      return { mode: m.id, fit, suggested: good.has(m.id) && fit.fits };
    })
    .filter((o) => o.fit.fits || good.has(o.mode))
    .sort((a, b) => Number(b.suggested) - Number(a.suggested) || Number(b.fit.fits) - Number(a.fit.fits));
}

export const SDR_TYPE_LABELS: Record<string, string> = {
  rtl_sdr: "RTL-SDR",
  airspy: "Airspy",
  airspy_hf: "Airspy HF+",
  hack_rf: "HackRF",
  sdr_play: "SDRplay",
  funcube_dongle: "FUNcube Dongle",
  unknown: "Unknown radio",
};

/** Highest gain the slider offers per radio type (dB). */
export const maxGain = (deviceType: string) =>
  deviceType === "airspy" ? 21 : deviceType === "hack_rf" ? 62 : 49.6;

/** Radios xng can take now (free, already xng's, or reclaimable). */
export const isUsable = (r: XngRadio) =>
  r.usage.state === "free" || r.usage.state === "xng" || r.usage.state === "reclaimable";

/** The preset whose channels match `channels`, else "custom". */
export function presetFor(mode: ModeId, channels: string[]): string {
  if (modeInfo(mode)?.channelsRequired) return "custom";
  if (channels.length === 0) return "auto";
  const key = [...channels].sort().join(",");
  const match = modeInfo(mode)?.presets?.find((p) => p.channels.length && [...p.channels].sort().join(",") === key);
  return match?.id ?? "custom";
}

/** The starting plan for a radio: what xng runs now, else the suggestion. */
export function initialPlan(r: XngRadio): RadioPlan {
  const current = r.current;
  const mode = (current?.mode && current.mode !== "off" ? current.mode : r.suggested_mode ?? r.modes[0] ?? "acars") as ModeId;
  const channels = current?.channels ?? [];
  return {
    // Free radios and xng's own start selected; others wait for the user.
    use: r.usage.state === "xng" ? current?.mode !== "off" : r.usage.state === "free" && r.modes.length > 0,
    mode,
    preset: presetFor(mode, channels),
    channels,
    gain: current?.gain ?? null,
    extra: (current?.extra ?? []).map((e) => ({
      mode: e.mode as ModeId,
      preset: presetFor(e.mode as ModeId, e.channels),
      channels: e.channels,
    })),
  };
}

/** Why a channel list doesn't fit its mode, or null. */
export function channelProblem(mode: ModeId, channels: string[]): string | null {
  const info = modeInfo(mode);
  if (!info) return null;
  if (channels.length === 0)
    return info.channelsRequired ? `${info.short} has no built-in channel plan: add the channels to listen to.` : null;
  const mhz = channels.map(Number);
  if (mhz.some((f) => !Number.isFinite(f))) return "Frequencies are in MHz, like 131.550.";
  if (info.range) {
    const [lo, hi] = info.range;
    const out = mhz.find((f) => f < lo - 0.5 || f > hi + 0.5);
    if (out !== undefined) return `${formatMhz(out)} MHz is outside ${info.short} (${lo} to ${hi} MHz).`;
  }
  // ILS is two bands, localizers and glide slopes, with nothing between them.
  if (mode === "ils") {
    const gap = mhz.find((f) => f > 112.5 && f < 328.6);
    if (gap !== undefined)
      return `${formatMhz(gap)} MHz is between the ILS localizer (108.1 to 111.95 MHz) and glide slope (329.15 to 335 MHz) bands.`;
  }
  const span = Math.max(...mhz) - Math.min(...mhz);
  const limit = info.span ?? 1.9;
  if (span > limit + 1e-9)
    return `These channels span ${span.toFixed(3)} MHz; one radio hears channels within ${limit} MHz of each other.`;
  return null;
}

/** MHz with three or four decimals, or four when the channel needs them (2.1875 for DSC). */
export const formatMhz = (n: number): string => {
  const three = n.toFixed(3);
  return Math.abs(Number(three) - n) > 1e-9 ? n.toFixed(4) : three;
};

export const normalizeMhz = (raw: string): string | null => {
  const n = Number(raw.trim().replace(/mhz$/i, ""));
  return Number.isFinite(n) && n > 0 ? formatMhz(n) : null;
};

/**
 * The xng settings for the plans. Radios not in `plans` (unplugged ones) keep
 * their saved entries from `previous` so unplugging doesn't lose them.
 */
export function buildRadioEnv(
  radios: XngRadio[],
  plans: Record<string, RadioPlan>,
  previous: { modes?: string; channels?: string } = {},
  forgotten: string[] = [],
): { XNG_MODES: string; XNG_CHANNELS: string } {
  const modes: string[] = [];
  const lists: string[] = [];
  const present = new Set(radios.flatMap((r) => [r.key, r.id]));
  for (const r of radios) {
    if (r.modes.length === 0) continue;
    const p = plans[r.id];
    if (!p) continue;
    // Radios another app keeps are left out, so xng skips them anyway.
    if (!isUsable(r)) continue;
    if (!p.use) {
      // A radio left with its app isn't xng's to turn off.
      if (r.usage.state !== "reclaimable") modes.push(`${r.key}=off`);
      continue;
    }
    const extra = canShare(p.mode) ? p.extra.filter((e) => e.mode !== p.mode) : [];
    const joined = [p.mode, ...extra.map((e) => e.mode)].join("+");
    modes.push(`${r.key}=${joined}${p.gain != null ? `@${Number(p.gain.toFixed(1))}` : ""}`);
    if (p.channels.length && p.mode !== "airband" && !modeInfo(p.mode)?.wideband) {
      lists.push(`${r.key}=${p.channels.join("/")}`);
    }
    for (const e of extra) {
      if (e.channels.length && e.mode !== "airband") lists.push(`${r.key}+${e.mode}=${e.channels.join("/")}`);
    }
  }
  const keep = (raw: string | undefined) =>
    (raw ?? "")
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter((s) => {
        const key = s.split("=")[0].trim().split("+")[0];
        return s && !present.has(key) && !forgotten.includes(key);
      });
  return {
    XNG_MODES: [...modes, ...keep(previous.modes)].join(", "),
    XNG_CHANNELS: [...lists, ...keep(previous.channels)].join(", "),
  };
}

const MODE_SUFFIXES = ["ACARS", "VDL2", "VDLM2", "HFDL", "AIS", "IRIDIUM", "AERO", "SONDE", "ATC", "SATCOM", "IRDM", "ADSB"];

/**
 * Base station idents from the account's stations: xng adds the mode
 * (XX-KSEA-ACARS), so the suffix comes off. Most used first.
 */
export function baseStationIds(idents: (string | null | undefined)[]): string[] {
  const counts = new Map<string, number>();
  for (const raw of idents) {
    const ident = (raw ?? "").trim().toUpperCase();
    if (!ident) continue;
    const parts = ident.split("-");
    const base = parts.length > 1 && MODE_SUFFIXES.includes(parts[parts.length - 1]) ? parts.slice(0, -1).join("-") : ident;
    if (/^[A-Z0-9_-]{1,40}$/.test(base)) counts.set(base, (counts.get(base) ?? 0) + 1);
  }
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
}

export const STATION_ID_RE = /^[A-Z0-9_-]{1,40}$/;

export const isTrue = (v: string | undefined, dflt: boolean) =>
  v === undefined || v.trim() === "" ? dflt : !["false", "0", "no", "off"].includes(v.trim().toLowerCase());

/** xng's saved settings from config.apps. */
export function recordedXngEnv(apps: unknown): Record<string, string> {
  const list = Array.isArray(apps) ? apps : [];
  const entry = list.find(
    (a): a is { id: string; env?: Record<string, string> } =>
      typeof a === "object" && a !== null && (a as { id?: unknown }).id === "xng",
  );
  return entry?.env ?? {};
}
