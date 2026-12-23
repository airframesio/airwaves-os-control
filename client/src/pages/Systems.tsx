import { useMutation, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import FleetLinks from "@/components/FleetLinks";
import ManagedFleet from "@/components/ManagedFleet";
import type React from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import DemoBadge from "@/components/DemoBadge";
import { LiveDataErrorNotice } from "@/components/DataStates";
import { StatCardSkeleton } from "@/components/LoadingSkeleton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import FleetTopology from "@/components/FleetTopology";
import { mockSystems, System, NodeHealth } from "@/lib/mockData";
import { fleetApi, type FleetNode } from "@/lib/api";
import { PageHeader, StatTile } from "@/components/PageHeader";
import { formatUptime, perMinute } from "@/lib/formatters";
import { Area, AreaChart, ResponsiveContainer } from "recharts";
import { demoModeEnabled } from "@/lib/demoMode";
import { Activity, AlertCircle, AppWindow, ArrowRight, Check, Clock, Cpu, Loader2, MessageSquare, MoreVertical, Plus, Radio, Search, Server, Settings, Thermometer, Trash2 } from "lucide-react";
import { useState, useEffect } from "react";
import { cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { useFleetStatus, usePairNode, useUnpairNode, useDiscoverNodes, useForwardingConfig, useUpdateForwardingConfig, useForwardingStats } from "@/hooks/useAirwavesApi";
import { useApiStatus } from "@/hooks/useApiStatus";

const FleetCoverage = lazy(() => import("@/components/FleetCoverage"));

export default function Systems() {
  const [coverageOpen, setCoverageOpen] = useState(false);
  const apiAvailable = useApiStatus();
  const { data: fleetData, isLoading: fleetLoading, isError: fleetError, refetch: refetchFleet } = useFleetStatus();
  const vpn = fleetData?.vpn;
  const [changingAccess, setChangingAccess] = useState(false);
  const pairMutation = usePairNode();
  const unpairMutation = useUnpairNode();
  const { data: discoveredNodes, refetch: runDiscovery, isFetching: isDiscovering } = useDiscoverNodes();
  const { data: fwdConfig } = useForwardingConfig();
  const updateFwdConfig = useUpdateForwardingConfig();
  const cache = useQueryClient();
  const checkpoint = useMutation({
    mutationFn: fleetApi.checkpoint,
    onSuccess: async config => {
      const queryKey = ["forwarding", "config"];
      await cache.cancelQueries({ queryKey });
      cache.setQueryData(queryKey, config);
      await cache.invalidateQueries({ queryKey });
    },
    onError: err => toast({ title: "Recovery setting unchanged", description: String(err), variant: "destructive" }),
  });
  const { data: fwdStats } = useForwardingStats();

  const healthOf = (n: FleetNode): NodeHealth | undefined => {
    const o = n.overview;
    if (!o && n.messages_per_minute === undefined && n.message_series === undefined) return undefined;
    return {
      model: o?.info.model || undefined,
      os: o?.info.os || undefined,
      version: o?.info.airwaves_version || undefined,
      uptimeSeconds: o?.info.uptime,
      cpuPercent: o?.stats.cpu_usage,
      memoryPercent: o?.stats.memory_percent,
      diskPercent: o?.stats.disk_percent,
      temperature: o?.stats.temperature,
      appsRunning: o?.containers.airwaves_apps,
      appsTotal: o?.containers.airwaves_apps,
      radios: o?.hardware.sdr_devices,
      messagesPerMinute: n.messages_per_minute,
      messageSeries: n.message_series,
    };
  };

  // Map live fleet data to System[] format when available
  const liveSystems: System[] | null = apiAvailable && fleetData
    ? [
        {
          id: fleetData.local_node.id || 'local',
          name: fleetData.local_node.name || fleetData.local_node.hostname,
          hostname: fleetData.local_node.hostname,
          ip: fleetData.local_node.ip,
          status: fleetData.local_node.status as any,
          role: fleetData.local_node.role as any,
          mode: fleetData.local_node.mode as any,
          lastSeen: fleetData.local_node.last_seen,
          health: healthOf(fleetData.local_node),
        },
        ...fleetData.peers.map(p => ({
          id: p.id,
          name: p.name,
          hostname: p.hostname,
          ip: p.ip,
          status: p.status as any,
          role: p.role as any,
          mode: p.mode as any,
          forwardingTarget: p.forwarding_target,
          lastSeen: p.last_seen,
          health: healthOf(p),
        })),
      ]
    : null;

  const [systems, setSystems] = useState<System[]>(demoModeEnabled ? mockSystems : []);
  const [isPairing, setIsPairing] = useState(false);
  const [newSystemIp, setNewSystemIp] = useState("");
  const [pairOpen, setPairOpen] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);
  const { toast } = useToast();

  // Sync with live data
  useEffect(() => {
    if (liveSystems) setSystems(liveSystems);
  }, [fleetData]);

  // Configuration Dialog State
  const [selectedSystem, setSelectedSystem] = useState<System | null>(null);
  const [isConfigDialogOpen, setIsConfigDialogOpen] = useState(false);
  const [nodeMode, setNodeMode] = useState<"standalone" | "processing">("standalone");
  const [forwardingTarget, setForwardingTarget] = useState("");

  const openPairDialog = (open: boolean) => {
    setPairOpen(open);
    setPairError(null);
    // Look for devices as soon as the dialog opens, so the list isn't empty
    // until someone finds the Scan button.
    if (open && apiAvailable && !isDiscovering) runDiscovery();
  };

  const handlePair = (address = newSystemIp) => {
    const typed = address.trim();
    if (!typed || isPairing) return;
    setPairError(null);
    if (apiAvailable) {
      setIsPairing(true);
      pairMutation.mutate({ ip: typed }, {
        onSuccess: (node) => {
          setIsPairing(false);
          setNewSystemIp("");
          setPairOpen(false);
          toast({ title: "Device paired", description: `Paired with ${node.hostname} at ${node.ip}.` });
        },
        onError: (err) => {
          setIsPairing(false);
          setPairError(err instanceof Error ? err.message : String(err));
        },
      });
    } else if (demoModeEnabled) {
      setIsPairing(true);
      setTimeout(() => {
        setSystems([...systems, {
          id: `sys-${Date.now()}`, name: "New System", hostname: "airwaves-node-new",
          ip: typed, status: "online", role: "secondary", mode: "standalone", lastSeen: "Just now"
        }]);
        setIsPairing(false);
        setNewSystemIp("");
        setPairOpen(false);
        toast({ title: "Device paired", description: `Paired with ${typed}.` });
      }, 2000);
    } else {
      setPairError("This page has lost its connection to Airwaves OS. Reconnect, then try again.");
    }
  };

  const handleRemove = (id: string) => {
    if (apiAvailable) {
      unpairMutation.mutate(id, {
        onSuccess: (result) => toast({
          title: "Device unpaired",
          description: result.secondary_paused === false
            ? "The secondary could not confirm the pause. Revoke its VPN access at the coordinator."
            : result.secondary_paused ? "VPN sharing paused on the secondary." : "Device removed from Fleet.",
          variant: result.secondary_paused === false ? "destructive" : "default",
        }),
        onError: (err) => toast({ title: "Remove failed", description: String(err), variant: "destructive" }),
      });
    } else if (demoModeEnabled) {
      setSystems(systems.filter(s => s.id !== id));
      toast({ title: "System removed", description: "Node removed from fleet." });
    } else {
      toast({ title: "Manager disconnected", description: "Reconnect to Airwaves OS before removing systems.", variant: "destructive" });
    }
  };

  const openConfigureDialog = (system: System) => {
    setSelectedSystem(system);
    setNodeMode(system.mode || "standalone");
    setForwardingTarget(system.forwardingTarget || "");
    setIsConfigDialogOpen(true);
  };

  const handleSaveConfiguration = () => {
    if (!selectedSystem) return;
    if (!apiAvailable && !demoModeEnabled) {
      toast({ title: "Manager disconnected", description: "Reconnect to Airwaves OS before saving fleet configuration.", variant: "destructive" });
      return;
    }

    const updatedSystems = systems.map(s => 
      s.id === selectedSystem.id 
        ? { ...s, mode: nodeMode, forwardingTarget: nodeMode === "processing" ? forwardingTarget : undefined }
        : s
    );

    setSystems(updatedSystems);
    setIsConfigDialogOpen(false);
    toast({
      title: "Configuration saved",
      description: `Node ${selectedSystem.name} updated successfully.`,
    });
  };

  const getSystemName = (id: string) => {
    return systems.find(s => s.id === id)?.name || id;
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Fleet"
        badge={<DemoBadge show={demoModeEnabled && !liveSystems} />}
        description="Every Airwaves OS device you've paired, with its health, radios and message rate. Pair more to manage them from here."
        actions={
        <Dialog open={pairOpen} onOpenChange={openPairDialog}>
          <DialogTrigger asChild>
            <Button disabled={!!vpn && (!vpn.ready || vpn.role !== "primary")} className="gap-2">
              <Plus className="w-4 h-4" /> Pair a device
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Pair a device</DialogTitle>
              <DialogDescription>
                {vpn ? "Choose a secondary that trusts this primary. Verify its VPN node ID before pairing." : "Pick an Airwaves OS device found on your network, or enter its IP address or hostname."}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              {apiAvailable && !demoModeEnabled && (
                <details className="rounded-lg border p-3 text-sm" open={!!vpn || !!fleetData?.managed_role}>
                  <summary className="cursor-pointer font-medium">{vpn ? "Invite a new secondary" : "Pair over the internet with Fleet VPN"}</summary>
                  <div className="mt-3 space-y-3 text-muted-foreground">
                    {fleetData?.managed_role && <ManagedFleet fleet={fleetData} refresh={() => void refetchFleet()} />}
                    <details open={!fleetData?.managed_role}>
                    <summary className="cursor-pointer">Use your own Tailscale or Headscale network</summary>
                    <p>Run these commands on the devices over SSH or at their consoles. Keep keys and invitations private.</p>
                    {!vpn && <>
                      <p>On a new primary, enter a single-use Tailscale key at the prompt. For Headscale, add your HTTPS server URL after <code>self</code>.</p>
                      <code className="block break-words select-all">sudo docker exec -it airwaves-manager fleet-enroll self &amp;&amp; sudo docker restart airwaves-manager</code>
                      <p>Wait until Fleet VPN connects. Enabling VPN stops LAN polling on this device.</p>
                    </>}
                    <p>On the primary, use a new single-use key to create a 15-minute invitation.</p>
                    <code className="block break-words select-all">sudo docker exec -it airwaves-manager fleet-enroll invite</code>
                    <p>On the secondary, paste the invitation when prompted. It will appear here automatically after connecting.</p>
                    <code className="block break-words select-all">sudo docker exec -it airwaves-manager fleet-enroll join &amp;&amp; sudo docker restart airwaves-manager</code>
                    </details>
                  </div>
                </details>
              )}
              {/* Auto-discovery */}
              {apiAvailable && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-sm font-medium">{vpn ? "Visible VPN nodes" : "Found on your network"}</Label>
                    <Button variant="ghost" size="sm" onClick={() => runDiscovery()} disabled={isDiscovering}>
                      {isDiscovering ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Search className="w-3 h-3 mr-1" />}
                      {isDiscovering ? "Scanning…" : "Scan again"}
                    </Button>
                  </div>
                  {isDiscovering && !discoveredNodes?.length ? (
                    <p className="text-sm text-muted-foreground text-center py-2">Looking for Airwaves OS devices on your network…</p>
                  ) : discoveredNodes && discoveredNodes.length > 0 ? (
                    <div className="space-y-2">
                      {discoveredNodes.map(node => (
                        <div key={node.ip} className="flex items-center justify-between p-3 border rounded-lg bg-muted/30">
                          <div className="flex items-center gap-2">
                            <Radio className="w-4 h-4 text-primary" />
                            <div>
                              <div className="text-sm font-medium">{node.hostname}</div>
                              <div className="text-xs text-muted-foreground font-mono">{vpn ? node.address : node.ip}</div>
                            </div>
                          </div>
                          {node.already_paired ? (
                            <Badge variant="secondary" className="text-xs">Paired</Badge>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isPairing}
                              onClick={() => {
                                const address = node.address ?? node.ip;
                                setNewSystemIp(address);
                                handlePair(address);
                              }}
                            >
                              Pair
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : discoveredNodes ? (
                    <p className="text-sm text-muted-foreground text-center py-2">
                      {vpn ? "No VPN peers visible. Check enrollment and access rules." : "No other Airwaves OS devices answered. You can still enter an address below."}
                    </p>
                  ) : null}
                  <Separator className="my-2" />
                </div>
              )}

              {/* Manual IP entry */}
              <div className="space-y-2">
                <Label htmlFor="pair-address">{vpn ? "VPN node ID" : "IP address or hostname"}</Label>
                <Input
                  id="pair-address"
                  placeholder={vpn ? "Secondary node ID" : "192.168.1.20 or airwaves-1a2b3c.local"}
                  value={newSystemIp}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={pairError ? true : undefined}
                  onChange={(e) => { setNewSystemIp(e.target.value); setPairError(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") handlePair(); }}
                />
                <p className="text-xs text-muted-foreground">
                  {vpn ? "Copy the node ID from Fleet on the secondary." : "The address you use to open that device in a browser, with or without http://."}
                </p>
              </div>

              {pairError && (
                <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  <div>
                    <div className="font-medium">Couldn't pair</div>
                    <div className="text-muted-foreground">{pairError}</div>
                  </div>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button onClick={() => handlePair()} disabled={!newSystemIp.trim() || isPairing}>
                {isPairing ? <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Pairing…</> : "Pair device"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        }
      />

      {vpn && (
        <Card className="gap-2 p-5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <strong>Fleet VPN</strong>
            <Badge variant={vpn.ready ? "secondary" : "destructive"}>
              {vpn.paused ? "Paused" : vpn.ready && vpn.online !== false ? "Connected" : "Check enrollment"}
            </Badge>
            <span className="capitalize">{vpn.role}</span>
            <Button className="ml-auto" variant="outline" size="sm" disabled={changingAccess} onClick={async () => {
              setChangingAccess(true);
              try {
                await fleetApi.setPaused(!vpn.paused);
                await refetchFleet();
              } catch (err) {
                toast({ title: "Couldn’t change VPN access", description: String(err), variant: "destructive" });
              } finally {
                setChangingAccess(false);
              }
            }}>{vpn.paused ? "Resume locally" : "Pause sharing"}</Button>
          </div>
          {vpn.node_id && <div>Node ID <code className="select-all">{vpn.node_id}</code></div>}
          {vpn.role === "secondary" && <div>Trusted primary <code>{vpn.primary}</code></div>}
          <p className="text-muted-foreground">
            {vpn.role === "primary"
              ? "Choose Pair a device to invite a secondary or select an enrolled device."
              : "Only your designated primary can read health, counts and any decoded messages you choose to share."}
            {" "}LAN polling is off. Data forwarding has separate settings.
          </p>
          {vpn.paused && fleetData?.managed_role === "primary" && !demoModeEnabled &&
            <ManagedFleet fleet={fleetData} refresh={() => void refetchFleet()} />}
          {fleetData && <FleetLinks fleet={fleetData} check={() => void refetchFleet()} />}
          {fleetData?.peers.some(p => !p.vpn_id) && <p>Pair existing LAN devices again over the VPN to resume polling.</p>}
        </Card>
      )}
      <FleetSummary systems={systems} />
      {fleetData && vpn?.role === "primary" && fleetData.peers.some(p => p.vpn_id) && (
        <details className="rounded-xl border bg-card p-4">
          <summary className="cursor-pointer font-medium">VPN topology · {fleetData.peers.filter(p => p.vpn_id && p.status === "online").length} of {fleetData.peers.filter(p => p.vpn_id).length} reachable</summary>
          <p className="mt-2 text-sm text-muted-foreground">Green indicates a successful health check. Message sharing is configured separately on each receiver.</p>
          <div className="overflow-x-auto">
            <div className="mx-auto min-w-[580px] max-w-3xl">
              <FleetTopology nodes={[{ ...fleetData.local_node, isLocal: true }, ...fleetData.peers.filter(p => p.vpn_id)]} />
            </div>
          </div>
        </details>
      )}

      {fleetData && vpn?.role === "primary" && fleetData.peers.some(p => p.vpn_id) && (
        <details className="rounded-xl border bg-card p-4" open={coverageOpen} onToggle={e => setCoverageOpen(e.currentTarget.open)}>
          <summary className="cursor-pointer font-medium">Observed coverage by receiver</summary>
          {coverageOpen && <Suspense fallback={<p>Loading map…</p>}>
            <FleetCoverage peers={fleetData.peers.filter(p => p.vpn_id)} />
          </Suspense>}
        </details>
      )}

      {apiAvailable && fleetError && (
        <LiveDataErrorNotice
          message="Couldn't load fleet status from the device."
          onRetry={() => refetchFleet()}
        />
      )}

      {apiAvailable && fleetLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
        </div>
      ) : (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 2xl:grid-cols-3">
        {systems.map((system, index) => (
          <DeviceCard
            isLocal={liveSystems ? index === 0 : system.role === "primary"}
            key={system.id}
            system={system}
            forwardingTo={system.forwardingTarget ? getSystemName(system.forwardingTarget) : undefined}
            onConfigure={() => openConfigureDialog(system)}
            onRemove={() => handleRemove(system.id)}
          />
        ))}
      </div>
      )}

      <Dialog open={isConfigDialogOpen} onOpenChange={setIsConfigDialogOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>Configure node: {selectedSystem?.name}</DialogTitle>
            <DialogDescription>
              Set the operational mode and data flow for this system node.
            </DialogDescription>
          </DialogHeader>
          
          <div className="py-4 space-y-6">
            <RadioGroup 
              value={nodeMode} 
              onValueChange={(val: "standalone" | "processing") => setNodeMode(val)}
              className="grid gap-4"
            >
              <div className="flex items-start space-x-3 space-y-0 rounded-md border p-4 hover:bg-muted/50 cursor-pointer [&:has(:checked)]:border-primary [&:has(:checked)]:bg-primary/5 transition-colors">
                <RadioGroupItem value="standalone" id="standalone" className="mt-1" />
                <div className="grid gap-1.5">
                  <Label htmlFor="standalone" className="font-medium cursor-pointer">
                    Standalone
                  </Label>
                  <p className="text-sm text-muted-foreground">
                    Node processes data locally and stores it on its own database. Operates independently.
                  </p>
                </div>
              </div>
              
              <div className="flex items-start space-x-3 space-y-0 rounded-md border p-4 hover:bg-muted/50 cursor-pointer [&:has(:checked)]:border-primary [&:has(:checked)]:bg-primary/5 transition-colors">
                <RadioGroupItem value="processing" id="processing" className="mt-1" />
                <div className="grid gap-1.5">
                  <Label htmlFor="processing" className="font-medium cursor-pointer">
                    Processing node
                  </Label>
                  <p className="text-sm text-muted-foreground">
                    Node processes signals but forwards all decoded data to another node. No local storage.
                  </p>
                </div>
              </div>
            </RadioGroup>

            {nodeMode === "processing" && (
              <div className="space-y-2 animate-in fade-in slide-in-from-top-2 duration-300 bg-muted/30 p-4 rounded-md border border-border/50">
                <Label htmlFor="target">Forwarding target node</Label>
                <Select value={forwardingTarget} onValueChange={setForwardingTarget}>
                  <SelectTrigger id="target" className="w-full bg-background/50">
                    <SelectValue placeholder="Select a destination node" />
                  </SelectTrigger>
                  <SelectContent>
                    {systems
                      .filter(s => s.id !== selectedSystem?.id && s.status === 'online')
                      .map(s => (
                        <SelectItem key={s.id} value={s.id}>
                          <div className="flex flex-col text-left">
                            <span className="font-medium">{s.name}</span>
                            <span className="text-xs text-muted-foreground">{s.ip}</span>
                          </div>
                        </SelectItem>
                      ))
                    }
                    {systems.filter(s => s.id !== selectedSystem?.id && s.status === 'online').length === 0 && (
                      <div className="p-2 text-xs text-muted-foreground text-center">
                        No available online nodes found.
                      </div>
                    )}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Select an active node to receive the decoded data stream.
                </p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsConfigDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveConfiguration} disabled={nodeMode === "processing" && !forwardingTarget}>
              <Check className="w-4 h-4 mr-2" /> Save configuration
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Data Forwarding Configuration */}
      {apiAvailable && (!vpn || vpn.role === "secondary") && (
        <Card className="bg-card/50 backdrop-blur-sm border-border/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ArrowRight className="w-5 h-5 text-primary" /> Data forwarding
            </CardTitle>
            <CardDescription>
              {vpn ? "Share local decoder events only with your trusted primary. Forwarding waits while sharing is paused." : "Configure how decoded messages are shared between fleet nodes."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-base">Forwarding mode</Label>
                <p className="text-sm text-muted-foreground">
                  {fwdConfig?.mode === 'all' ? 'Forwarding all decoded messages' :
                   fwdConfig?.mode === 'selective' ? 'Forwarding selected decoders' :
                   'Standalone: not forwarding'}
                </p>
              </div>
              <Select disabled={checkpoint.isPending}
                value={fwdConfig?.mode ?? 'disabled'}
                onValueChange={(mode) => {
                  if (fwdConfig) {
                    updateFwdConfig.mutate({
                      ...fwdConfig,
                      ...(vpn ? { target_ip: "fleet-vpn", target_port: 9443 } : {}),
                      enabled: mode !== "disabled",
                      mode: mode as typeof fwdConfig.mode,
                    }, { onError: (err) => toast({ title: "Forwarding unchanged", description: String(err), variant: "destructive" }) });
                  }
                }}
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="disabled">Standalone</SelectItem>
                  <SelectItem value="all">Forward all</SelectItem>
                  <SelectItem value="selective">Selective</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {vpn?.role === "secondary" && fwdConfig?.enabled && fwdConfig.persist_queue !== undefined && (
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-1" checked={fwdConfig.persist_queue} disabled={updateFwdConfig.isPending || checkpoint.isPending}
                  onChange={e => checkpoint.mutate(e.target.checked)} />
                <span>Save undelivered events on this receiver
                  <span className="block text-muted-foreground">Every 30 seconds, save up to 1,000 events (8 MiB) in a local, unencrypted file. Restarts can repeat or lose recent events. Pausing or changing sharing clears the queue.</span>
                </span>
              </label>
            )}
            {fwdConfig?.mode === "selective" && (
              <div className="space-y-2">
                <Label htmlFor="decoder-ids">Decoder IDs to share, separated by commas</Label>
                <Input id="decoder-ids" disabled={checkpoint.isPending} key={fwdConfig.decoders.join(",")} defaultValue={fwdConfig.decoders.join(", ")}
                  placeholder="acarsdec, dumpvdl2, dumphfdl"
                  onBlur={(e) => {
                    const decoders = Array.from(new Set(e.target.value.split(",").map(s => s.trim()).filter(Boolean)));
                    if (decoders.join(",") !== fwdConfig.decoders.join(",")) updateFwdConfig.mutate({ ...fwdConfig, decoders });
                  }} />
                {!fwdConfig.decoders.length && <p className="text-xs text-muted-foreground">No decoders selected. Nothing will be shared.</p>}
              </div>
            )}
            {!vpn && fwdConfig?.mode !== 'disabled' && (
              <>
                <Separator />
                <div className="grid gap-2">
                  <Label>Target node IP</Label>
                  <div className="flex gap-2">
                    <Input
                      placeholder="192.168.1.x"
                      defaultValue={fwdConfig?.target_ip}
                      key={fwdConfig?.target_ip}
                      onChange={(e) => {
                        if (fwdConfig) {
                          // Debounced save on blur
                          e.target.dataset.value = e.target.value;
                        }
                      }}
                      onBlur={(e) => {
                        if (fwdConfig && e.target.value !== fwdConfig.target_ip) {
                          updateFwdConfig.mutate({ ...fwdConfig, target_ip: e.target.value });
                        }
                      }}
                    />
                  </div>
                </div>
              </>
            )}

            {fwdStats && (fwdStats.messages_forwarded > 0 || fwdStats.messages_received > 0) && (
              <>
                <Separator />
                <div className="grid grid-cols-3 gap-4">
                  {[
                    { label: "Forwarded", value: fwdStats.messages_forwarded, bad: false },
                    { label: "Received", value: fwdStats.messages_received, bad: false },
                    { label: "Failed", value: fwdStats.messages_failed, bad: fwdStats.messages_failed > 0 },
                  ].map((c) => (
                    <div key={c.label}>
                      <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{c.label}</div>
                      <div className={cn("mt-1 text-2xl font-semibold tabular-nums", c.bad && "text-red-500")}>
                        {c.value.toLocaleString("en-US")}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function lastSeenText(value: string): string {
  const t = Date.parse(value.replace(" UTC", "Z").replace(" ", "T"));
  if (Number.isNaN(t)) return value;
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function FleetSummary({ systems }: { systems: System[] }) {
  const online = systems.filter((s) => s.status === "online");
  // Undefined when no online device reports the value, so it shows as a dash.
  const sum = (pick: (h: NodeHealth) => number | undefined) => {
    const values = online.map((s) => (s.health ? pick(s.health) : undefined)).filter((v): v is number => v !== undefined);
    return values.length ? values.reduce((a, b) => a + b, 0) : undefined;
  };
  const reporting = online.some((s) => s.health?.messagesPerMinute !== undefined);
  const offline = systems.length - online.length;
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatTile
        label="Devices"
        value={systems.length}
        icon={Server}
        hint={offline ? `${online.length} online, ${offline} offline` : "All online"}
        tone={offline ? "warn" : undefined}
      />
      <StatTile
        label="Messages"
        value={reporting ? perMinute(sum((h) => h.messagesPerMinute) ?? 0) : "–"}
        unit={reporting ? "/ min" : undefined}
        icon={MessageSquare}
        hint="Across the fleet"
      />
      <StatTile label="Radios" value={sum((h) => h.radios) ?? "–"} icon={Radio} hint="Connected to online devices" />
      <StatTile label="Apps running" value={sum((h) => h.appsRunning) ?? "–"} icon={AppWindow} hint="Decoders and feeders" />
    </div>
  );
}

function Meter({ label, value, warnAt = 75, badAt = 90 }: { label: string; value?: number; warnAt?: number; badAt?: number }) {
  const v = value === undefined || Number.isNaN(value) ? undefined : Math.max(0, Math.min(100, value));
  const tone = v === undefined ? "" : v >= badAt ? "bg-red-500" : v >= warnAt ? "bg-amber-500" : "bg-primary";
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">{v === undefined ? "–" : `${Math.round(v)}%`}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full transition-all", tone)} style={{ width: `${v ?? 0}%` }} />
      </div>
    </div>
  );
}

function Fact({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted/70">
        <Icon className="h-4 w-4 text-muted-foreground" />
      </div>
      <div className="min-w-0">
        <div className="text-[11px] text-muted-foreground">{label}</div>
        <div className="truncate text-sm font-medium tabular-nums">{value}</div>
      </div>
    </div>
  );
}

function DeviceCard({
  isLocal,
  system,
  forwardingTo,
  onConfigure,
  onRemove,
}: {
  isLocal: boolean;
  system: System;
  forwardingTo?: string;
  onConfigure: () => void;
  onRemove: () => void;
}) {
  const h = system.health;
  const online = system.status === "online";
  const series = (h?.messageSeries ?? []).map((v, i) => ({ i, v }));
  const subtitle = [system.hostname, system.ip && system.ip !== "unknown" ? system.ip : undefined].filter(Boolean).join(" · ");

  return (
    <Card className={cn("gap-0 overflow-hidden py-0 transition-colors", online ? "hover:border-primary/40" : "opacity-80")}>
      <div className="flex items-start justify-between gap-3 p-5 pb-4">
        <div className="flex min-w-0 items-start gap-3">
          <div className={cn("mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", online ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
            <Server className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-lg font-semibold tracking-tight">{system.name}</h2>
              {isLocal && <Badge variant="secondary" className="h-5 shrink-0 text-[10px] font-medium">This device</Badge>}
            </div>
            <div className="truncate font-mono text-xs text-muted-foreground">{subtitle}</div>
            {h?.model && <div className="mt-0.5 truncate text-xs text-muted-foreground">{h.model}</div>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
            online ? "bg-emerald-500/10 text-emerald-500" : "bg-muted text-muted-foreground",
          )}>
            <span className={cn("h-1.5 w-1.5 rounded-full", online ? "bg-emerald-500" : "bg-muted-foreground")} />
            {online ? "Online" : "Offline"}
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Device actions">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onConfigure} disabled={!online}>
                <Settings className="mr-2 h-4 w-4" /> Configure
              </DropdownMenuItem>
              {!isLocal && (
                <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={onRemove}>
                  <Trash2 className="mr-2 h-4 w-4" /> Unpair
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {online ? (
        <>
          <div className="border-y border-border/60 bg-muted/20 px-5 py-4">
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-xs text-muted-foreground">Messages</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold tabular-nums tracking-tight">
                    {h?.messagesPerMinute !== undefined ? perMinute(h.messagesPerMinute) : "–"}
                  </span>
                  {h?.messagesPerMinute !== undefined && <span className="text-xs text-muted-foreground">/ min</span>}
                </div>
              </div>
              <div className="h-12 flex-1 max-w-[60%]">
                {series.length > 1 && series.some((p) => p.v > 0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={series} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
                      <defs>
                        <linearGradient id={`fleet-${system.id}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <Area type="monotone" dataKey="v" stroke="hsl(var(--primary))" strokeWidth={1.5} fill={`url(#fleet-${system.id})`} isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-end justify-end text-xs text-muted-foreground">
                    {series.length > 1 ? "No messages in the last hour" : "No history reported yet"}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-5 p-5">
            <div className="grid grid-cols-3 gap-4">
              <Meter label="CPU" value={h?.cpuPercent} />
              <Meter label="Memory" value={h?.memoryPercent} />
              <Meter label="Disk" value={h?.diskPercent} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Fact icon={Radio} label="Radios" value={h?.radios ?? "–"} />
              <Fact icon={AppWindow} label="Apps" value={h?.appsRunning ?? "–"} />
              <Fact icon={Thermometer} label="Temperature" value={h?.temperature != null ? `${Math.round(h.temperature)} °C` : "–"} />
              <Fact icon={Clock} label="Up for" value={h?.uptimeSeconds !== undefined ? formatUptime(h.uptimeSeconds) : "–"} />
              <Fact icon={Cpu} label="Airwaves OS" value={h?.version ? `v${h.version.replace(/^v/, "")}` : "–"} />
              <Fact
                icon={system.mode === "processing" ? Activity : Server}
                label="Mode"
                value={system.mode === "processing" ? "Forwarding" : "Standalone"}
              />
            </div>
            {system.mode === "processing" && forwardingTo && (
              <div className="flex items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs">
                <ArrowRight className="h-3.5 w-3.5 text-primary" />
                <span className="text-muted-foreground">Sends decoded messages to</span>
                <span className="truncate font-medium">{forwardingTo}</span>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="border-t border-border/60 px-5 py-6 text-sm text-muted-foreground">
          Last seen {lastSeenText(system.lastSeen).toLowerCase()}.{" "}
          {h?.version ? `Running Airwaves OS v${h.version.replace(/^v/, "")} then. ` : ""}
          Check that it's powered on and on the same network.
        </div>
      )}
    </Card>
  );
}
