import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Monitor, Shield, Network, Loader2, Wifi, WifiOff, Signal,
  Download, Upload, HardDrive, RotateCcw, CheckCircle2, Power, DownloadCloud, EyeOff
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ALTITUDE_UNITS, altitudeUnitLabel, setAltitudeUnit, useAltitudeUnit, type AltitudeUnit,
} from "@/lib/altitude";
import { Link } from "wouter";
import { useEffect, useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useConfig, useSystemInfo } from "@/hooks/useAirwavesApi";
import { demoModeEnabled } from "@/lib/demoMode";
import InstallToDisk from "@/components/InstallToDisk";
import SshSetting from "@/components/SshSetting";
import GlobalDnsSetting from "@/components/GlobalDnsSetting";
import AutoUpdateSetting from "@/components/AutoUpdateSetting";
import ProfilingSetting from "@/components/ProfilingSetting";
import LocationSetting from "@/components/LocationSetting";
import { useApiStatus } from "@/hooks/useApiStatus";
import { useManagerEvents } from "@/hooks/useManagerEvents";
import { useToast } from "@/hooks/use-toast";
import { wifiApi, configApi, systemApi, type WifiStatus, type WifiNetwork } from "@/lib/api";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";

export default function Settings() {
  const altitudeUnit = useAltitudeUnit();
  const apiAvailable = useApiStatus();
  const { data: config } = useConfig();
  const { data: sysInfo } = useSystemInfo();
  const { connected: wsConnected } = useManagerEvents();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const hostnameRef = useRef<HTMLInputElement>(null);

  const hostname = config?.device?.hostname || sysInfo?.hostname || (demoModeEnabled ? "airwaves-station-1" : "");
  const osVersion = sysInfo?.airwaves_version ?? "1.0.0";
  const osCodename = sysInfo?.airwaves_codename;
  const osBuildInfo = sysInfo
    ? [
        sysInfo.airwaves_board && `board ${sysInfo.airwaves_board}`,
        sysInfo.os,
        sysInfo.airwaves_build_date && `built ${sysInfo.airwaves_build_date.split("T")[0]}`,
      ]
        .filter(Boolean)
        .join(" • ")
    : "";

  // WiFi state
  const [wifiStatus, setWifiStatus] = useState<WifiStatus | null>(null);
  const [wifiNetworks, setWifiNetworks] = useState<WifiNetwork[]>([]);
  const [wifiScanning, setWifiScanning] = useState(false);
  const [wifiConnecting, setWifiConnecting] = useState(false);
  const [selectedSsid, setSelectedSsid] = useState("");
  const [wifiPassword, setWifiPassword] = useState("");

  // Backup state
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // Fetch WiFi status on load
  useEffect(() => {
    if (apiAvailable) {
      wifiApi.getStatus().then(setWifiStatus).catch(() => {});
    }
  }, [apiAvailable]);

  const [savingHostname, setSavingHostname] = useState(false);
  const [powerAction, setPowerAction] = useState<null | "reboot" | "shutdown">(null);

  const handleSaveHostname = async () => {
    const newHostname = hostnameRef.current?.value?.trim().toLowerCase();
    if (!newHostname) return;
    if (!apiAvailable) {
      toast({ title: "Offline", description: "Connect to a device to change the hostname.", variant: "destructive" });
      return;
    }
    setSavingHostname(true);
    try {
      // Persistently change the system hostname on the host; the manager also
      // mirrors it into config.json and restarts avahi/mDNS.
      await systemApi.setHostname(newHostname);
      toast({ title: "Hostname updated", description: `System hostname set to ${newHostname}.` });
    } catch (err) {
      toast({ title: "Save failed", description: String(err), variant: "destructive" });
    } finally {
      setSavingHostname(false);
    }
  };

  const handleReboot = async () => {
    if (!window.confirm("Reboot the device now? The control panel will be unavailable for a minute or two.")) return;
    setPowerAction("reboot");
    try {
      await systemApi.reboot();
      toast({ title: "Rebooting", description: "The device is restarting. This page will reconnect shortly." });
    } catch (err) {
      toast({ title: "Reboot failed", description: String(err), variant: "destructive" });
      setPowerAction(null);
    }
  };

  const handleShutdown = async () => {
    if (!window.confirm("Power off the device now? You will need physical access to turn it back on.")) return;
    setPowerAction("shutdown");
    try {
      await systemApi.shutdown();
      toast({ title: "Shutting down", description: "The device is powering off." });
    } catch (err) {
      toast({ title: "Shutdown failed", description: String(err), variant: "destructive" });
      setPowerAction(null);
    }
  };

  const scanWifi = async () => {
    setWifiScanning(true);
    try {
      const networks = await wifiApi.scan();
      setWifiNetworks(networks);
    } catch { /* no wifi */ }
    finally { setWifiScanning(false); }
  };

  const connectWifi = async () => {
    if (!selectedSsid) return;
    setWifiConnecting(true);
    try {
      await wifiApi.connect(selectedSsid, wifiPassword || undefined);
      await new Promise(r => setTimeout(r, 5000));
      const status = await wifiApi.getStatus();
      setWifiStatus(status);
      toast({ title: "WiFi Connected", description: `Connected to ${selectedSsid}` });
      setSelectedSsid("");
      setWifiPassword("");
      setWifiNetworks([]);
    } catch {
      toast({ title: "Connection failed", variant: "destructive" });
    } finally { setWifiConnecting(false); }
  };

  const handleBackup = async () => {
    setBackingUp(true);
    try {
      const backup = await configApi.backup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `airwaves-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Revoking right after click() can cancel the download in some
      // browsers, so give it time to start.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast({ title: "Backup downloaded" });
    } catch {
      toast({ title: "Backup failed", variant: "destructive" });
    } finally { setBackingUp(false); }
  };

  const handleRestore = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      setRestoring(true);
      try {
        const text = await file.text();
        const backup = JSON.parse(text);
        await configApi.restore(backup);
        // The restore can change any setting, feed or app, so refetch
        // everything instead of showing pre-restore values until they go stale.
        await queryClient.invalidateQueries();
        toast({ title: "Restore complete", description: "Configuration restored. Reboot recommended." });
      } catch {
        toast({ title: "Restore failed", description: "Invalid backup file.", variant: "destructive" });
      } finally { setRestoring(false); }
    };
    input.click();
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Appearance, location, network, access and updates for this device.</p>
      </div>

      <div className="grid gap-6">
        {/* Appearance */}
        <Card className="bg-card/50 backdrop-blur-sm border-border/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Monitor className="w-5 h-5 text-primary" /> Appearance
            </CardTitle>
            <CardDescription>Customize how Airwaves OS looks on your display.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-base">Interface theme</Label>
                <p className="text-sm text-muted-foreground">Select your preferred color scheme.</p>
              </div>
              <ThemeSwitcher />
            </div>
            <Separator className="my-4" />
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="altitude-unit" className="text-base">Altitude units</Label>
                <p className="text-sm text-muted-foreground">How aircraft altitudes are shown on the tracking map. Automatic follows your browser's region.</p>
              </div>
              <Select value={altitudeUnit} onValueChange={(v) => setAltitudeUnit(v as AltitudeUnit)}>
                <SelectTrigger id="altitude-unit" className="w-[200px]" data-testid="select-altitude-unit">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ALTITUDE_UNITS.map((u) => (
                    <SelectItem key={u} value={u}>{altitudeUnitLabel(u)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {/* Location: position, what is shared, MLAT */}
        <LocationSetting apiAvailable={apiAvailable} />

        {/* Network & Host */}
        <Card className="bg-card/50 backdrop-blur-sm border-border/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Network className="w-5 h-5 text-primary" /> Network & host
            </CardTitle>
            <CardDescription>Hostname, WiFi, and connection status.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-2">
              <Label htmlFor="hostname">Device hostname</Label>
              <div className="flex gap-2">
                <Input id="hostname" ref={hostnameRef} defaultValue={hostname} key={hostname} />
                <Button onClick={handleSaveHostname} disabled={savingHostname}>
                  {savingHostname ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save"}
                </Button>
              </div>
            </div>

            <Separator />

            {/* WiFi Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label className="text-base flex items-center gap-2">
                    {wifiStatus?.connected ? <Wifi className="w-4 h-4 text-emerald-500" /> : <WifiOff className="w-4 h-4 text-muted-foreground" />}
                    WiFi
                  </Label>
                  <p className="text-sm text-muted-foreground">
                    {wifiStatus?.connected ? `Connected to ${wifiStatus.ssid}` :
                     wifiStatus?.enabled ? "Not connected" : "No WiFi adapter detected"}
                  </p>
                </div>
                {apiAvailable && wifiStatus?.enabled && (
                  <Button variant="outline" size="sm" onClick={scanWifi} disabled={wifiScanning}>
                    {wifiScanning ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Signal className="w-3 h-3 mr-1" />}
                    Scan
                  </Button>
                )}
              </div>

              {wifiNetworks.length > 0 && (
                <div className="space-y-2">
                  {wifiNetworks.slice(0, 5).map(net => (
                    <div
                      key={net.ssid}
                      className={`flex items-center justify-between p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        selectedSsid === net.ssid ? "border-primary bg-primary/5" : "border-border/50 hover:bg-muted/50"
                      }`}
                      onClick={() => setSelectedSsid(net.ssid)}
                    >
                      <div className="flex items-center gap-2">
                        <Signal className="w-3 h-3 text-muted-foreground" />
                        <span className="text-sm">{net.ssid}</span>
                        {net.connected && <Badge variant="secondary" className="text-[10px]">Current</Badge>}
                      </div>
                      <span className="text-xs text-muted-foreground">{net.signal} dBm</span>
                    </div>
                  ))}

                  {selectedSsid && (
                    <div className="flex gap-2 pt-1">
                      <Input
                        type="password"
                        placeholder="Password"
                        value={wifiPassword}
                        onChange={e => setWifiPassword(e.target.value)}
                        className="flex-1"
                      />
                      <Button onClick={connectWifi} disabled={wifiConnecting} size="sm">
                        {wifiConnecting ? <Loader2 className="w-3 h-3 animate-spin" /> : "Connect"}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <Separator />

            <SshSetting apiAvailable={apiAvailable} />

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-base">Manager connection</Label>
                <p className="text-sm text-muted-foreground">Real-time link to system manager.</p>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <div className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-500' : apiAvailable ? 'bg-amber-500' : 'bg-zinc-500'}`} />
                <span className="text-muted-foreground">
                  {wsConnected ? 'Live' : apiAvailable ? 'REST only' : 'Offline'}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        <GlobalDnsSetting apiAvailable={apiAvailable} />

        {/* Updates */}
        <Card className="bg-card/50 backdrop-blur-sm border-border/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-primary" /> Updates
            </CardTitle>
            <CardDescription>Manage software updates.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium">Airwaves OS core</div>
                <div className="text-sm text-muted-foreground">
                  Current: v{osVersion}{osCodename ? ` “${osCodename}”` : ""}
                </div>
                {osBuildInfo && (
                  <div className="text-xs text-muted-foreground/70 mt-0.5">{osBuildInfo}</div>
                )}
              </div>
              <Link href="/updates">
                <Button variant="outline">
                  <DownloadCloud className="w-4 h-4 mr-2" /> Check for updates
                </Button>
              </Link>
            </div>
            <Separator />
            <AutoUpdateSetting apiAvailable={apiAvailable} />
          </CardContent>
        </Card>

        {/* Privacy */}
        <Card className="bg-card/50 backdrop-blur-sm border-border/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <EyeOff className="w-5 h-5 text-primary" /> Privacy
            </CardTitle>
            <CardDescription>What this device shares beyond the feeds you set up.</CardDescription>
          </CardHeader>
          <CardContent>
            <ProfilingSetting apiAvailable={apiAvailable} />
          </CardContent>
        </Card>

        {/* Install to disk (live USB -> internal drive) */}
        <InstallToDisk />

        {/* Power */}
        <Card className="bg-card/50 backdrop-blur-sm border-border/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Power className="w-5 h-5 text-primary" /> Power
            </CardTitle>
            <CardDescription>Reboot or power off the device.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-base">Reboot</Label>
                <p className="text-sm text-muted-foreground">Restart the device and all running apps.</p>
              </div>
              <Button
                variant="outline"
                onClick={handleReboot}
                disabled={!apiAvailable || powerAction !== null}
              >
                {powerAction === "reboot" ? <Loader2 className="w-4 h-4 animate-spin" /> : <><RotateCcw className="w-4 h-4 mr-2" /> Reboot</>}
              </Button>
            </div>
            <Separator />
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-base text-red-500">Power off</Label>
                <p className="text-sm text-muted-foreground">Shut down the device. Requires physical access to restart.</p>
              </div>
              <Button
                variant="destructive"
                onClick={handleShutdown}
                disabled={!apiAvailable || powerAction !== null}
              >
                {powerAction === "shutdown" ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Power className="w-4 h-4 mr-2" /> Power off</>}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Backup & Restore */}
        <Card className="bg-card/50 backdrop-blur-sm border-border/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HardDrive className="w-5 h-5 text-primary" /> Backup & restore
            </CardTitle>
            <CardDescription>
              Export or import the manager's configuration as JSON. For a full encrypted backup with Wi-Fi, SSH keys and logs, use{" "}
              <Link href="/backups" className="text-primary hover:underline">Backups</Link>.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-base">Export backup</Label>
                <p className="text-sm text-muted-foreground">Download system config and catalog as JSON.</p>
              </div>
              <Button variant="outline" onClick={handleBackup} disabled={backingUp || !apiAvailable}>
                {backingUp ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Download className="w-4 h-4 mr-2" />}
                Export
              </Button>
            </div>
            <Separator />
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-base">Restore from Backup</Label>
                <p className="text-sm text-muted-foreground">Import a previously exported backup file.</p>
              </div>
              <Button variant="outline" onClick={handleRestore} disabled={restoring || !apiAvailable}>
                {restoring ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Upload className="w-4 h-4 mr-2" />}
                Import
              </Button>
            </div>
            <Separator />
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-base">Reset setup wizard</Label>
                <p className="text-sm text-muted-foreground">Show the first-boot setup wizard again.</p>
              </div>
              <Button variant="outline" onClick={() => {
                localStorage.removeItem('airwaves_setup_complete');
                toast({ title: "Setup reset", description: "Reload the page to see the setup wizard." });
              }}>
                <RotateCcw className="w-4 h-4 mr-2" /> Reset
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
