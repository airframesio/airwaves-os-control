import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Wifi, WifiOff, Radio, MapPin, Globe, Check, ChevronRight, ChevronLeft,
  Loader2, Signal, Usb, CheckCircle2, XCircle, ArrowRight, Gauge,
  Wand2,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import ProfilingExplainer, {
  DEFAULT_PROFILING_INTERVAL, PROFILING_INTERVALS, profilingIntervalLabel,
} from "@/components/ProfilingExplainer";
import StationLocationPicker, { type PickMeta } from "@/components/StationLocationPicker";
import { cn } from "@/lib/utils";
import { demoModeEnabled } from "@/lib/demoMode";
import { useApiStatus } from "@/hooks/useApiStatus";
import {
  systemApi, wifiApi, hardwareApi, configApi, profilingApi, locationApi, isNotFound,
  type WifiNetwork, type SdrDevice, type AirwavesConfig
} from "@/lib/api";

const STEPS = [
  { id: "welcome", title: "Welcome", icon: Radio },
  { id: "network", title: "Network", icon: Wifi },
  { id: "hardware", title: "Hardware", icon: Usb },
  { id: "station", title: "Station", icon: MapPin },
  { id: "profiling", title: "Hardware profiling", icon: Gauge },
  { id: "complete", title: "Complete", icon: Check },
];

