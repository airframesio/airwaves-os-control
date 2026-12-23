import type { AdsbNetwork, AdsbNetworksOverview } from "./api";

// Sample data for demo builds only (VITE_AIRWAVES_DEMO). A device always
// shows what its manager reports.

const hours = (n: number) => n * 3600;

function history(seed: number, up: number, bps: number) {
  const start = Date.parse("2026-12-22T12:00:00Z");
  return Array.from({ length: 48 }, (_, i) => {
    const dip = (i * 7 + seed) % 23 === 0;
    return {
      start: new Date(start + i * 1800_000).toISOString(),
      uptime: dip ? Math.max(0, up - 0.5) : up,
      sent_bytes_per_s: Math.round(bps * (0.7 + 0.6 * Math.abs(Math.sin((i + seed) / 7)))),
    };
  });
}

type Base = Omit<AdsbNetwork, "enabled" | "app_installed" | "status" | "status_text" | "mlat_enabled" | "details" | "identity" | "links" | "history" | "problems">;

// Registry entries as the manager serves them (a few of the 38).
const registry: Base[] = [
  {
    "id": "adsb-lol",
    "name": "adsb.lol",
    "website": "https://adsb.lol",
    "summary": "Community tracker that publishes everything it receives as open data (ODbL), with a free API.",
    "feed": "relay",
    "beast": {
      "host": "feed.adsb.lol",
      "port": 30004
    },
    "mlat": {
      "host": "feed.adsb.lol",
      "port": 31090
    },
    "operator": "community",
    "account": "none",
    "region": "Worldwide",
    "check_url": "https://my.adsb.lol",
    "privacy_url": "https://adsb.lol/privacy-license/",
    "data_use": "Your data is republished as open data under the ODbL license.",
    "network_status": "adsb_lol"
  },
  {
    "id": "adsb-fi",
    "name": "adsb.fi",
    "website": "https://adsb.fi",
    "summary": "Unfiltered community tracker run by enthusiasts in Finland, with a free API for personal use.",
    "feed": "relay",
    "beast": {
      "host": "feed.adsb.fi",
      "port": 30004
    },
    "mlat": {
      "host": "feed.adsb.fi",
      "port": 31090
    },
    "operator": "community",
    "account": "none",
    "region": "Worldwide",
    "check_url": "https://adsb.fi",
    "data_use": "Shown unfiltered on the adsb.fi map and API.",
    "network_status": "adsb_fi"
  },
  {
    "id": "adsbexchange",
    "name": "ADS-B Exchange",
    "website": "https://www.adsbexchange.com",
    "summary": "One of the largest unfiltered trackers. Owned by JetNet, a commercial aviation data company.",
    "feed": "relay",
    "beast": {
      "host": "feed1.adsbexchange.com",
      "port": 30004
    },
    "mlat": {
      "host": "feed.adsbexchange.com",
      "port": 31090
    },
    "operator": "commercial",
    "account": "none",
    "region": "Worldwide",
    "check_url": "https://www.adsbexchange.com/myip/",
    "stats_url": "https://www.adsbexchange.com/api/feeders/?feed={uuid}",
    "data_use": "Shown on the public map and sold in commercial data products."
  },
  {
    "id": "theairtraffic",
    "name": "TheAirTraffic",
    "website": "https://theairtraffic.com",
    "summary": "Community tracker run by an aviation enthusiast, with a public map and MLAT.",
    "feed": "relay",
    "beast": {
      "host": "feed.theairtraffic.com",
      "port": 30004
    },
    "mlat": {
      "host": "feed.theairtraffic.com",
      "port": 31090
    },
    "operator": "community",
    "account": "none",
    "region": "Worldwide",
    "check_url": "https://theairtraffic.com/myip/",
    "data_use": "Shown on the TheAirTraffic map."
  },
  {
    "id": "flyitalyadsb",
    "name": "Fly Italy ADSB",
    "website": "https://flyitalyadsb.com",
    "summary": "Community network that started in Italy and now has receivers worldwide. Free map, MLAT and a personal receiver page.",
    "feed": "relay",
    "beast": {
      "host": "dati.flyitalyadsb.com",
      "port": 4905
    },
    "mlat": {
      "host": "dati.flyitalyadsb.com",
      "port": 30100
    },
    "operator": "community",
    "account": "none",
    "region": "Worldwide, strongest in Italy",
    "check_url": "https://my.flyitalyadsb.com/am_i_feeding",
    "data_use": "Shown on the Fly Italy ADSB map."
  },
  {
    "id": "planespotters",
    "name": "Planespotters.net",
    "website": "https://www.planespotters.net",
    "summary": "Aircraft photo and fleet database that runs its own live map from feeder data.",
    "feed": "relay",
    "beast": {
      "host": "feed.planespotters.net",
      "port": 30004
    },
    "mlat": {
      "host": "mlat.planespotters.net",
      "port": 31090
    },
    "operator": "community",
    "account": "none",
    "region": "Worldwide",
    "check_url": "https://www.planespotters.net/feed/status",
    "data_use": "Shown on the Planespotters.net live map and used for its fleet database."
  },
  {
    "id": "skydex",
    "name": "Skydex",
    "website": "https://skydex.online",
    "summary": "Browser game played on live ADS-B. Feeding gives your antenna a public station page. Add your station on the Skydex site first and paste the feeder ID it gives you.",
    "feed": "relay",
    "beast": {
      "host": "feed.skydex.online",
      "port": 30004
    },
    "mlat": {
      "host": "feed.skydex.online",
      "port": 31090
    },
    "operator": "community",
    "account": "required",
    "feeder_id": "from_site",
    "region": "Worldwide",
    "check_url": "https://skydex.online/feed",
    "privacy_url": "https://feed.skydex.online/privacy.html",
    "data_use": "Used in the Skydex game and on your public station page."
  },
  {
    "id": "airplanes-live",
    "name": "Airplanes.live",
    "website": "https://airplanes.live",
    "summary": "Community-run, unfiltered flight tracker. No account; it knows a feeder by its ID and internet address.",
    "feed": "app",
    "app_id": "airplanes-live",
    "beast": {
      "host": "feed.airplanes.live",
      "port": 30004
    },
    "mlat": {
      "host": "feed.airplanes.live",
      "port": 31090
    },
    "operator": "community",
    "account": "none",
    "region": "Worldwide",
    "check_url": "https://airplanes.live/myfeed",
    "data_use": "Shown unfiltered on the Airplanes.live map and API.",
    "network_status": "airplanes_live"
  },
  {
    "id": "flightradar24",
    "name": "Flightradar24",
    "website": "https://www.flightradar24.com",
    "summary": "The largest commercial flight tracker. Feeders get a free Business subscription while they feed.",
    "feed": "app",
    "app_id": "flightradar24",
    "operator": "commercial",
    "account": "required",
    "region": "Worldwide",
    "signup_url": "https://www.flightradar24.com/share-your-data",
    "data_use": "Used in Flightradar24's apps and sold in its data products.",
    "client_status": "fr24"
  },
  {
    "id": "flightaware",
    "name": "FlightAware",
    "website": "https://flightaware.com",
    "summary": "Commercial flight tracker. Feeders get a free Enterprise account and receiver statistics.",
    "feed": "app",
    "app_id": "flightaware",
    "operator": "commercial",
    "account": "required",
    "region": "Worldwide",
    "claim_url": "https://flightaware.com/adsb/piaware/claim",
    "signup_url": "https://flightaware.com/account/join/",
    "data_use": "Used in FlightAware's apps and sold in its data products.",
    "client_status": "piaware"
  },
  {
    "id": "planefinder",
    "name": "Plane Finder",
    "website": "https://planefinder.net",
    "summary": "Commercial flight tracker. Feeders get the Plane Finder apps' premium features.",
    "feed": "app",
    "app_id": "planefinder",
    "operator": "commercial",
    "account": "required",
    "region": "Worldwide",
    "signup_url": "https://planefinder.net/sharing/create-sharecode",
    "data_use": "Used in Plane Finder's apps and data products.",
    "client_status": "planefinder"
  },
  {
    "id": "opensky-network",
    "name": "OpenSky Network",
    "website": "https://opensky-network.org",
    "summary": "Non-profit research network that keeps a full history of air traffic for academic use. Needs a free account.",
    "feed": "app",
    "app_id": "opensky-network",
    "operator": "nonprofit",
    "account": "required",
    "region": "Worldwide",
    "signup_url": "https://opensky-network.org/my-opensky",
    "data_use": "Kept for research; available to researchers and for non-commercial use.",
    "client_status": "opensky"
  }
];

