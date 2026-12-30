/**
 * TanStack Query hooks for Airwaves OS Manager API.
 *
 * These hooks provide reactive data fetching from the airwaves-manager.
 * Demo fixtures are opt-in at the page layer via VITE_AIRWAVES_DEMO.
 */

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { sortRadios } from "@/lib/radioOrder";
import {
  systemApi,
  containersApi,
  hardwareApi,
  networkApi,
  configApi,
  appsApi,
  adsbNetworksApi,
  datalinkNetworksApi,
  type AdsbNetworksOverview,
  aisNetworksApi,
  type AisNetworksOverview,
  type DatalinkNetworksOverview,
  feedsApi,
  trackingApi,
  fleetApi,
  forwardingApi,
  type SystemInfo,
  type SystemStats,
  type SystemOverview,
  type ContainerInfo,
  type ContainerStats,
  type SdrDevice,
  type RadioSettings,
  type NetworkInterface,
  type AirwavesConfig,
  type CatalogApp,
  type AppSources,
  type PlaneWatchStatus,
  type AutoRxStatus,
  type FeedConfig,
  type TrackingResponse,
  type FleetStatus,
  type FleetNode,
  type DiscoveredNode,
  type DecodedMessage,
  type ForwardingConfig,
  type ForwardingStats,
  type MessageStats,
  type SshStatus,
  type AutoUpdateStatus,
  type XngRadiosResponse,
  XngGatewayResponse,
  type WriteSerialsRequest,
  type SignalCheck,
  militaryApi,
  type MilitaryResponse,
  type MilitaryWatchEntry,
} from "@/lib/api";
import { useManagerSocketState } from "./useManagerEvents";

// ---------- System ----------

export function useSystemInfo() {
  return useQuery<SystemInfo>({
    queryKey: ["system", "info"],
    queryFn: systemApi.getInfo,
    staleTime: 30_000,
    retry: 1,
  });
}

// While the events WebSocket is connected it pushes SystemStats about once a
// second, so the REST polls below drop to a slow safety net.
const WS_FALLBACK_POLL_MS = 60_000;

export function useSystemStats() {
  const { connected } = useManagerSocketState();
  return useQuery<SystemStats>({
    queryKey: ["system", "stats"],
    queryFn: systemApi.getStats,
    refetchInterval: connected ? WS_FALLBACK_POLL_MS : 5_000,
    retry: 1,
  });
}

export function useSystemOverview() {
  const { connected } = useManagerSocketState();
  return useQuery<SystemOverview>({
    queryKey: ["system", "overview"],
    queryFn: systemApi.getOverview,
    // Container and hardware counts still come from here; stats come from the
    // socket, so a slower refresh is enough while it is connected.
    refetchInterval: connected ? 30_000 : 10_000,
    retry: 1,
  });
}

// ---------- Containers ----------

export function useContainers() {
  return useQuery<ContainerInfo[]>({
    queryKey: ["containers"],
    queryFn: containersApi.list,
    refetchInterval: 10_000,
    retry: 1,
  });
}

export function useContainerStats() {
  return useQuery<ContainerStats[]>({
    queryKey: ["containers", "stats"],
    queryFn: containersApi.stats,
    refetchInterval: 5_000,
    retry: 1,
  });
}

export function useContainerStart() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => containersApi.start(id),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["containers"] }),
  });
}

export function useContainerStop() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => containersApi.stop(id),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["containers"] }),
  });
}

export function useContainerRestart() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => containersApi.restart(id),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["containers"] }),
  });
}

export function useContainerLogs(id: string, tail = 100) {
  return useQuery({
    queryKey: ["containers", id, "logs", tail],
    queryFn: () => containersApi.logs(id, tail),
    enabled: !!id,
    refetchInterval: 5_000,
  });
}

// ---------- Hardware ----------

export function useSdrDevices() {
  return useQuery<SdrDevice[]>({
    queryKey: ["hardware", "sdr"],
    queryFn: hardwareApi.listSdr,
    select: sortRadios,
    refetchInterval: 10_000,
    retry: 1,
  });
}

/** Radios for the xng setup: modes, suggestions and who uses each. */
export function useXngRadios(enabled = true) {
  return useQuery<XngRadiosResponse>({
    queryKey: ["xng", "radios"],
    queryFn: appsApi.xngRadios,
    select: sortXngRadios,
    enabled,
    refetchInterval: 10_000,
    retry: 1,
  });
}

/** xng's Airframes connection, while xng is installed. */
export function useXngAirframes(enabled = true) {
  return useQuery<XngGatewayResponse>({
    queryKey: ["xng", "airframes"],
    queryFn: appsApi.xngAirframes,
    enabled,
    refetchInterval: 10_000,
    retry: 1,
  });
}

