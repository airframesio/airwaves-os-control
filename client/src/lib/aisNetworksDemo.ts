import type { AisNetwork, AisNetworksOverview } from "./api";

// Sample data for demo builds only (VITE_AIRWAVES_DEMO). A device always
// shows what its manager reports.

function history(seed: number, up: number, bps: number) {
  const start = Date.parse("2026-12-22T12:00:00Z");
  return Array.from({ length: 48 }, (_, i) => {
    const dip = (i * 5 + seed) % 19 === 0;
    return {
      start: new Date(start + i * 1800_000).toISOString(),
      uptime: dip ? Math.max(0, up - 0.4) : up,
      sent_bytes_per_s: Math.round(bps * (0.6 + 0.8 * Math.abs(Math.sin((i + seed) / 6)))),
    };
  });
}

type Base = Omit<
  AisNetwork,
  "enabled" | "app_installed" | "status" | "status_text" | "saved" | "details" | "identity" | "links" | "history" | "problems"
>;

// Registry entries as the manager serves them (13 of the 21).
const registry: Base[] = [
  {
    "id": "airframes",
    "name": "Airframes",
    "website": "https://airframes.io",
    "summary": "Community aggregator for aircraft and vessel data, with a station page that shows what your receiver hears.",
    "output": {
      "type": "http",
      "url": "http://feed.airframes.io:5599",
      "id": "{station}",
      "interval": 15,
      "gzip": true
    },
    "fields": [
      {
        "name": "station",
        "label": "Station ID",
        "required": true,
        "help": "Your station ident, for example XX-KSEA. -AIS is added if it isn't there."
      }
    ],
    "operator": "community",
    "account": "optional",
    "region": "Worldwide",
    "stats_url": "https://app.airframes.io/stations/{station}",
    "signup_url": "https://app.airframes.io",
    "data_use": "Positions and vessel details are shown on Airframes and its apps, credited to your station.",
    "setup_note": "xng sends AIS to Airframes itself (Feed Airframes page), so this network is only offered when the source isn't xng."
  },
  {
    "id": "aiscatcher",
    "name": "aiscatcher.org",
    "website": "https://www.aiscatcher.org",
    "summary": "The AIS-catcher community map, which combines what its receivers hear and gives each station a page.",
    "output": {
      "type": "hub",
      "gzip": false
    },
    "fields": [
      {
        "name": "key",
        "label": "Sharing key",
        "required": false,
        "help": "The key aiscatcher.org gives you when you add a station (a UUID). Leave blank to share without a station page."
      }
    ],
    "operator": "community",
    "account": "optional",
    "region": "Worldwide",
    "signup_url": "https://www.aiscatcher.org/addstation_ac",
    "data_use": "Messages are shown on the aiscatcher.org map. A station with a key gets its own page; stations that send nothing for a month are removed."
  },
  {
    "id": "marinetraffic",
    "name": "MarineTraffic",
    "website": "https://www.marinetraffic.com",
    "summary": "Large commercial ship tracking site. Station owners get premium features while their station sends data.",
    "output": {
      "type": "udp",
      "host": "5.9.207.224",
      "gzip": false
    },
    "fields": [
      {
        "name": "port",
        "label": "Port",
        "required": true,
        "help": "The port MarineTraffic shows for your station once you've added it."
      },
      {
        "name": "host",
        "label": "Address",
        "required": false,
        "help": "Only if MarineTraffic gave you an address other than 5.9.207.224."
      }
    ],
    "operator": "commercial",
    "account": "required",
    "region": "Worldwide",
    "signup_url": "https://www.marinetraffic.com/en/join-us/cover-your-area",
    "data_use": "MarineTraffic uses and sells the data commercially.",
    "setup_note": "Your station's statistics are under My Account, My Station on MarineTraffic. A new station has a few days to start sending."
  },
  {
    "id": "vesselfinder",
    "name": "VesselFinder",
    "website": "https://www.vesselfinder.com",
    "summary": "Commercial ship tracker with free premium access for station owners.",
    "output": {
      "type": "udp",
      "host": "ais.vesselfinder.com",
      "gzip": false
    },
    "fields": [
      {
        "name": "port",
        "label": "Port",
        "required": true,
        "help": "The port VesselFinder sends you after you apply as a station partner."
      }
    ],
    "operator": "commercial",
    "account": "required",
    "region": "Worldwide",
    "signup_url": "https://stations.vesselfinder.com/become-partner",
    "stats_url": "https://stations.vesselfinder.com",
    "data_use": "VesselFinder uses and sells the data commercially."
  },
  {
    "id": "aishub",
    "name": "AISHub",
    "website": "https://www.aishub.net",
    "summary": "AIS data sharing exchange: members who send data get the combined feed and an API.",
    "output": {
      "type": "udp",
      "host": "data.aishub.net",
      "gzip": false
    },
    "fields": [
      {
        "name": "port",
        "label": "Port",
        "required": true,
        "help": "The port AISHub emails you after you join."
      }
    ],
    "operator": "community",
    "account": "required",
    "region": "Worldwide",
    "signup_url": "https://www.aishub.net/join-us",
    "data_use": "Shared with other AISHub members, who get the combined data in return."
  },
  {
    "id": "myshiptracking",
    "name": "MyShipTracking",
    "website": "https://www.myshiptracking.com",
    "summary": "Free ship tracking site and apps, fed by volunteer stations.",
    "output": {
      "type": "udp",
      "host": "178.162.215.175",
      "gzip": false
    },
    "fields": [
      {
        "name": "port",
        "label": "Port",
        "required": true,
        "help": "The port MyShipTracking gives your station."
      }
    ],
    "operator": "commercial",
    "account": "required",
    "region": "Worldwide",
    "data_use": "Shown on MyShipTracking's site and apps."
  },
  {
    "id": "shipxplorer",
    "name": "ShipXplorer",
    "website": "https://www.shipxplorer.com",
    "summary": "Ship tracker from the AirNav group. Stations get a free Business plan.",
    "output": {
      "type": "udp",
      "host": "hub.shipxplorer.com",
      "gzip": false
    },
    "fields": [
      {
        "name": "port",
        "label": "Port",
        "required": true,
        "help": "The port ShipXplorer gives you when you add coverage (choose NMEA over UDP)."
      }
    ],
    "operator": "commercial",
    "account": "required",
    "region": "Worldwide",
    "signup_url": "https://www.shipxplorer.com/addcoverage",
    "data_use": "ShipXplorer uses the data commercially."
  },
  {
    "id": "shipfinder",
    "name": "ShipFinder",
    "website": "https://shipfinder.co",
    "summary": "Ship tracking site and apps that take AIS from anyone, no sign up.",
    "output": {
      "type": "udp",
      "host": "ais.shipfinder.co.uk",
      "port": 4001,
      "gzip": false
    },
    "fields": [],
    "operator": "commercial",
    "account": "none",
    "region": "Worldwide",
    "data_use": "Shown on ShipFinder's site and apps."
  },
  {
    "id": "boatbeacon",
    "name": "BoatBeacon",
    "website": "https://boatbeaconapp.com",
    "summary": "Boating app with AIS collision warnings, fed by volunteer stations. No sign up.",
    "output": {
      "type": "udp",
      "host": "boatbeaconapp.com",
      "port": 5322,
      "gzip": false
    },
    "fields": [],
    "operator": "commercial",
    "account": "none",
    "region": "Worldwide",
    "data_use": "Shown in the BoatBeacon app."
  },
  {
    "id": "aprsfi",
    "name": "aprs.fi",
    "website": "https://aprs.fi",
    "summary": "The APRS map run by a radio amateur, which also shows ships. For licensed radio amateurs.",
    "output": {
      "type": "http",
      "url": "https://aprs.fi/jsonais/post/{key}",
      "id": "{callsign}",
      "protocol": "APRS",
      "interval": 30,
      "gzip": false
    },
    "fields": [
      {
        "name": "callsign",
        "label": "Callsign",
        "required": true,
        "help": "Your amateur radio callsign, with an SSID if you like (N0CALL-10)."
      },
      {
        "name": "key",
        "label": "AIS password",
        "required": true,
        "help": "The AIS password shown in your aprs.fi account settings."
      }
    ],
    "operator": "community",
    "account": "required",
    "region": "Worldwide",
    "signup_url": "https://aprs.fi/account/",
    "data_use": "Shown on aprs.fi with your callsign."
  },
  {
    "id": "mlat-uk",
    "name": "MLAT UK",
    "website": "https://mlat.uk",
    "summary": "UK community network for aircraft and ships. No sign up.",
    "output": {
      "type": "udp",
      "host": "feed.mlat.uk",
      "port": 50001,
      "gzip": false
    },
    "fields": [],
    "operator": "community",
    "account": "none",
    "region": "United Kingdom",
    "data_use": "Shown on MLAT UK's maps."
  },
  {
    "id": "openwaters",
    "name": "OpenWaters",
    "website": "https://openwaters.io",
    "summary": "Open AIS network that publishes what it receives. No sign up.",
    "output": {
      "type": "udp",
      "host": "udp.ais.openwaters.io",
      "port": 10110,
      "gzip": false
    },
    "fields": [],
    "operator": "community",
    "account": "none",
    "region": "Worldwide",
    "data_use": "Published openly by OpenWaters."
  },
  {
    "id": "aistrail",
    "name": "AISTrail",
    "website": "https://www.aistrail.com",
    "summary": "Ship tracker whose station pages show messages per minute, ships heard and uptime.",
    "output": {
      "type": "http",
      "url": "https://api.aistrail.com/feed",
      "userpwd": "{station}:{key}",
      "interval": 10,
      "gzip": true
    },
    "fields": [
      {
        "name": "station",
        "label": "Station name",
        "required": true,
        "help": "The station name you chose when adding the station on AISTrail."
      },
      {
        "name": "key",
        "label": "Station key",
        "required": true,
        "help": "The key AISTrail shows for that station."
      }
    ],
    "operator": "commercial",
    "account": "required",
    "region": "Worldwide",
    "signup_url": "https://app.aistrail.com/stations/new",
    "data_use": "Shown on AISTrail."
  }
];

