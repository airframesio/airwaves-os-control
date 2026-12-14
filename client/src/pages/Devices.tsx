import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import {
  AlertCircle,
  Link2,
  Grid2X2,
  Hash,
  List,
  Loader2,
  Radio,
  RefreshCw,
  Settings2,
  Usb,
} from "lucide-react";
import { StatTile } from "@/components/PageHeader";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApiStatus } from "@/hooks/useApiStatus";
import { useRunSignalCheck, useSdrDevices, useSdrSettings, useSignalChecks, useXngRadios } from "@/hooks/useAirwavesApi";
import SdrplayLicenseCard from "@/components/radios/SdrplayLicenseCard";
import { SignalCheckControl } from "@/components/radios/SignalCheck";
import { demoModeEnabled } from "@/lib/demoMode";
import { mockDevices } from "@/lib/mockData";
import type { SdrDevice } from "@/lib/api";
import { cn } from "@/lib/utils";
import SerialWizard from "@/components/radios/SerialWizard";
import ModelPicker from "@/components/radios/ModelPicker";
import type { SerialRadio } from "@/components/radios/serialModel";
import { radioOrder, sharedSerials } from "@/lib/radioOrder";

type DeviceRow = {
  id: string;
  name: string;
  type: string;
  serial: string;
  physicalSerial: string;
  status: string;
  assignedApp?: string;
  vendorProduct?: string;
  usbPort?: string;
  /** Raw device type (`rtl_sdr`, ...). */
  deviceType?: string;
  vendorId?: number;
  productId?: number;
  model?: string;
  isDemo?: boolean;
};

function titleCaseDeviceType(value: string): string {
  return value
    .replace(/_/g, "-")
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("-");
}

function mapLiveDevice(device: SdrDevice): DeviceRow {
  return {
    id: device.id,
    name: device.configured_name ?? device.name,
    type: titleCaseDeviceType(device.device_type),
    serial: device.configured_serial ?? device.serial ?? "N/A",
    physicalSerial: device.serial ?? "N/A",
    status: device.status,
    assignedApp: device.assigned_to ?? undefined,
    vendorProduct: `${device.vendor_id.toString(16).padStart(4, "0")}:${device.product_id
      .toString(16)
      .padStart(4, "0")}`,
    usbPort: device.usb_port ?? undefined,
    deviceType: device.device_type,
    vendorId: device.vendor_id,
    productId: device.product_id,
    model: device.model ?? undefined,
  };
}

function mapDemoDevice(device: (typeof mockDevices)[number]): DeviceRow {
  return {
    id: device.id,
    name: device.name,
    type: device.type,
    serial: device.serial,
    physicalSerial: device.serial,
    status: device.status,
    assignedApp: device.assignedApp,
    isDemo: true,
  };
}

function statusClasses(status: string): string {
  switch (status) {
    case "available":
    case "active":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-600";
    case "assigned":
      return "border-blue-500/30 bg-blue-500/10 text-blue-600";
    case "ambiguous":
      return "border-amber-500/30 bg-amber-500/10 text-amber-600";
    case "conflict":
    case "error":
      return "border-destructive/30 bg-destructive/10 text-destructive";
    default:
      return "border-muted bg-muted/50 text-muted-foreground";
  }
}

function railClass(status: string): string {
  switch (status) {
    case "available":
    case "active":
      return "bg-emerald-500";
    case "assigned":
      return "bg-blue-500";
    case "ambiguous":
      return "bg-amber-500";
    case "conflict":
    case "error":
      return "bg-destructive";
    default:
      return "bg-muted";
  }
}

function formatStatus(status: string): string {
  return status.replace(/_/g, " ");
}