function sortXngRadios(data: XngRadiosResponse): XngRadiosResponse {
  return { ...data, radios: sortRadios(data.radios) };
}

/** Write serials to RTL-SDRs (or, with dry_run, check them). */
/** USB buses and their radios, for the setup wizard (newer managers). */
export function useUsbBuses(enabled = true) {
  return useQuery({
    queryKey: ["hardware", "usb-buses"],
    queryFn: hardwareApi.usbBuses,
    enabled,
    staleTime: 15_000,
    retry: false,
  });
}

export function useWriteSerials() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: WriteSerialsRequest) => hardwareApi.writeSerials(req),
    onSuccess: (data) => {
      if (data.dry_run) return;
      queryClient.invalidateQueries({ queryKey: ["hardware", "sdr"] });
      queryClient.invalidateQueries({ queryKey: ["xng", "radios"] });
      queryClient.invalidateQueries({ queryKey: ["config"] });
      queryClient.invalidateQueries({ queryKey: ["containers"] });
    },
  });
}

export function useUpdateSdrDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      name,
      serial,
    }: {
      id: string;
      name?: string | null;
      serial?: string | null;
    }) => hardwareApi.updateSdr(id, { name, serial }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hardware", "sdr"] });
      queryClient.invalidateQueries({ queryKey: ["config"] });
    },
  });
}

/** Latest signal (antenna) checks, by radio id. */
export function useSignalChecks(enabled = true) {
  return useQuery({
    queryKey: ["hardware", "signal-checks"],
    queryFn: async () => {
      const { checks } = await hardwareApi.signalChecks();
      return Object.fromEntries(checks.map((c) => [c.radio_id, c])) as Record<string, SignalCheck>;
    },
    enabled,
    retry: false,
    staleTime: 20_000,
    // Radios xng runs report live numbers.
    refetchInterval: 30_000,
  });
}

/** Run a signal check on one radio; the result lands in useSignalChecks. */
export function useRunSignalCheck() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => hardwareApi.signalCheck(id),
    onSuccess: (check) => {
      queryClient.setQueryData<Record<string, SignalCheck>>(["hardware", "signal-checks"], (prev) => ({
        ...(prev ?? {}),
        [check.radio_id]: check,
      }));
    },
  });
}

/** The manager's SDR catalog. Changes only with the manager. */
export function useSdrModels(enabled = true) {
  return useQuery({
    queryKey: ["hardware", "sdr-models"],
    queryFn: () => hardwareApi.sdrModels(),
    staleTime: Infinity,
    enabled,
    retry: false,
  });
}

/** Pick a radio's model where USB can't tell models apart. */
export function useSetSdrModel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, model }: { id: string; model: string | null }) => hardwareApi.setSdrModel(id, model),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hardware", "sdr"] });
      queryClient.invalidateQueries({ queryKey: ["xng", "radios"] });
      queryClient.invalidateQueries({ queryKey: ["config"] });
    },
  });
}

/** Every radio's settings and the SDRplay license. */
export function useSdrSettings(enabled = true) {
  return useQuery({
    queryKey: ["hardware", "sdr-settings"],
    queryFn: () => hardwareApi.sdrSettings(),
    enabled,
    retry: false,
  });
}

function invalidateRadioSettings(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ["hardware", "sdr-settings"] });
  queryClient.invalidateQueries({ queryKey: ["xng", "radios"] });
  queryClient.invalidateQueries({ queryKey: ["containers"] });
}

/** Save a radio's settings; xng restarts with them. */
export function useSetSdrSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, settings }: { id: string; settings: RadioSettings }) =>
      hardwareApi.setSdrSettings(id, settings),
    onSuccess: () => invalidateRadioSettings(queryClient),
  });
}

/** Accept or withdraw SDRplay's API license. */
export function useSetSdrplayLicense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (accepted: boolean) => hardwareApi.setSdrplayLicense(accepted),
    onSuccess: () => invalidateRadioSettings(queryClient),
  });
}

// ---------- Network ----------

export function useNetworkInterfaces() {
  return useQuery<NetworkInterface[]>({
    queryKey: ["network", "interfaces"],
    queryFn: networkApi.listInterfaces,
    staleTime: 30_000,
    retry: 1,
  });
}

// ---------- SSH and app auto-update ----------

export function useSshStatus(enabled = true) {
  return useQuery<SshStatus>({
    queryKey: ["system", "ssh"],
    queryFn: systemApi.getSsh,
    enabled,
    staleTime: 30_000,
    retry: 1,
  });
}

export function useSetSsh() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => systemApi.setSsh(on),
    onSuccess: (status) => queryClient.setQueryData(["system", "ssh"], status),
  });
}