type State = Partial<AisNetwork>;

const fed: Record<string, State> = {
  aiscatcher: {
    status: "connected",
    status_text: "Connected",
    sent_bytes_per_s: 410,
    messages_per_min: 372,
    uptime_24h: 0.996,
    history: history(3, 1, 410),
    details: [
      { label: "Sends", value: "AIS-catcher community hub" },
      { label: "Reconnects", value: "1" },
      { label: "Messages sent", value: "51,208" },
    ],
    links: [
      { label: "Your station", url: "https://www.aiscatcher.org" },
      { label: "Sign up", url: "https://www.aiscatcher.org/addstation_ac" },
    ],
  },
  marinetraffic: {
    status: "sending",
    status_text: "Sending data (this network doesn't report back)",
    sent_bytes_per_s: 640,
    messages_per_min: 372,
    uptime_24h: 0.981,
    history: history(7, 1, 640),
    saved: [{ name: "port", value: "10412", secret: false }],
    identity: [{ label: "Port", value: "10412" }],
    details: [
      { label: "Sends", value: "NMEA over UDP to 5.9.207.224:10412" },
      { label: "Messages sent", value: "51,208" },
    ],
  },
  vesselfinder: {
    status: "sending",
    status_text: "Sending data (this network doesn't report back)",
    sent_bytes_per_s: 640,
    messages_per_min: 372,
    uptime_24h: 0.981,
    history: history(11, 1, 640),
    saved: [{ name: "port", value: "5733", secret: false }],
    identity: [{ label: "Port", value: "5733" }],
    details: [
      { label: "Sends", value: "NMEA over UDP to ais.vesselfinder.com:5733" },
      { label: "Messages sent", value: "51,208" },
    ],
  },
  aistrail: {
    status: "disconnected",
    status_text: "Uploads are failing",
    sent_bytes_per_s: 35,
    messages_per_min: 372,
    uptime_24h: 0.42,
    history: history(5, 0.4, 35),
    saved: [
      { name: "station", value: "harbor-east", secret: false },
      { name: "key", secret: true },
    ],
    identity: [
      { label: "Station", value: "harbor-east" },
      { label: "Key", value: "k7Qd…v2Lm" },
    ],
    details: [
      { label: "Sends", value: "HTTPS upload to api.aistrail.com" },
      { label: "Uploads that worked", value: "212" },
      { label: "Uploads that failed", value: "64" },
      { label: "Messages sent", value: "40,511" },
    ],
    problems: ["3 uploads in the last minute failed. Check the network's settings."],
  },
};

