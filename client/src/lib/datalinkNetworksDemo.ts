import type { DatalinkNetworksOverview } from "./api.ts";

/** Demo mode only: one network, sending ACARS and VDL2. */
export const demoDatalinkNetworks: DatalinkNetworksOverview = {
  xng: { installed: true, supported: true, feeds_airframes: true, station_id: "XX-DEMO" },
  networks: [
    {
      id: "adsbitalia",
      name: "ADSB Italia",
      website: "https://www.adsbitalia.it",
      summary:
        "Italian community network. Besides ADS-B and MLAT it takes ACARS, VDL2 and HFDL and shows them on its own site.",
      feeds: {
        acars: { host: "feed.adsbitalia.it", port: 5550, protocol: "udp" },
        vdl2: { host: "feed.adsbitalia.it", port: 5555, protocol: "udp" },
        hfdl: { host: "feed.adsbitalia.it", port: 5556, protocol: "tcp" },
      },
      check_url: "https://adsbitalia.it/status.html",
      identified_by:
        "ADSB Italia tells feeders apart by station ID and public IP address. A free feeder account there lets you claim the station.",
      data_use: "Messages are shown on ADSB Italia's site with your station ID.",
      chosen: true,
      modes: [
        { mode: "acars", decoding: true, sending: true, messages_last_hour: 132 },
        { mode: "vdl2", decoding: true, sending: true, messages_last_hour: 418 },
        { mode: "hfdl", decoding: false, sending: false, messages_last_hour: 0 },
      ],
    },
  ],
};