export function useAutoUpdate(enabled = true) {
  return useQuery<AutoUpdateStatus>({
    queryKey: ["apps", "auto-update"],
    queryFn: appsApi.getAutoUpdate,
    enabled,
    // Catalog changes have no socket event. Refresh the preview on return
    // and once a minute while visible, polling faster during an update.
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: (query) => (query.state.data?.running ? 3_000 : 60_000),
    retry: 1,
  });
}

export function useSetAutoUpdate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: appsApi.setAutoUpdate,
    onSuccess: async (status) => {
      // A preview requested before this write may still be in flight.
      await queryClient.cancelQueries({ queryKey: ["apps", "auto-update"], exact: true });
      queryClient.setQueryData(["apps", "auto-update"], status);
      queryClient.invalidateQueries({ queryKey: ["config"] });
    },
  });
}

export function useRunAutoUpdate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: appsApi.runAutoUpdate,
    onSuccess: async (status) => {
      // A preview requested before this write may still be in flight.
      await queryClient.cancelQueries({ queryKey: ["apps", "auto-update"], exact: true });
      queryClient.setQueryData(["apps", "auto-update"], status);
    },
  });
}

// ---------- Config ----------

export function useConfig() {
  return useQuery<AirwavesConfig>({
    queryKey: ["config"],
    queryFn: configApi.get,
    staleTime: 60_000,
    retry: 1,
  });
}

export function useUpdateConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (config: AirwavesConfig) => configApi.update(config),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["config"] }),
  });
}

// ---------- App Catalog ----------

/** Candidate sources for an app's requirements (e.g. Plane.Watch's ADS-B source). */
export function useAppSources(appId: string | undefined, enabled = true) {
  return useQuery<AppSources[]>({
    queryKey: ["apps", appId, "sources"],
    queryFn: () => appsApi.sources(appId ?? ""),
    enabled: enabled && !!appId,
    refetchInterval: 10_000,
    retry: 1,
  });
}

/** Sources for data an app can do without (UAT). Empty on managers without them. */
export function useOptionalSources(appId: string | undefined, enabled = true) {
  return useQuery<AppSources[]>({
    queryKey: ["apps", appId, "optional-sources"],
    queryFn: () => appsApi.optionalSources(appId ?? ""),
    enabled: enabled && !!appId,
    refetchInterval: 10_000,
    retry: 1,
  });
}

export function useAirplanesLiveStatus(enabled: boolean) {
  return useQuery({
    queryKey: ["apps", "airplanes-live", "status"],
    queryFn: appsApi.airplanesLiveStatus,
    enabled,
    refetchInterval: 30_000,
    retry: 1,
  });
}

export function usePlaneWatchStatus(enabled = true) {
  return useQuery<PlaneWatchStatus>({
    queryKey: ["apps", "plane-watch", "status"],
    queryFn: appsApi.planeWatchStatus,
    enabled,
    refetchInterval: 30_000,
    retry: 1,
  });
}

/** Every ADS-B network and what this device sends to each (sampled each minute). */
export function useAdsbNetworks(enabled = true) {
  return useQuery<AdsbNetworksOverview>({
    queryKey: ["adsb-networks"],
    queryFn: adsbNetworksApi.overview,
    enabled,
    refetchInterval: 30_000,
    retry: 1,
  });
}

/** Every ship tracking network and what this device sends to each (sampled each minute). */
export function useAisNetworks(enabled = true) {
  return useQuery<AisNetworksOverview>({
    queryKey: ["ais-networks"],
    queryFn: aisNetworksApi.overview,
    enabled,
    refetchInterval: 30_000,
    retry: 1,
  });
}

export function useDatalinkNetworks(enabled = true) {
  return useQuery<DatalinkNetworksOverview>({
    queryKey: ["datalink-networks"],
    queryFn: () => datalinkNetworksApi.overview(),
    enabled,
    refetchInterval: 60_000,
    retry: 1,
  });
}

export function useAutoRxStatus(enabled = true) {
  return useQuery<AutoRxStatus>({
    queryKey: ["apps", "radiosonde-auto-rx", "status"],
    queryFn: appsApi.autoRxStatus,
    enabled,
    refetchInterval: 5_000,
    retry: 1,
  });
}

export function useAppCatalog() {
  return useQuery<CatalogApp[]>({
    queryKey: ["apps", "catalog"],
    queryFn: appsApi.catalog,
    staleTime: 300_000,
    retry: 1,
  });
}