function view(n: Base): AisNetwork {
  const state = fed[n.id];
  const links = [
    ...(n.signup_url ? [{ label: "Sign up", url: n.signup_url }] : []),
    { label: "Website", url: n.website },
  ];
  const base: AisNetwork = {
    ...n,
    enabled: !!state,
    app_installed: true,
    state: "running",
    status: "off",
    status_text: "Not fed",
    saved: [],
    details: [],
    identity: [],
    links,
    history: [],
    problems: [],
  };
  if (n.id === "airframes") return { ...base, fed_by: "xng", status_text: "Fed by xng (Feed Airframes page)" };
  return state ? { ...base, links, ...state } : base;
}

const networks = registry.map(view);

export const demoAisNetworks: AisNetworksOverview = {
  sampled_at: "2026-12-23T12:00:00Z",
  totals: {
    available: 21,
    enabled: networks.filter((n) => n.enabled).length,
    connected: networks.filter((n) => n.enabled && (n.status === "connected" || n.status === "sending")).length,
    sent_bytes_per_s: 1725,
  },
  relay: {
    installed: true,
    state: "running",
    source: { host: "airwaves-xng", port: 10110, app_id: "xng", reachable: true },
    messages_per_min: 372,
    vessels: 148,
    sent_bytes_per_s: 1725,
    networks: Object.keys(fed),
    problems: [],
  },
  networks,
};