export default function SetupWizard({ onComplete }: { onComplete: () => void }) {
  const apiAvailable = useApiStatus();
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Network state
  const [wifiNetworks, setWifiNetworks] = useState<WifiNetwork[]>([]);
  const [selectedSsid, setSelectedSsid] = useState("");
  const [wifiPassword, setWifiPassword] = useState("");
  const [networkConnected, setNetworkConnected] = useState(false);
  const [scanning, setScanning] = useState(false);

  // Hardware state
  const [sdrDevices, setSdrDevices] = useState<SdrDevice[]>([]);
  const [detectingHardware, setDetectingHardware] = useState(false);

  // Station state
  const [stationName, setStationName] = useState("");
  const [latitude, setLatitude] = useState("");
  const [locationMeta, setLocationMeta] = useState<PickMeta>({ source: "manual", accuracy_m: null });
  const [longitude, setLongitude] = useState("");
  const [operator, setOperator] = useState("");

  // Hardware profiling: off unless the person turns it on here.
  const [shareProfiles, setShareProfiles] = useState(false);
  const [profileInterval, setProfileInterval] = useState(DEFAULT_PROFILING_INTERVAL);
  // A manager older than the control app has no profiling routes: the step
  // is left out and setup saves without it.
  const [profilingSupported, setProfilingSupported] = useState(true);

  useEffect(() => {
    if (!apiAvailable) return;
    let cancelled = false;
    profilingApi.status().catch((err) => {
      if (!cancelled && isNotFound(err)) setProfilingSupported(false);
    });
    return () => {
      cancelled = true;
    };
  }, [apiAvailable]);

  const steps = profilingSupported ? STEPS : STEPS.filter((s) => s.id !== "profiling");
  const stepIndex = Math.min(step, steps.length - 1);
  const stepId = steps[stepIndex].id;
  const progress = ((stepIndex + 1) / steps.length) * 100;

  const profilingMissing = () => {
    setProfilingSupported(false);
    setShareProfiles(false);
    setStep(STEPS.length - 2); // "complete", once the profiling step is left out
  };

  const scanWifi = async () => {
    setScanning(true);
    try {
      if (apiAvailable) {
        const networks = await wifiApi.scan();
        setWifiNetworks(networks);
        const status = await wifiApi.getStatus();
        setNetworkConnected(status.connected);
      } else {
        // Demo mode: simulated WiFi networks
        await new Promise(r => setTimeout(r, 1500));
        setWifiNetworks([
          { ssid: "AirwavesNet", signal: -35, security: "WPA2", frequency: "2.4 GHz", connected: false },
          { ssid: "HomeWiFi-5G", signal: -52, security: "WPA2", frequency: "5 GHz", connected: false },
          { ssid: "Neighbor_Guest", signal: -68, security: "WPA2", frequency: "2.4 GHz", connected: false },
        ]);
      }
    } catch {
      // Offline or no WiFi
    } finally {
      setScanning(false);
    }
  };

  const connectWifi = async () => {
    if (!selectedSsid) return;
    setLoading(true);
    try {
      if (apiAvailable) {
        await wifiApi.connect(selectedSsid, wifiPassword || undefined);
        await new Promise(r => setTimeout(r, 5000));
        const status = await wifiApi.getStatus();
        setNetworkConnected(status.connected);
      } else {
        // Demo mode: simulate connection
        await new Promise(r => setTimeout(r, 2000));
        setNetworkConnected(true);
      }
    } catch {
      // Connection failed
    } finally {
      setLoading(false);
    }
  };

  const detectHardware = async () => {
    setDetectingHardware(true);
    try {
      if (apiAvailable) {
        const devices = await hardwareApi.listSdr();
        setSdrDevices(devices);
      } else {
        // Demo mode: simulated SDR devices
        await new Promise(r => setTimeout(r, 2000));
        setSdrDevices([
          { id: "0bda:2838-00000101", name: "RTL-SDR Blog V4", device_type: "rtl_sdr", vendor_id: 0x0bda, product_id: 0x2838, serial: "00000101", status: "available", assigned_to: null },
          { id: "1d50:60a1-AIRSPY", name: "Airspy Mini", device_type: "airspy", vendor_id: 0x1d50, product_id: 0x60a1, serial: "AIRSPY-MINI", status: "available", assigned_to: null },
        ]);
      }
    } catch {
      // No devices
    } finally {
      setDetectingHardware(false);
    }
  };

  /** Save the setup answers and mark setup as done. */
  const saveSetup = async () => {
    try {
      const config = await configApi.get();
      const updated: AirwavesConfig = {
        ...config,
        device: {
          ...config.device,
          name: stationName || config.device.hostname,
        },
        station: {
          // Keep what Settings added (location sharing).
          ...config.station,
          latitude: parseFloat(latitude) || 0,
          longitude: parseFloat(longitude) || 0,
          altitude_m: config.station?.altitude_m ?? 0,
          operator: operator,
          ...(latitude && longitude ? locationMeta : {}),
        },
        preferences: {
          ...(config.preferences ?? {}),
          setup_completed: true,
        },
      };
      await configApi.update(updated);
    } catch {
      // Best effort
    }
  };

  /** `next`: the page to open once setup is saved (guided radio setup). */
  const finishSetup = async (next?: string) => {
    if (!apiAvailable) {
      if (demoModeEnabled) onComplete();
      return;
    }
    setLoading(true);
    setProfileError(null);
    // Save the profiling choice first, on or off: if that fails, setup is
    // not marked done, so a reload brings the wizard back. Sending "off" too
    // confirms it on the device, in case an earlier enable got through.
    if (profilingSupported) {
      try {
        await profilingApi.update(
          shareProfiles ? { enabled: true, interval_hours: profileInterval } : { enabled: false },
        );
      } catch (err) {
        if (!isNotFound(err)) {
          setLoading(false);
          setProfileError(err instanceof Error ? err.message : String(err));
          return;
        }
        // This device's manager has no profiling yet: nothing to save.
        profilingMissing();
      }
    }
    setProfileError(null);
    await saveSetup();
    setLoading(false);
    if (next) window.history.replaceState(null, "", next);
    onComplete();
  };

  const finishWithoutProfiling = async () => {
    setLoading(true);
    // The enable call may have reached the device even though its answer
    // was lost, so make sure profiling is off before finishing.
    try {
      await profilingApi.update({ enabled: false });
    } catch (err) {
      if (isNotFound(err)) {
        profilingMissing();
        setProfileError(null);
        await saveSetup();
        setLoading(false);
        onComplete();
        return;
      }
      setLoading(false);
      setProfileError(
        `Could not confirm profiling is off: ${err instanceof Error ? err.message : String(err)}`,
      );
      return;
    }
    setShareProfiles(false);
    await saveSetup();
    setLoading(false);
    onComplete();
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-lg space-y-6">
        {/* Progress */}
        <div className="space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Step {stepIndex + 1} of {steps.length}</span>
            <span className="text-muted-foreground">{steps[stepIndex].title}</span>
          </div>
          <Progress value={progress} className="h-1.5" />
          <div className="flex justify-between">
            {steps.map((s, i) => (
              <div key={s.id} className={cn(
                "w-8 h-8 rounded-full flex items-center justify-center text-xs transition-all",
                i < stepIndex ? "bg-primary text-primary-foreground" :
                i === stepIndex ? "bg-primary/20 text-primary border-2 border-primary" :
                "bg-muted text-muted-foreground"
              )}>
                {i < stepIndex ? <Check className="w-4 h-4" /> : <s.icon className="w-4 h-4" />}
              </div>
            ))}
          </div>
        </div>

        {/* Step Content */}
        <Card className="border-border/50 bg-card/80 backdrop-blur">
          {stepId === "welcome" && (
            <>
              <CardHeader className="text-center pb-2">
                <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
                  <Radio className="w-8 h-8 text-primary" />
                </div>
                <CardTitle className="text-2xl">Welcome to Airwaves OS</CardTitle>
                <CardDescription className="text-base">
                  Let's get your radio station set up. This will only take a few minutes.
                </CardDescription>
              </CardHeader>
              <CardContent className="text-center space-y-4 pt-4">
                <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                  <div className={cn("w-2 h-2 rounded-full", apiAvailable ? "bg-emerald-500" : "bg-amber-500")} />
                  {apiAvailable
                    ? "System manager connected"
                    : demoModeEnabled
                      ? "Running in demo mode"
                      : "System manager disconnected"}
                </div>
                {apiAvailable && (
                  <p className="text-sm text-muted-foreground">
                    Replacing another Airwaves OS device?{" "}
                    <button
                      type="button"
                      className="text-primary hover:underline"
                      data-testid="wizard-restore"
                      onClick={() => {
                        // The backup brings its own settings; Settings can show
                        // the wizard again if the restore is not finished.
                        onComplete();
                        window.location.assign("/backups");
                      }}
                    >
                      Restore a backup instead
                    </button>
                  </p>
                )}
              </CardContent>
            </>
          )}

          {stepId === "network" && (
            <>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Wifi className="w-5 h-5 text-primary" /> Network setup</CardTitle>
                <CardDescription>Connect to your local network. Skip if already connected via Ethernet.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {networkConnected ? (
                  <div className="flex items-center gap-3 p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-lg">
                    <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                    <div>
                      <div className="font-medium text-sm">Connected</div>
                      <div className="text-xs text-muted-foreground">Network is ready</div>
                    </div>
                  </div>
                ) : (
                  <>
                    <Button variant="outline" className="w-full" onClick={scanWifi} disabled={scanning}>
                      {scanning ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Signal className="w-4 h-4 mr-2" />}
                      Scan for WiFi Networks
                    </Button>

                    {wifiNetworks.length > 0 && (
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {wifiNetworks.map(net => (
                          <div
                            key={net.ssid}
                            className={cn(
                              "flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-colors",
                              selectedSsid === net.ssid ? "border-primary bg-primary/5" : "border-border/50 hover:bg-muted/50"
                            )}
                            onClick={() => setSelectedSsid(net.ssid)}
                          >
                            <div className="flex items-center gap-2">
                              <Signal className="w-4 h-4 text-muted-foreground" />
                              <span className="text-sm font-medium">{net.ssid}</span>
                              <Badge variant="secondary" className="text-[10px]">{net.security}</Badge>
                            </div>
                            <span className="text-xs text-muted-foreground">{net.signal} dBm</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {selectedSsid && (
                      <div className="space-y-3">
                        <div className="space-y-1">
                          <Label>Password for {selectedSsid}</Label>
                          <Input
                            type="password"
                            placeholder="WiFi password"
                            value={wifiPassword}
                            onChange={e => setWifiPassword(e.target.value)}
                          />
                        </div>
                        <Button className="w-full" onClick={connectWifi} disabled={loading}>
                          {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Wifi className="w-4 h-4 mr-2" />}
                          Connect
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </>
          )}

          {stepId === "hardware" && (
            <>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Usb className="w-5 h-5 text-primary" /> Hardware detection</CardTitle>
                <CardDescription>Detecting connected SDR devices.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Button variant="outline" className="w-full" onClick={detectHardware} disabled={detectingHardware}>
                  {detectingHardware ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Radio className="w-4 h-4 mr-2" />}
                  Detect SDR Devices
                </Button>

                {sdrDevices.length > 0 ? (
                  <div className="space-y-2">
                    {sdrDevices.map(dev => (
                      <div key={dev.id} className="flex items-center gap-3 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-lg">
                        <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                        <div>
                          <div className="font-medium text-sm">{dev.name}</div>
                          <div className="text-xs text-muted-foreground font-mono">
                            {dev.device_type} {dev.serial && `• ${dev.serial}`}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : !detectingHardware ? (
                  <div className="text-center py-4 text-sm text-muted-foreground">
                    <Usb className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    No SDR devices detected yet. Plug in a USB SDR and click detect.
                  </div>
                ) : null}
              </CardContent>
            </>
          )}

          {stepId === "station" && (
            <>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><MapPin className="w-5 h-5 text-primary" /> Station identity</CardTitle>
                <CardDescription>Your location helps aggregators map received signals.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1">
                  <Label>Station name</Label>
                  <Input
                    placeholder="My Radio Station"
                    value={stationName}
                    onChange={e => setStationName(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>Latitude</Label>
                    <Input
                      placeholder="37.7749"
                      inputMode="decimal"
                      value={latitude}
                      onChange={e => { setLatitude(e.target.value); setLocationMeta({ source: "manual", accuracy_m: null }); }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Longitude</Label>
                    <Input
                      placeholder="-122.4194"
                      inputMode="decimal"
                      value={longitude}
                      onChange={e => { setLongitude(e.target.value); setLocationMeta({ source: "manual", accuracy_m: null }); }}
                    />
                  </div>
                </div>

                <StationLocationPicker
                  latitude={latitude}
                  longitude={longitude}
                  onChange={(lat, lng, meta) => { setLatitude(lat); setLongitude(lng); setLocationMeta(meta); }}
                  detectFromInternet={apiAvailable ? locationApi.detect : undefined}
                />
                <p className="text-xs text-muted-foreground">
                  You can change the location, and how much of it other networks see, later in Settings.
                </p>

                <div className="space-y-1">
                  <Label>Operator / Callsign <span className="text-muted-foreground">(optional)</span></Label>
                  <Input
                    placeholder="KE7ABC"
                    value={operator}
                    onChange={e => setOperator(e.target.value)}
                  />
                </div>
              </CardContent>
            </>
          )}

          {stepId === "profiling" && (
            <>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Gauge className="w-5 h-5 text-primary" /> Help recommend hardware</CardTitle>
                <CardDescription>
                  Optional. Share anonymous load reports so the community can learn which boards handle which radios and decoders. No account needed.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <ProfilingExplainer compact />
                <div className="flex items-center justify-between gap-4 rounded-lg border border-border/50 p-3">
                  <div className="space-y-0.5">
                    <Label htmlFor="wizard-profiling">Share hardware profiles</Label>
                    <p className="text-xs text-muted-foreground">Off unless you turn it on. Stop at any time.</p>
                  </div>
                  <Switch
                    id="wizard-profiling"
                    data-testid="wizard-profiling"
                    checked={shareProfiles}
                    onCheckedChange={setShareProfiles}
                  />
                </div>
                {shareProfiles && (
                  <div className="flex items-center justify-between gap-4">
                    <Label htmlFor="wizard-profiling-interval">How often to report</Label>
                    <Select value={String(profileInterval)} onValueChange={(v) => setProfileInterval(Number(v))}>
                      <SelectTrigger id="wizard-profiling-interval" className="w-44">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PROFILING_INTERVALS.map((i) => (
                          <SelectItem key={i.hours} value={String(i.hours)}>{i.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  See the full list and an example report, or change your mind later, under Settings, Privacy.
                </p>
              </CardContent>
            </>
          )}

          {stepId === "complete" && (
            <>
              <CardHeader className="text-center pb-2">
                <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 flex items-center justify-center mx-auto mb-4">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500" />
                </div>
                <CardTitle className="text-2xl">You're All Set!</CardTitle>
                <CardDescription className="text-base">
                  Your Airwaves OS station is configured and ready.
                  {sdrDevices.length > 0 && ` ${sdrDevices.length} SDR device${sdrDevices.length > 1 ? 's' : ''} detected.`}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                <div className="space-y-2 text-sm">
                  {stationName && (
                    <div className="flex justify-between p-2 bg-muted/50 rounded">
                      <span className="text-muted-foreground">Station</span>
                      <span className="font-medium">{stationName}</span>
                    </div>
                  )}
                  {latitude && longitude && (
                    <div className="flex justify-between p-2 bg-muted/50 rounded">
                      <span className="text-muted-foreground">Location</span>
                      <span className="font-mono text-xs">{latitude}, {longitude}</span>
                    </div>
                  )}
                  <div className="flex justify-between p-2 bg-muted/50 rounded">
                    <span className="text-muted-foreground">SDR Devices</span>
                    <span className="font-medium">{sdrDevices.length} detected</span>
                  </div>
                  {profilingSupported && (
                    <div className="flex justify-between p-2 bg-muted/50 rounded">
                      <span className="text-muted-foreground">Hardware profiling</span>
                      <span className="font-medium">
                        {shareProfiles ? `On, ${profilingIntervalLabel(profileInterval).toLowerCase()}` : "Off"}
                      </span>
                    </div>
                  )}
                </div>
                {profileError && (
                  <div className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm space-y-2" data-testid="profiling-setup-error">
                    <p>
                      The hardware profiling choice could not be confirmed on the device: {profileError}. It may or may not have been applied, so check it under Hardware profiling after setup. The rest of setup has not been saved yet.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => finishSetup()} disabled={loading}>Try again</Button>
                      <Button size="sm" variant="ghost" onClick={finishWithoutProfiling} disabled={loading}>
                        Continue without profiling
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </>
          )}
        </Card>

        {/* Navigation */}
        <div className="flex justify-between">
          <Button
            variant="ghost"
            onClick={() => setStep(stepIndex - 1)}
            disabled={stepIndex === 0 || loading}
          >
            <ChevronLeft className="w-4 h-4 mr-1" /> Back
          </Button>

          {stepIndex < steps.length - 1 ? (
            <Button onClick={() => {
              setStep(stepIndex + 1);
              // Trigger auto-detection on hardware step
              if (steps[stepIndex + 1].id === "hardware") detectHardware();
            }}>
              {stepIndex === 0 ? "Get Started" : "Next"} <ChevronRight className="w-4 h-4 ml-1" />
            </Button>
          ) : (
            <div className="flex flex-wrap justify-end gap-2">
              {sdrDevices.length > 0 && apiAvailable && (
                <Button variant="outline" onClick={() => finishSetup("/setup")} disabled={loading}>
                  <Wand2 className="w-4 h-4 mr-2" /> Set up my radios
                </Button>
              )}
              <Button onClick={() => finishSetup()} disabled={loading}>
                {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                Open Dashboard <ArrowRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