export function useInstallApp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      appId,
      env,
      imageTag,
      reclaim,
      receiverRevision,
    }: {
      appId: string;
      env?: Record<string, string>;
      imageTag?: string;
      reclaim?: string[];
      receiverRevision?: string;
    }) => appsApi.install(appId, env, imageTag, reclaim, receiverRevision),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["containers"] });
      queryClient.invalidateQueries({ queryKey: ["apps", "catalog"] });
      queryClient.invalidateQueries({ queryKey: ["config"] });
      queryClient.invalidateQueries({ queryKey: ["xng", "radios"] });
      queryClient.invalidateQueries({ queryKey: ["hardware", "sdr"] });
      queryClient.invalidateQueries({ queryKey: ["apps"] });
    },
  });
}

export function useUpdateAppConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      appId,
      env,
      imageTag,
      reclaim,
      receiverRevision,
    }: {
      appId: string;
      env?: Record<string, string>;
      imageTag?: string;
      reclaim?: string[];
      receiverRevision?: string;
    }) => appsApi.updateConfig(appId, env, imageTag, reclaim, receiverRevision),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["containers"] });
      queryClient.invalidateQueries({ queryKey: ["apps", "catalog"] });
      queryClient.invalidateQueries({ queryKey: ["config"] });
      queryClient.invalidateQueries({ queryKey: ["xng", "radios"] });
      queryClient.invalidateQueries({ queryKey: ["hardware", "sdr"] });
      queryClient.invalidateQueries({ queryKey: ["apps"] });
    },
  });
}

export function useUninstallApp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (appId: string) => appsApi.uninstall(appId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["containers"] });
      queryClient.invalidateQueries({ queryKey: ["apps", "catalog"] });
    },
  });
}

// ---------- Feeds ----------

export function useFeeds() {
  return useQuery<FeedConfig[]>({
    queryKey: ["feeds"],
    queryFn: feedsApi.list,
    staleTime: 30_000,
    retry: 1,
  });
}

export function useUpsertFeed() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (feed: FeedConfig) => feedsApi.upsert(feed),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["feeds"] }),
  });
}

export function useDeleteFeed() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => feedsApi.delete(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["feeds"] }),
  });
}

// ---------- Tracking ----------

export function useTracking() {
  return useQuery<TrackingResponse>({
    queryKey: ["tracking", "vehicles"],
    queryFn: trackingApi.getVehicles,
    refetchInterval: 3_000,
    retry: 1,
  });
}

// ---------- Military (local) ----------

export function useMilitary(enabled = true) {
  return useQuery<MilitaryResponse>({
    queryKey: ["military"],
    queryFn: militaryApi.get,
    refetchInterval: 5_000,
    retry: 1,
    enabled,
  });
}

export function useSaveMilitaryWatchlist() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (entries: MilitaryWatchEntry[]) => militaryApi.saveWatchlist(entries),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["military"] }),
  });
}

// ---------- Fleet ----------

export function useFleetStatus() {
  return useQuery<FleetStatus>({
    queryKey: ["fleet"],
    queryFn: fleetApi.getStatus,
    refetchInterval: 30_000,
    retry: 1,
  });
}

export function usePairNode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ip, name }: { ip: string; name?: string }) =>
      fleetApi.pair(ip, name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["fleet"] }),
  });
}

export function useUnpairNode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => fleetApi.unpair(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["fleet"] }),
  });
}

export function useDiscoverNodes() {
  return useQuery<DiscoveredNode[]>({
    queryKey: ["fleet", "discover"],
    queryFn: fleetApi.discover,
    enabled: false,
    retry: 1,
  });
}

// ---------- Forwarding ----------

export function useDecodedMessages() {
  return useQuery<DecodedMessage[]>({
    queryKey: ["messages"],
    queryFn: forwardingApi.getMessages,
    refetchInterval: 5_000,
    retry: 1,
  });
}

export function useForwardingConfig() {
  return useQuery<ForwardingConfig>({
    queryKey: ["forwarding", "config"],
    queryFn: forwardingApi.getConfig,
    staleTime: 30_000,
    retry: 1,
  });
}

export function useUpdateForwardingConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (config: ForwardingConfig) => forwardingApi.setConfig(config),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["forwarding"] }),
  });
}

export function useForwardingStats() {
  return useQuery<ForwardingStats>({
    queryKey: ["forwarding", "stats"],
    queryFn: forwardingApi.getStats,
    refetchInterval: 10_000,
    retry: 1,
  });
}

/**
 * Message counts and rates (24 h, hourly buckets by default). Undefined on
 * managers older than 1.0.45, which don't count messages.
 */
export function useMessageStats(minutes = 1440, bucket = 60) {
  return useQuery<MessageStats>({
    queryKey: ["messages", "stats", minutes, bucket],
    queryFn: () => forwardingApi.getMessageStats(minutes, bucket),
    refetchInterval: 15_000,
    retry: false,
  });
}