export default function Devices() {
  const [, setLocation] = useLocation();
  const apiAvailable = useApiStatus();
  const [view, setView] = useState<"cards" | "list">("cards");
  const {
    data: liveDevices,
    isLoading: devicesLoading,
    isFetching: devicesFetching,
    refetch: refetchDevices,
  } = useSdrDevices();

  const devices = useMemo<DeviceRow[]>(() => {
    if (liveDevices?.length) return liveDevices.map(mapLiveDevice);
    if (demoModeEnabled) return mockDevices.map(mapDemoDevice);
    return [];
  }, [liveDevices]);

  const [serialsOpen, setSerialsOpen] = useState(false);
  // What xng runs on each radio, to suggest serials by function.
  const { data: xngRadios } = useXngRadios(apiAvailable);
  const { data: signalChecks } = useSignalChecks(apiAvailable);
  const runSignalCheck = useRunSignalCheck();
  const hasSdrplay = (liveDevices ?? []).some((d) => d.device_type === "sdr_play");
  const { data: sdrSettings } = useSdrSettings(apiAvailable && hasSdrplay);
  const sdrplayLicense = sdrSettings?.sdrplay_license;
  const checking = runSignalCheck.isPending ? runSignalCheck.variables : null;
  const xngModes = useMemo(
    () => Object.fromEntries((xngRadios?.radios ?? []).map((r) => [r.id, r.current?.mode ?? r.suggested_mode])),
    [xngRadios],
  );
  const serialRadios = useMemo<SerialRadio[]>(
    () =>
      (liveDevices ?? []).map((d) => ({
        id: d.id,
        name: d.configured_name ?? d.name,
        device_type: d.device_type,
        serial: d.serial,
        usb_port: d.usb_port,
      })),
    [liveDevices],
  );
  const rtlRadios = serialRadios.filter((r) => r.device_type === "rtl_sdr");
  const shared = sharedSerials(rtlRadios);
  const sharing = rtlRadios.filter((r) => shared.has((r.serial ?? "").toLowerCase()));
  const sortedBy = radioOrder(serialRadios);

  const assignedCount = devices.filter((device) => !!device.assignedApp).length;
  const conflictCount = devices.filter((device) =>
    ["ambiguous", "conflict"].includes(device.status),
  ).length;

  const configureDevice = (device: DeviceRow) => {
    if (device.isDemo) return;
    setLocation(`/devices/${encodeURIComponent(device.id)}/config`);
  };

  const emptyTitle = apiAvailable ? "No SDR devices detected" : "Manager connection unavailable";
  const emptyDescription = apiAvailable
    ? "Plug in a supported SDR and scan again."
    : "The UI is keeping real data only. It will repopulate when the manager reconnects.";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">Radios</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">The SDRs plugged into this device, what you have named them, and which app uses each one.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-lg border bg-card p-1">
            <Button
              variant={view === "cards" ? "secondary" : "ghost"}
              size="sm"
              className="gap-2"
              onClick={() => setView("cards")}
            >
              <Grid2X2 className="h-4 w-4" />
              Cards
            </Button>
            <Button
              variant={view === "list" ? "secondary" : "ghost"}
              size="sm"
              className="gap-2"
              onClick={() => setView("list")}
            >
              <List className="h-4 w-4" />
              List
            </Button>
          </div>
          {rtlRadios.length > 0 && (
            <Button variant="outline" className="gap-2" onClick={() => setSerialsOpen(true)}>
              <Hash className="h-4 w-4" />
              Set serials
            </Button>
          )}
          <Button variant="outline" className="gap-2" onClick={() => refetchDevices()}>
            {devicesFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Scan for radios
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatTile label="Detected" icon={Radio} value={devices.length} hint={devices.length === 1 ? "SDR plugged in" : "SDRs plugged in"} />
        <StatTile label="In use" icon={Link2} value={assignedCount} hint="Assigned to an app" />
        <StatTile
          label="Needs attention"
          icon={AlertCircle}
          value={conflictCount}
          tone={conflictCount ? "warn" : "default"}
          hint={conflictCount ? "Claimed by more than one app" : "No conflicts"}
        />
      </div>

      {!apiAvailable && !demoModeEnabled && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="flex items-start gap-3 p-4 text-sm text-amber-700 dark:text-amber-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <div className="font-medium">Manager is currently unreachable.</div>
              <div className="text-muted-foreground">
                Demo fixtures are disabled for this install, so this page will only show real device data.
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {hasSdrplay && sdrplayLicense && !sdrplayLicense.accepted && <SdrplayLicenseCard license={sdrplayLicense} />}

      {sharing.length > 1 && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <div className="font-medium">
                  {sharing.length} radios share serial {sharing[0].serial || "none"}
                </div>
                <div className="text-muted-foreground">
                  Apps can't tell them apart, so a reboot or replug can swap them. Give each its own serial.
                </div>
              </div>
            </div>
            <Button size="sm" onClick={() => setSerialsOpen(true)}>
              Set serials
            </Button>
          </CardContent>
        </Card>
      )}

      {devices.length > 1 && !devices[0].isDemo && (
        <p className="text-xs text-muted-foreground">
          {sortedBy === "serial" ? "Sorted by serial." : "Sorted by USB port. Once every radio has a serial of its own, they're sorted by serial."}
        </p>
      )}

      {devicesLoading && devices.length === 0 ? (
        <Card>
          <CardContent className="flex min-h-[220px] items-center justify-center gap-3 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            Scanning for radios…
          </CardContent>
        </Card>
      ) : devices.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex min-h-[260px] flex-col items-center justify-center gap-3 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
              <Radio className="h-6 w-6 text-muted-foreground" />
            </div>
            <div>
              <h3 className="font-medium">{emptyTitle}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{emptyDescription}</p>
            </div>
          </CardContent>
        </Card>
      ) : view === "cards" ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {devices.map((device) => (
            <Card key={device.id} className="relative overflow-hidden border-border/70 bg-card">
              <div className={cn("absolute left-0 top-0 h-full w-1", railClass(device.status))} />
              <CardHeader className="pb-3 pl-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <Usb className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{device.name}</span>
                    </CardTitle>
                    <CardDescription className="font-mono text-xs">
                      Serial: {device.serial}
                    </CardDescription>
                  </div>
                  <Badge variant="outline" className={cn("capitalize", statusClasses(device.status))}>
                    {formatStatus(device.status)}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4 pl-6">
                <div className="grid gap-3 text-sm">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-muted-foreground">Type</span>
                    <span className="font-medium">{device.type}</span>
                  </div>
                  {device.vendorId !== undefined && device.productId !== undefined && device.model && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-muted-foreground">Model</span>
                      <ModelPicker
                        radioId={device.id}
                        vendorId={device.vendorId}
                        productId={device.productId}
                        model={device.model}
                      />
                    </div>
                  )}
                  {device.usbPort && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-muted-foreground">USB port</span>
                      <span className="font-mono text-xs">{device.usbPort}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-muted-foreground">USB ID</span>
                    <span className="font-mono text-xs">{device.vendorProduct ?? "demo"}</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-muted-foreground">Assigned app</span>
                    {device.assignedApp ? (
                      <Badge variant="outline" className="max-w-[180px] truncate bg-primary/5 text-primary">
                        {device.assignedApp}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground italic">Unassigned</span>
                    )}
                  </div>
                  {!device.isDemo && (device.deviceType === "rtl_sdr" || !!signalChecks?.[device.id]) && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-muted-foreground">Antenna</span>
                      <SignalCheckControl
                        check={signalChecks?.[device.id]}
                        running={checking === device.id}
                        disabled={!!checking}
                        onCheck={() => runSignalCheck.mutate(device.id)}
                      />
                    </div>
                  )}
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  className="w-full gap-2"
                  onClick={() => configureDevice(device)}
                  disabled={device.isDemo}
                >
                  <Settings2 className="h-4 w-4" />
                  Configure and radio settings
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Device</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Serial</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Assigned app</TableHead>
                <TableHead className="w-[130px] text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {devices.map((device) => (
                <TableRow key={device.id}>
                  <TableCell>
                    <div className="font-medium">{device.name}</div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {device.usbPort ? `USB port ${device.usbPort}` : device.id}
                    </div>
                  </TableCell>
                  <TableCell>
                    {device.vendorId !== undefined && device.productId !== undefined && device.model ? (
                      <div className="space-y-1">
                        <ModelPicker
                          radioId={device.id}
                          vendorId={device.vendorId}
                          productId={device.productId}
                          model={device.model}
                        />
                        <div className="text-xs text-muted-foreground">{device.type}</div>
                      </div>
                    ) : (
                      device.type
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="font-mono text-xs">{device.serial}</div>
                    {device.serial !== device.physicalSerial && (
                      <div className="text-xs text-muted-foreground">Physical: {device.physicalSerial}</div>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={cn("capitalize", statusClasses(device.status))}>
                      {formatStatus(device.status)}
                    </Badge>
                  </TableCell>
                  <TableCell>{device.assignedApp ?? <span className="text-muted-foreground">Unassigned</span>}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={() => configureDevice(device)}
                      disabled={device.isDemo}
                    >
                      <Settings2 className="h-4 w-4" />
                      Configure
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <SerialWizard open={serialsOpen} onOpenChange={setSerialsOpen} radios={serialRadios} modes={xngModes} />
    </div>
  );
}