function n(id: string, extra: Partial<AdsbNetwork> = {}): AdsbNetwork {
  const base = registry.find((r) => r.id === id);
  if (!base) throw new Error(`demo network ${id} missing`);
  return {
    ...base,
    enabled: false,
    app_installed: base.feed === "relay",
    status: "off",
    status_text: "Not fed",
    mlat_enabled: false,
    details: [],
    identity: [],
    links: [],
    history: [],
    problems: [],
    ...extra,
  };
}

const fed = (seed: number, bps: number, extra: Partial<AdsbNetwork> = {}): Partial<AdsbNetwork> => ({
  enabled: true,
  state: "running",
  status: "connected",
  status_text: "Connected for 26 h",
  connected_for_s: hours(26),
  sent_bytes_per_s: bps,
  uptime_24h: 0.996,
  history: history(seed, 1, bps),
  identity: [{ label: "Feeder ID", value: "3f6c2a1e-7b4d-4c39-9a51-0d2e8f61b7a4" }],
  ...extra,
});

export const demoAdsbNetworks: AdsbNetworksOverview = {
  sampled_at: "2026-12-23T12:00:00Z",
  totals: { available: 38, enabled: 6, connected: 5, mlat_in_sync: 3, sent_bytes_per_s: 21_400 },
  relay: {
    installed: true,
    state: "running",
    source: { host: "airwaves-readsb", port: 30005, app_id: "readsb", reachable: true },
    sent_bytes_per_s: 14_800,
    messages_per_s: 612.4,
    aircraft: 87,
    aircraft_with_position: 74,
    feeder_name: "airwaves-hangar",
    networks: ["adsb-lol", "adsb-fi", "adsbexchange", "theairtraffic"],
    mlat_networks: ["adsb-lol", "adsb-fi", "adsbexchange"],
    mlat_problems: [],
  },
  networks: [
    n("adsb-lol", fed(1, 3900, {
      mlat_enabled: true,
      mlat_state: { connected: true, peers: 23, sync_percent: 97, bad_sync_percent: 1, outlier_percent: 0.8 },
      network_check: { feed: true, mlat: true, checked_at: "2026-12-23T11:59:30Z" },
      links: [{ label: "Check your feed", url: "https://my.adsb.lol" }],
    })),
    n("adsb-fi", fed(2, 3700, {
      mlat_enabled: true,
      mlat_state: { connected: true, peers: 14, sync_percent: 92, bad_sync_percent: 3, outlier_percent: 2.1 },
      network_check: { feed: true, mlat: true, checked_at: "2026-12-23T11:59:30Z" },
      links: [{ label: "Check your feed", url: "https://adsb.fi" }],
    })),
    n("adsbexchange", fed(3, 3600, {
      mlat_enabled: true,
      mlat_state: { connected: true, peers: 31, sync_percent: 99, bad_sync_percent: 0, outlier_percent: 0.4 },
      links: [
        { label: "Check your feed", url: "https://www.adsbexchange.com/myip/" },
        { label: "Your station", url: "https://www.adsbexchange.com/api/feeders/?feed=3f6c2a1e-7b4d-4c39-9a51-0d2e8f61b7a4" },
      ],
    })),
    n("theairtraffic", fed(4, 3500, {
      status: "disconnected",
      status_text: "Not connected",
      connected_for_s: undefined,
      uptime_24h: 0.81,
      history: history(4, 0.81, 3500),
      problems: ["The network hasn't accepted the connection for 12 minutes. It may be down for maintenance."],
    })),
    n("flightradar24", {
      ...fed(5, 2400, {
        identity: [{ label: "Radar code", value: "T-EGLL123" }],
        details: [
          { label: "Aircraft tracked", value: "71" },
          { label: "ADS-B source", value: "Connected" },
        ],
        links: [{ label: "Sign up", url: "https://www.flightradar24.com/share-your-data" }],
      }),
      app_installed: true,
    }),
    n("flightaware", {
      ...fed(6, 1800, {
        status: "starting",
        status_text: "Starting",
        connected_for_s: undefined,
        uptime_24h: undefined,
        history: [],
        identity: [{ label: "Feeder ID", value: "9b2f7c10-5e8a-4b1d-a3c2-77e6d0f4a915" }],
        problems: ["Not claimed yet: open the claim page from this network to add it to your FlightAware account."],
        links: [{ label: "Claim your feeder", url: "https://flightaware.com/adsb/piaware/claim" }],
      }),
      app_installed: true,
    }),
    n("airplanes-live"),
    n("planefinder"),
    n("opensky-network"),
    n("planespotters"),
    n("skydex"),
    n("flyitalyadsb"),
  ],
};
