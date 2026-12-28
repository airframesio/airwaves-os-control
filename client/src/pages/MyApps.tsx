import { savedEndpoint } from "@/lib/feedEvidence";
import { privateRelayField } from "@/lib/adsbNetworks";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Activity,
  Cpu,
  Database,
  HardDrive,
  Play,
  Square,
  Terminal,
  Search,
  Settings,
  Trash2,
  MoreVertical,
  Radio,
  Clock,
  AlertCircle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Power,
  ArrowLeft,
  Menu,
  Plus,
  Save,
  Boxes,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { mockApps } from "@/lib/mockData";
import { demoModeEnabled, demoOnly } from "@/lib/demoMode";
import { useState, useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { messageTypeLabel } from "@/lib/formatters";
import { filterXngLog, xngLogSessions } from "@/lib/xngLogSessions";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";
import AppMetrics from "@/components/AppMetrics";
import { motion, useSpring, useTransform } from "framer-motion";
import {
  useAppCatalog,
  useConfig,
  useContainers,
  useContainerStats,
  useContainerStart,
  useContainerStop,
  useUpdateAppConfig,
  useUninstallApp,
  useContainerLogs,
  useFeeds,
  useSdrDevices,
  useMessageStats,
} from "@/hooks/useAirwavesApi";
import { useApiStatus } from "@/hooks/useApiStatus";
import DemoBadge from "@/components/DemoBadge";
import { LiveDataErrorNotice, EmptyState } from "@/components/DataStates";
import { PageHeader } from "@/components/PageHeader";
import { Link, useLocation, useSearch } from "wouter";
import { ListItemSkeleton } from "@/components/LoadingSkeleton";
import { AppCatalogIcon } from "@/components/AppCatalogIcon";
import type { ConfigField, ContainerStats, SdrDevice } from "@/lib/api";
import {
  isFeedUrl,
  loadSavedFeeds,
  saveExternalFeeds,
  MIN_FEED_INTERVAL_S,
  MAX_FEED_INTERVAL_S,
  type ExternalFeed,
} from "@/lib/externalFeeds";

/** The version an image runs, from its tag ("ghcr.io/airframesio/xng:0.41.0"
 *  -> "0.41.0"); undefined for "latest", digests and tags that are not versions. */
function imageVersion(image: string | undefined): string | undefined {
  if (!image || image.includes("@")) return undefined;
  const slash = image.lastIndexOf("/");
  const colon = image.lastIndexOf(":");
  if (colon <= slash) return undefined;
  const tag = image.slice(colon + 1).replace(/^v/, "");
  return /^\d+\.\d+/.test(tag) ? tag : undefined;
}

const fmtUptime = (createdSec: number): string => {
  if (!createdSec) return "-";
  const s = Math.max(0, Math.floor(Date.now() / 1000) - createdSec);
  const d = Math.floor(s / 86400),
    h = Math.floor((s % 86400) / 3600),
    m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
};

const AnimatedNumber = ({
  value,
  format = (v: number) => v.toFixed(0),
}: {
  value: number;
  format?: (v: number) => string;
}) => {
  const spring = useSpring(value, { mass: 0.8, stiffness: 75, damping: 15 });
  const display = useTransform(spring, (current) => format(current));

  useEffect(() => {
    spring.set(value);
  }, [value, spring]);

  return <motion.span>{display}</motion.span>;
};

const catalogIdFor = (id: string) =>
  id === "rtl_airband" ? "rtl-airband" : id === "rtl_433" ? "rtl-433" : id;

const installedRecordsById = (config: any): Map<string, any> => {
  const raw = config?.apps;
  if (Array.isArray(raw)) return new Map(raw.map((app) => [app.id, app]));
  if (raw && typeof raw === "object") return new Map(Object.entries(raw));
  return new Map();
};

const SDR_ID_ENV_PREFIX = "AIRWAVES_SDR_ID__";
const sdrIdEnvKey = (fieldKey: string) => `${SDR_ID_ENV_PREFIX}${fieldKey}`;
const isSdrIdEnvKey = (key: string) => key.startsWith(SDR_ID_ENV_PREFIX);

const serialFromSdrValue = (value: string): string => {
  const serialPart = value
    .split(",")
    .map((part) => part.trim())
    .find((part) => part.toLowerCase().startsWith("serial="));
  return serialPart?.split("=").slice(1).join("=").trim() ?? "";
};

const serialCountsFor = (devices: SdrDevice[]) =>
  devices.reduce<Record<string, number>>((counts, device) => {
    const serial = device.serial?.toLowerCase();
    if (serial) counts[serial] = (counts[serial] ?? 0) + 1;
    return counts;
  }, {});

const assignedAppsFor = (device: SdrDevice) =>
  (device.assigned_to ?? "")
    .split(",")
    .map((app) => app.trim())
    .filter(Boolean);

const usbPathLabel = (deviceId: string) => {
  const match = deviceId.match(/-bus(\d+)-dev(\d+)$/);
  return match ? `USB ${match[1]}/${match[2]}` : "";
};

const assignedDeviceFromEnv = (
  env: Record<string, string> | undefined,
): string => {
  if (!env) return "";
  const key = Object.keys(env).find(
    (k) => !isSdrIdEnvKey(k) && /sdr|device|serial/i.test(k) && env[k],
  );
  return key ? env[key] : "";
};

function ExternalFeedConfig() {
  const [feeds, setFeeds] = useState<ExternalFeed[]>(() => {
    return (
      loadSavedFeeds() ??
      (demoModeEnabled
        ? [
            {
              id: "1",
              url: "http://adsbexchange.local/tar1090/data/aircraft.json",
              interval: 5,
              enabled: true,
            },
          ]
        : [])
    );
  });
  const { toast } = useToast();

  const handleSave = () => {
    const invalid = feeds.find((f) => f.url && !isFeedUrl(f.url.trim()));
    if (invalid) {
      toast({
        title: "Invalid feed URL",
        description: `"${invalid.url}" is not an http:// or https:// URL.`,
        variant: "destructive",
      });
      return;
    }
    saveExternalFeeds(feeds);
    toast({
      title: "Configuration saved",
      description: "External feed settings have been updated.",
    });
  };

  const addFeed = () => {
    setFeeds([
      ...feeds,
      {
        id: Math.random().toString(36).substr(2, 9),
        url: "",
        interval: 5,
        enabled: true,
      },
    ]);
  };

  const removeFeed = (id: string) => {
    setFeeds(feeds.filter((f) => f.id !== id));
  };

  const updateFeed = (id: string, field: keyof ExternalFeed, value: any) => {
    setFeeds(feeds.map((f) => (f.id === id ? { ...f, [field]: value } : f)));
  };

  return (
    <div className="bg-card border border-border/50 rounded-xl p-6 space-y-6">
      <div>
        <h3 className="text-lg font-medium mb-1">External data sources</h3>
        <p className="text-sm text-muted-foreground mb-4">
          Configure external aircraft.json feeds to visualize on the map.
          <br />
          <span className="text-amber-500 font-medium text-xs">
            Note: These sources are strictly for visualization and are never
            forwarded to aggregators.
          </span>
        </p>

        <div className="space-y-4">
          {feeds.map((feed) => (
            <div
              key={feed.id}
              className="flex flex-col gap-3 p-4 border border-border/50 rounded-lg bg-muted/20"
            >
              <div className="flex items-start gap-3">
                <div className="flex-1 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div className="md:col-span-3 space-y-1">
                      <label className="text-xs font-medium text-muted-foreground">
                        Source URL (aircraft.json)
                      </label>
                      <Input
                        value={feed.url}
                        onChange={(e) =>
                          updateFeed(feed.id, "url", e.target.value)
                        }
                        placeholder="http://192.168.1.x/tar1090/data/aircraft.json"
                        className="h-9"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-muted-foreground">
                        Interval (sec)
                      </label>
                      <Input
                        type="number"
                        min={MIN_FEED_INTERVAL_S}
                        max={MAX_FEED_INTERVAL_S}
                        value={feed.interval}
                        onChange={(e) =>
                          updateFeed(
                            feed.id,
                            "interval",
                            parseInt(e.target.value) || 5,
                          )
                        }
                        className="h-9"
                      />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    Your browser fetches this URL directly, so the source must
                    allow cross-origin requests (CORS).
                  </p>
                </div>
                <div className="flex flex-col gap-2 pt-6">
                  <Button
                    variant={feed.enabled ? "default" : "secondary"}
                    size="sm"
                    className={cn(
                      "h-9 w-24",
                      feed.enabled ? "bg-emerald-600 hover:bg-emerald-700" : "",
                    )}
                    onClick={() =>
                      updateFeed(feed.id, "enabled", !feed.enabled)
                    }
                  >
                    {feed.enabled ? "Enabled" : "Disabled"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-9 text-destructive hover:text-destructive hover:bg-destructive/10"
                    onClick={() => removeFeed(feed.id)}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </div>
          ))}

          <Button
            variant="outline"
            size="sm"
            onClick={addFeed}
            className="w-full border-dashed border-border/60 hover:border-primary/50 hover:bg-primary/5"
          >
            <Plus className="w-4 h-4 mr-2" /> Add new source
          </Button>
        </div>
      </div>

      <Separator />

      <div className="flex justify-end">
        <Button onClick={handleSave} className="gap-2">
          <Save className="w-4 h-4" /> Save configuration
        </Button>
      </div>
    </div>
  );
}

type EnvRow = {
  id: string;
  key: string;
  value: string;
};

const envRowId = () => Math.random().toString(36).slice(2, 10);

const rowsFromEnv = (
  env: Record<string, string> | undefined,
  fields: ConfigField[],
): EnvRow[] => {
  const merged: Record<string, string> = { ...(env ?? {}) };
  for (const field of fields) {
    if (!(field.key in merged)) merged[field.key] = field.default ?? "";
  }

  const fieldOrder = new Map(fields.map((field, index) => [field.key, index]));
  return Object.entries(merged)
    .sort(([a], [b]) => {
      const ai = fieldOrder.get(a);
      const bi = fieldOrder.get(b);
      if (ai !== undefined || bi !== undefined) {
        return (ai ?? 9999) - (bi ?? 9999);
      }
      return a.localeCompare(b);
    })
    .map(([key, value]) => ({
      id: envRowId(),
      key,
      value: String(value ?? ""),
    }));
};

const envFromRows = (rows: EnvRow[]): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (!key) continue;
    env[key] = row.value;
  }
  return env;
};

const envSignature = (rows: EnvRow[], imageTag: string) =>
  JSON.stringify({
    imageTag,
    env: Object.entries(envFromRows(rows)).sort(([a], [b]) =>
      a.localeCompare(b),
    ),
  });

function InstalledAppConfiguration({
  selectedApp,
  selectedAppFeeds,
  apiAvailable,
  onLocalUpdate,
}: {
  selectedApp: any;
  selectedAppFeeds: any[];
  apiAvailable: boolean;
  onLocalUpdate: (
    appId: string,
    env: Record<string, string>,
    version: string,
  ) => void;
}) {
  const { toast } = useToast();
  const updateConfigMutation = useUpdateAppConfig();
  const { data: sdrDevices } = useSdrDevices();
  const configFields = (((selectedApp as any).configFields ?? []) as ConfigField[])
    .filter((field) => !privateRelayField(selectedApp.id, field.key));
  const fieldKeys = new Set(configFields.map((field) => field.key));
  const [imageTag, setImageTag] = useState(selectedApp.version ?? "latest");
  const [rows, setRows] = useState<EnvRow[]>(() =>
    rowsFromEnv((selectedApp as any).env, configFields),
  );
  const [baseline, setBaseline] = useState(() =>
    envSignature(rowsFromEnv((selectedApp as any).env, configFields), imageTag),
  );

  useEffect(() => {
    const nextRows = rowsFromEnv((selectedApp as any).env, configFields);
    const nextImageTag = selectedApp.version ?? "latest";
    setRows(nextRows);
    setImageTag(nextImageTag);
    setBaseline(envSignature(nextRows, nextImageTag));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedApp.id]);

  const draftEnv = envFromRows(rows);
  // Rows added here stay editable whatever they are named; only saved private
  // relay settings are hidden.
  const [addedRows, setAddedRows] = useState<Set<string>>(() => new Set());
  const visibleRows = rows.filter(
    (row) => !isSdrIdEnvKey(row.key) && (addedRows.has(row.id) || !privateRelayField(selectedApp.id, row.key)),
  );
  const dirty = envSignature(rows, imageTag) !== baseline;
  const missingRequired = configFields.filter(
    (field) => field.required && !String(draftEnv[field.key] ?? "").trim(),
  );
  const duplicateKeys = rows
    .map((row) => row.key.trim())
    .filter(Boolean)
    .filter((key, index, all) => all.indexOf(key) !== index);

  const updateRow = (id: string, patch: Partial<EnvRow>) => {
    setRows((current) =>
      current.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  };

  const updateEnvValue = (key: string, value: string) => {
    setRows((current) => {
      const existing = current.find((row) => row.key === key);
      if (existing && isSdrIdEnvKey(key) && !value.trim()) {
        return current.filter((row) => row.id !== existing.id);
      }
      if (existing) {
        return current.map((row) =>
          row.id === existing.id ? { ...row, value } : row,
        );
      }
      if (isSdrIdEnvKey(key) && !value.trim()) return current;
      return [...current, { id: envRowId(), key, value }];
    });
  };

  const resetToInstalled = () => {
    const nextRows = rowsFromEnv((selectedApp as any).env, configFields);
    const nextImageTag = selectedApp.version ?? "latest";
    setRows(nextRows);
    setImageTag(nextImageTag);
  };

  const resetToCatalogDefaults = () => {
    const defaults = Object.fromEntries(
      configFields.map((field) => [field.key, field.default ?? ""]),
    ) as Record<string, string>;
    setRows(rowsFromEnv(defaults, configFields));
    setImageTag("latest");
  };

  const addEnvRow = () => {
    const id = envRowId();
    setAddedRows((current) => new Set(current).add(id));
    setRows((current) => [...current, { id, key: "", value: "" }]);
  };

  const removeEnvRow = (id: string) => {
    setRows((current) => current.filter((row) => row.id !== id));
  };

  const save = () => {
    if (missingRequired.length > 0 || duplicateKeys.length > 0) return;
    const env = envFromRows(rows);
    const version = imageTag.trim() || "latest";
    const appId = selectedApp.id;

    if (!apiAvailable && demoModeEnabled) {
      onLocalUpdate(appId, env, version);
      setBaseline(envSignature(rows, version));
      toast({
        title: "Configuration saved locally",
        description: "Demo data was updated for this app.",
      });
      return;
    }

    if (!apiAvailable) {
      toast({
        title: "Manager disconnected",
        description: "Reconnect to Airwaves OS before saving app configuration.",
        variant: "destructive",
      });
      return;
    }

    updateConfigMutation.mutate(
      {
        appId,
        env,
        imageTag: version,
      },
      {
        onSuccess: () => {
          setBaseline(envSignature(rows, version));
          toast({
            title: "Configuration saved",
            description: `${selectedApp.name} was recreated with the updated settings.`,
          });
        },
        onError: (err) => {
          toast({
            title: "Configuration save failed",
            description: String(err),
            variant: "destructive",
          });
        },
      },
    );
  };

  return (
    <div className="bg-card border border-border/50 rounded-xl p-6 space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h3 className="text-lg font-medium mb-1">Configuration</h3>
          <p className="text-sm text-muted-foreground">
            Edit installed settings and save to recreate the app container with
            the new environment.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={resetToInstalled}>
            Reset
          </Button>
          <Button
            size="sm"
            className="gap-2"
            onClick={save}
            disabled={
              updateConfigMutation.isPending ||
              !dirty ||
              missingRequired.length > 0 ||
              duplicateKeys.length > 0
            }
          >
            {updateConfigMutation.isPending ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            Save & restart
          </Button>
        </div>
      </div>

      <div className="rounded-md border border-amber-500/20 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
        Saving configuration recreates the container. The app may be briefly
        unavailable while Docker applies the updated settings.
      </div>

      <div>
        <h4 className="text-sm font-semibold mb-3">Container</h4>
        <dl className="grid gap-3 text-sm">
          <EditableSummaryRow
            label="Current image"
            value={selectedApp.image ?? "—"}
          />
          <EditableSummaryRow
            label="Container"
            value={`airwaves-${selectedApp.id}`}
          />
          <EditableSummaryRow label="State" value={selectedApp.status} />
          <EditableSummaryRow label="Restart policy" value="unless-stopped" />
          <EditableSummaryRow
            label="Published ports"
            value={
              ((selectedApp as any).ports ?? []).filter((p: any) => p.host_port)
                .length
                ? ((selectedApp as any).ports ?? [])
                    .filter((p: any) => p.host_port)
                    .map(
                      (p: any) =>
                        `${p.host_port}→${p.container_port}/${p.protocol}`,
                    )
                    .join(", ")
                : "none"
            }
          />
        </dl>
      </div>

      <Separator />

      <div className="space-y-2">
        <label htmlFor="app-image-tag" className="text-sm font-semibold">
          Image tag
        </label>
        <Input
          id="app-image-tag"
          value={imageTag}
          onChange={(event) => setImageTag(event.target.value)}
          placeholder="latest"
          className="max-w-sm"
        />
        <p className="text-xs text-muted-foreground">
          This retags the catalog image during reinstall. Use the current
          version or <code>latest</code> unless you need a pinned tag.
        </p>
      </div>

      {configFields.length > 0 && (
        <>
          <Separator />
          <div>
            <div className="mb-4">
              <h4 className="text-sm font-semibold">Key settings</h4>
              <p className="mt-1 text-xs text-muted-foreground">
                These fields come from catalog metadata and are applied as
                container environment values.
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {configFields.map((field) => (
                <ConfigFieldControl
                  key={field.key}
                  field={field}
                  value={draftEnv[field.key] ?? ""}
                  sdrDevices={sdrDevices}
                  currentAppId={selectedApp.id}
                  selectedSdrId={draftEnv[sdrIdEnvKey(field.key)] ?? ""}
                  onSdrDeviceChange={(deviceId) =>
                    updateEnvValue(sdrIdEnvKey(field.key), deviceId)
                  }
                  onChange={(value) => updateEnvValue(field.key, value)}
                />
              ))}
            </div>
          </div>
        </>
      )}

      <Separator />

      <div>
        <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h4 className="text-sm font-semibold">Environment variables</h4>
            <p className="mt-1 text-xs text-muted-foreground">
              Advanced values passed directly to the app container.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={addEnvRow}>
            <Plus className="w-4 h-4 mr-2" />
            Add variable
          </Button>
        </div>

        <div className="grid gap-3">
          {visibleRows.length === 0 && (
            <div className="rounded-md border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
              No environment variables are recorded for this app.
            </div>
          )}
          {visibleRows.map((row) => {
            const managed = fieldKeys.has(row.key);
            return (
              <div
                key={row.id}
                className="grid grid-cols-1 gap-2 rounded-md border border-border/60 bg-background/35 p-3 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_auto]"
              >
                <div className="space-y-1">
                  <label className="text-[11px] font-medium uppercase text-muted-foreground">
                    Key
                  </label>
                  <Input
                    value={row.key}
                    onChange={(event) =>
                      updateRow(row.id, { key: event.target.value })
                    }
                    disabled={managed}
                    placeholder="ENV_KEY"
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium uppercase text-muted-foreground">
                    Value
                  </label>
                  <Input
                    value={row.value}
                    onChange={(event) =>
                      updateRow(row.id, { value: event.target.value })
                    }
                    disabled={managed}
                    placeholder="value"
                    className="font-mono"
                  />
                  {managed && (
                    <p className="text-[11px] text-muted-foreground">
                      Edit this value in Key Settings above.
                    </p>
                  )}
                  {!managed && selectedApp.id === "xng" && /^XNG_SDR_\d+$/.test(row.key) && (
                    <p className="text-[11px] text-muted-foreground">
                      Airwaves OS writes this for each radio xng opens and rewrites it on every save.
                      Set a radio's bias tee, gains or frequency converter (offset=120M for a SpyVerter)
                      on its{" "}
                      <Link
                        href={
                          draftEnv[sdrIdEnvKey(row.key)]
                            ? `/devices/${encodeURIComponent(draftEnv[sdrIdEnvKey(row.key)])}/config`
                            : "/devices"
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="text-primary underline-offset-2 hover:underline"
                      >
                        Radio settings
                      </Link>
                      . An offset typed here is moved there when you save.
                    </p>
                  )}
                </div>
                <div className="flex items-end justify-end">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-destructive hover:text-destructive"
                    onClick={() => removeEnvRow(row.id)}
                    disabled={managed}
                    title={
                      managed
                        ? "Catalog fields cannot be removed"
                        : "Remove variable"
                    }
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        {(missingRequired.length > 0 || duplicateKeys.length > 0) && (
          <div className="mt-3 rounded-md border border-destructive/25 bg-destructive/10 p-3 text-sm text-destructive">
            {missingRequired.length > 0 && (
              <div className="flex gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                Required:{" "}
                {missingRequired.map((field) => field.label).join(", ")}
              </div>
            )}
            {duplicateKeys.length > 0 && (
              <div className="flex gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                Duplicate environment keys:{" "}
                {Array.from(new Set(duplicateKeys)).join(", ")}
              </div>
            )}
          </div>
        )}

        <div className="mt-3">
          <Button variant="ghost" size="sm" onClick={resetToCatalogDefaults}>
            Reset to Catalog Defaults
          </Button>
        </div>
      </div>

      <Separator />

      <div>
        <h4 className="text-sm font-semibold mb-1">Feeds</h4>
        <p className="text-sm text-muted-foreground mb-4">
          Feed records linked to this app.
        </p>
        {selectedAppFeeds.length > 0 ? (
          <div className="grid gap-2">
            {selectedAppFeeds.map((feed) => (
              <div
                key={feed.id}
                className="rounded-md border border-border/60 bg-background/35 p-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{feed.name}</span>
                  <Badge variant="secondary">
                    {feed.enabled ? "Saved only" : "Disabled"}
                  </Badge>
                </div>
                <div className="mt-1 font-mono text-xs text-muted-foreground">
                  {savedEndpoint(feed)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-md border border-dashed border-border/60 p-3 text-sm text-muted-foreground">
            No saved feed records. Check the app settings for active destinations.
          </p>
        )}
      </div>
    </div>
  );
}

function EditableSummaryRow({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="flex justify-between gap-4 py-2 border-b border-border/40">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-mono text-right break-all">{value}</dd>
    </div>
  );
}

function ConfigFieldControl({
  field,
  value,
  sdrDevices,
  currentAppId,
  selectedSdrId,
  onSdrDeviceChange,
  onChange,
}: {
  field: ConfigField;
  value: string;
  sdrDevices?: SdrDevice[];
  currentAppId?: string;
  selectedSdrId?: string;
  onSdrDeviceChange?: (deviceId: string) => void;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium flex items-center gap-1.5">
        {field.kind === "sdr" && <Radio className="w-3.5 h-3.5 text-primary" />}
        {field.label}
        {field.required && <span className="text-destructive">*</span>}
      </label>

      {field.kind === "sdr" ? (
        <InstalledSdrSelect
          value={value}
          devices={sdrDevices}
          format={field.format ?? "soapy"}
          currentAppId={currentAppId}
          selectedDeviceId={selectedSdrId}
          onDeviceChange={onSdrDeviceChange}
          onChange={onChange}
        />
      ) : field.kind === "select" ? (
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger>
            <SelectValue placeholder="Select…" />
          </SelectTrigger>
          <SelectContent>
            {field.options.map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input
          type={field.kind === "number" ? "number" : "text"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={field.default}
        />
      )}

      {field.help && (
        <p className="text-xs text-muted-foreground">{field.help}</p>
      )}
    </div>
  );
}

function InstalledSdrSelect({
  value,
  devices,
  format,
  currentAppId,
  selectedDeviceId,
  onDeviceChange,
  onChange,
}: {
  value: string;
  devices: SdrDevice[] | undefined;
  format: string;
  currentAppId?: string;
  selectedDeviceId?: string;
  onDeviceChange?: (deviceId: string) => void;
  onChange: (value: string) => void;
}) {
  const list = devices ?? [];
  const compose = (serial: string) =>
    format === "serial" ? serial : `driver=rtlsdr,serial=${serial}`;

  if (list.length === 0) {
    return (
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={
          format === "serial" ? "00000001" : "driver=rtlsdr,serial=00000001"
        }
        className="font-mono"
      />
    );
  }

  const serialCounts = serialCountsFor(list);
  const selectedById = list.find((device) => device.id === selectedDeviceId);
  const valueSerial =
    format === "serial" ? value.trim() : serialFromSdrValue(value);
  const selectedByValue =
    selectedById ??
    list.find(
      (device) =>
        device.serial &&
        valueSerial &&
        device.serial.toLowerCase() === valueSerial.toLowerCase() &&
        serialCounts[device.serial.toLowerCase()] === 1,
    );
  const selectValue = selectedByValue?.id ?? (value ? "__manual" : "__auto");

  return (
    <Select
      value={selectValue}
      onValueChange={(next) => {
        if (next === "__auto") {
          onDeviceChange?.("");
          onChange("");
          return;
        }
        if (next === "__manual") return;
        const device = list.find((candidate) => candidate.id === next);
        if (!device) return;
        const serial = device.serial || device.id;
        onDeviceChange?.(device.id);
        onChange(compose(serial));
      }}
    >
      <SelectTrigger>
        <SelectValue placeholder="Auto-select SDR" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__auto">Auto-select</SelectItem>
        {value && !selectedByValue && (
          <SelectItem value="__manual" disabled>
            Current: {value}
          </SelectItem>
        )}
        {list.map((device) => {
          const serial = device.serial || device.id;
          const assignedApps = assignedAppsFor(device);
          const assignedElsewhere =
            assignedApps.length > 0 &&
            (!currentAppId || !assignedApps.includes(currentAppId));
          const duplicateSerial =
            !!device.serial && serialCounts[device.serial.toLowerCase()] > 1;
          const path = usbPathLabel(device.id);
          return (
            <SelectItem
              key={device.id}
              value={device.id}
              disabled={assignedElsewhere || device.status === "conflict"}
            >
              {device.name || device.device_type} ({serial}
              {path ? `, ${path}` : ""})
              {assignedElsewhere
                ? ` · in use by ${assignedApps.join(", ")}`
                : ""}
              {duplicateSerial ? " · exact USB path pinned" : ""}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}

export default function MyApps() {
  const apiAvailable = useApiStatus();
  const { data: liveContainers, isError: containersError, refetch: refetchContainers } = useContainers();
  const { data: liveStats } = useContainerStats();
  const { data: messageStats } = useMessageStats(60, 60);
  const messageRates = messageStats?.per_minute.by_decoder;
  const { data: attachedSdrs } = useSdrDevices();
  const { data: catalogApps } = useAppCatalog();
  const { data: config } = useConfig();
  const { data: liveFeeds } = useFeeds();
  const startMutation = useContainerStart();
  const stopMutation = useContainerStop();
  const uninstallMutation = useUninstallApp();
  const queryClient = useQueryClient();

  // Map live containers to app-like objects when API is available, joined with
  // live per-container CPU/memory stats.
  const statsByName = new Map((liveStats ?? []).map((s) => [s.name, s]));
  const statsById = new Map((liveStats ?? []).map((s) => [s.id, s]));
  const catalogById = new Map((catalogApps ?? []).map((app) => [app.id, app]));
  const recordsById = installedRecordsById(config);
  const containerApps =
    liveContainers
      ? liveContainers
          .filter(
            (c) =>
              c.name.startsWith("airwaves-") &&
              c.name !== "airwaves-gateway" &&
              c.name !== "airwaves-manager",
          )
          .map((c) => {
            const appId = c.name.replace(/^airwaves-/, "");
            const catalogId = catalogIdFor(appId);
            const catalogApp =
              catalogById.get(catalogId) ?? catalogById.get(appId);
            const installedRecord =
              recordsById.get(catalogId) ?? recordsById.get(appId);
            const env = (installedRecord?.env ??
              catalogApp?.env ??
              {}) as Record<string, string>;
            const mockApp = mockApps.find((a) => a.id === appId);
            const st =
              statsByName.get(c.name) ?? statsById.get(c.id.slice(0, 12));
            const memLimitMb =
              st && st.memory_limit
                ? Math.round(st.memory_limit / (1024 * 1024))
                : 512;
            return {
              id: catalogId,
              containerAppId: appId,
              name: catalogApp?.name ?? mockApp?.name ?? appId,
              description:
                catalogApp?.description ?? mockApp?.description ?? c.image,
              longDescription:
                catalogApp?.long_description ?? mockApp?.longDescription,
              status:
                c.state === "running"
                  ? ("running" as const)
                  : ("stopped" as const),
              installed: true,
              cpuUsage: st ? Math.round(st.cpu_percent) : 0,
              memoryUsage: st ? Math.round(st.memory_used / (1024 * 1024)) : 0,
              memoryLimit: memLimitMb,
              // Messages per minute, from the manager's counts (1.0.45+).
              messageRate: messageRates
                ? (messageRates[appId] ?? messageRates[catalogId] ?? 0)
                : undefined,
              hasOutput: (catalogApp?.outputs ?? []).length > 0,
              stats: st,
              icon: mockApp?.icon ?? Radio,
              category: catalogApp?.category ?? mockApp?.category ?? "system",
              // What is running, not what the catalog offers: an app that has
              // not been updated yet must not show the catalog's version.
              version:
                imageVersion(c.image) ?? catalogApp?.version ?? mockApp?.version ?? "latest",
              catalogVersion: catalogApp?.version,
              image: c.image,
              ports: c.ports?.length ? c.ports : (catalogApp?.ports ?? []),
              createdAt: c.created ?? 0,
              uptime: c.state === "running" ? fmtUptime(c.created ?? 0) : "-",
              containerId: c.id,
              env,
              configFields: catalogApp?.config_fields ?? [],
              outputs: catalogApp?.outputs ?? [],
              suggestedFeeds: catalogApp?.suggested_feeds ?? [],
              installNotes: catalogApp?.install_notes ?? [],
              links: catalogApp?.links ?? [],
              valuePage: catalogApp?.value_page,
              assignedDevice: assignedDeviceFromEnv(env),
            };
          })
      : null;

  const [apps, setApps] = useState(
    demoModeEnabled ? mockApps.filter((app) => app.installed) : [],
  );
  // Transitional per-app state ("starting"/"stopping") shown immediately on a
  // toggle and cleared only once the live container state reaches the target,
  // so the button/badge don't flicker back to the old state on the next poll.
  const [pending, setPending] = useState<
    Record<string, "starting" | "stopping">
  >({});

  // Sync with live data when available (containers + their stats).
  useEffect(() => {
    if (containerApps) {
      setApps(containerApps as any);
      // Clear any pending transition that the live data now confirms.
      setPending((prev) => {
        if (Object.keys(prev).length === 0) return prev;
        const next = { ...prev };
        for (const app of containerApps) {
          const want = prev[app.id];
          if (want === "starting" && app.status === "running")
            delete next[app.id];
          if (want === "stopping" && app.status === "stopped")
            delete next[app.id];
        }
        return next;
      });
    }
  }, [liveContainers, liveStats, catalogApps, config]);

  const [, navigate] = useLocation();
  const requestedId = new URLSearchParams(useSearch()).get("app");
  const [searchQuery, setSearchQuery] = useState("");
  const { toast } = useToast();
  // We use a custom breakpoint check here because this specific layout
  // switches to desktop mode at 'lg' (1024px), not the standard mobile breakpoint.
  const [isCompact, setIsCompact] = useState(() => window.innerWidth < 1024);

  useEffect(() => {
    const checkCompact = () => setIsCompact(window.innerWidth < 1024);

    // Initial check
    checkCompact();

    // Listen for resize
    window.addEventListener("resize", checkCompact);
    return () => window.removeEventListener("resize", checkCompact);
  }, []);

  // Resolve against live containers on every refresh. A stale link must
  // leave the list accessible even if its app was removed on another device.
  const requestedApp = requestedId
    ? apps.find((app) => catalogIdFor(app.id) === catalogIdFor(requestedId))
    : undefined;

  // Remember the desktop default by ID so polling cannot switch an open
  // configuration or log view when the manager reorders containers.
  const [defaultId, setDefaultId] = useState<string>();
  // A partial refresh can omit the app. Wait for it to return instead of
  // silently showing a different app's settings.
  const desktopDefaultId = defaultId ?? apps[0]?.id;
  const desktopDefault = apps.find((app) => app.id === desktopDefaultId);
  useEffect(() => {
    if (!isCompact && !requestedId) setDefaultId(desktopDefaultId);
  }, [isCompact, requestedId, desktopDefaultId]);

  const selectedApp = requestedId || isCompact ? requestedApp : desktopDefault;
  // Containers refresh every 10 seconds. Allow two polls for a recreation,
  // then clear the stale selection before displaying a different app.
  // Only the public demo is guaranteed to use fixtures. In a hybrid build,
  // wait for the manager before discarding a link to a live app.
  const hasInstalledList = demoOnly || (!!liveContainers && !containersError);
  const missingDesktopApp =
    !isCompact && !selectedApp && apps.length > 0 && hasInstalledList;
  useEffect(() => {
    if (!missingDesktopApp) return;
    const timer = window.setTimeout(() => {
      setDefaultId(undefined);
      if (requestedId) navigate("/apps", { replace: true });
    }, 25_000);
    return () => window.clearTimeout(timer);
  }, [missingDesktopApp, requestedId, defaultId, navigate]);
  const selectedAppId = selectedApp?.id;
  const showDetail = !!selectedApp;
  const selectedContainerStats: ContainerStats | null = selectedApp
    ? ((selectedApp as any).stats ??
      statsByName.get(
        `airwaves-${(selectedApp as any).containerAppId ?? selectedApp.id}`,
      ) ??
      null)
    : null;
  const selectedAppFeeds = (liveFeeds ?? []).filter(
    (feed) =>
      feed.app_id === selectedApp?.id ||
      feed.app_id === (selectedApp as any)?.containerAppId,
  );

  // Live container logs for the selected app (polls every 5s when API is up).
  // xng runs every radio in one container: read more of its log, so each
  // session's start line is usually still in it.
  const {
    data: logData,
    error: logError,
    isLoading: logLoading,
    isFetching: logFetching,
    refetch: refetchLogs,
  } = useContainerLogs(
    apiAvailable && selectedAppId ? `airwaves-${selectedAppId}` : "",
    selectedAppId === "xng" ? 1000 : 300,
  );
  const allLogLines: string[] = (logData?.logs ?? "")
    .split("\n")
    .map((l) => l.replace(/[\x00-\x08]/g, "").trimEnd())
    .filter((l) => l.length > 0);
  const [logSession, setLogSession] = useState("all");
  useEffect(() => setLogSession("all"), [selectedAppId]);
  const logSessions = useMemo(
    () => (selectedAppId === "xng" ? xngLogSessions(allLogLines) : []),
    [selectedAppId, logData?.logs],
  );
  const logLines =
    logSessions.length > 1 ? filterXngLog(allLogLines, logSessions, logSession) : allLogLines;
  // What the log panes say when there are no lines to show: a failed read
  // must not look like an app that printed nothing.
  const logEmptyText = (appName: string) =>
    !apiAvailable
      ? "Connect to a device to stream logs."
      : logError
        ? `Couldn't load the ${appName} log: ${logError instanceof Error ? logError.message : String(logError)}`
        : logLoading
          ? `Loading the ${appName} log...`
          : `No log output from ${appName}.`;

  // Filter apps based on search
  const filteredApps = apps.filter(
    (app) =>
      app.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      app.description.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const handleAppSelect = (appId: string) => {
    navigate(`/apps?app=${encodeURIComponent(appId)}`, { replace: !!requestedId });
  };

  const handleBackToList = () => {
    navigate("/apps", { replace: true });
  };

  const removeAppFromList = (appId: string) => {
    setApps((prev) => prev.filter((a) => a.id !== appId));
    setDefaultId((current) => current === appId ? undefined : current);
    // Uninstall can finish after the user has opened a different app.
    const { pathname, search } = window.location;
    const currentId = new URLSearchParams(search).get("app");
    if (pathname === "/apps" && currentId && catalogIdFor(currentId) === catalogIdFor(appId)) {
      handleBackToList();
    }
  };

  const handleUninstall = (appId: string) => {
    if (!apiAvailable) {
      // Demo mode: nothing to wait for.
      removeAppFromList(appId);
      return;
    }
    // Only remove the app once the manager confirms; on failure it is still
    // installed (and probably running), so it stays in the list.
    uninstallMutation.mutate(appId, {
      onSuccess: () => {
        removeAppFromList(appId);
        toast({
          title: "App uninstalled",
          description: "The application has been removed.",
        });
      },
      onError: (err) => {
        queryClient.invalidateQueries({ queryKey: ["containers"] });
        toast({
          title: "Uninstall failed",
          description: err instanceof Error ? err.message : String(err),
          variant: "destructive",
        });
      },
    });
  };

  const toggleAppStatus = (appId: string) => {
    const app = apps.find((a) => a.id === appId);
    if (!app) return;
    // Ignore taps while a transition is already in flight.
    if (pending[appId]) return;

    const containerName = `airwaves-${appId}`;
    const isRunning = app.status === "running";
    const transition = isRunning ? "stopping" : "starting";

    // Show the transitional state immediately and keep it until the live poll
    // confirms the target state (handled in the sync effect above). Without API
    // we just flip to the final state since there's no live data to reconcile.
    if (apiAvailable) {
      setPending((prev) => ({ ...prev, [appId]: transition }));
      const mutation = isRunning ? stopMutation : startMutation;
      mutation.mutate(containerName, {
        onError: (err) => {
          setPending((prev) => {
            const n = { ...prev };
            delete n[appId];
            return n;
          });
          toast({
            title: "Action failed",
            description: String(err),
            variant: "destructive",
          });
        },
      });
    } else {
      const newStatus = isRunning ? "stopped" : "running";
      setApps(
        apps.map((a) => (a.id === appId ? { ...a, status: newStatus } : a)),
      );
    }
  };

  /** Display status including in-flight transitions. */
  const displayStatus = (app: {
    id: string;
    status: string;
  }): "running" | "stopped" | "starting" | "stopping" =>
    (pending[app.id] ?? app.status) as
      | "running"
      | "stopped"
      | "starting"
      | "stopping";

  // On a real device, don't show mock apps while containers load (or fail) —
  // show a skeleton or an error with retry instead.
  if (apiAvailable && !liveContainers) {
    return (
      <div className="space-y-4 max-w-xl">
        {containersError ? (
          <LiveDataErrorNotice
            message="Couldn't load installed apps from the device."
            onRetry={() => refetchContainers()}
          />
        ) : (
          <>
            <ListItemSkeleton />
            <ListItemSkeleton />
            <ListItemSkeleton />
          </>
        )}
      </div>
    );
  }

  if (apps.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="My apps"
          description="Decoders and tools installed on this device, with their radios, feeds and logs."
          actions={
            <Button asChild>
              <Link href="/store">Browse the catalog</Link>
            </Button>
          }
        />
        <EmptyState
          icon={Boxes}
          title="No apps installed yet"
          description="Install a decoder from the catalog to start receiving. xng covers ACARS, VDL2, HFDL, AIS and more in one app."
          action={
            <Button asChild className="mt-1">
              <Link href="/store">Open the app catalog</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-80px)] lg:h-[calc(100vh-3rem)] flex flex-col lg:flex-row gap-6 relative">
      {/* Sidebar - App List */}
      <div
        className={cn(
          "w-full lg:w-80 flex flex-col gap-4 transition-all duration-300 absolute lg:relative inset-0 z-10 bg-background lg:bg-transparent",
          isCompact && showDetail
            ? "hidden"
            : "translate-x-0 opacity-100",
        )}
      >
        <div className="flex items-center justify-between px-1">
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-3">My apps <DemoBadge show={demoModeEnabled && !apiAvailable} /></h1>
          <Badge variant="outline" className="ml-auto">
            {apps.length} installed
          </Badge>
        </div>

        <Button asChild variant="outline" size="sm"><Link href="/feeds">Manage feeds</Link></Button>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search installed apps…"
            className="pl-9 bg-card border-border/60"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <ScrollArea className="flex-1 pr-3 -mr-3">
          <div className="space-y-3 pb-4">
            {filteredApps.map((app) => (
              <div
                key={app.id}
                onClick={() => handleAppSelect(app.id)}
                className={cn(
                  "group relative p-4 rounded-xl border transition-all duration-200 cursor-pointer text-left",
                  selectedAppId === app.id && !isCompact
                    ? "bg-card border-primary/50 shadow-md shadow-primary/5 ring-1 ring-primary/20"
                    : "bg-card/40 border-border/50 hover:bg-card hover:border-border hover:shadow-sm",
                )}
              >
                <div className="flex items-start gap-3">
                  <AppCatalogIcon
                    appId={app.id}
                    className="h-10 w-10 rounded-lg"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <h3 className="font-semibold text-sm truncate pr-2">
                        {app.name}
                      </h3>
                      <div
                        className={cn(
                          "w-2 h-2 rounded-full shrink-0",
                          pending[app.id]
                            ? "bg-amber-500 animate-pulse"
                            : app.status === "running"
                              ? "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.4)]"
                              : "bg-muted-foreground/30",
                        )}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground line-clamp-1">
                      {app.description}
                    </p>

                    <div className="flex items-center gap-3 mt-3">
                      {app.status === "running" && (
                        <>
                          <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground font-medium">
                            <Cpu className="w-3 h-3" /> {app.cpuUsage}%
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground font-medium">
                            <Database className="w-3 h-3" /> {app.memoryUsage}MB
                          </div>
                          {app.messageRate !== undefined && (
                            <div className="flex items-center gap-1.5 text-[10px] text-emerald-600/80 font-medium">
                              <Activity className="w-3 h-3" /> {app.messageRate}
                              /min
                            </div>
                          )}
                        </>
                      )}
                      {app.status !== "running" && (
                        <div
                          className={cn(
                            "text-[10px] font-medium capitalize",
                            pending[app.id]
                              ? "text-amber-600"
                              : "text-muted-foreground",
                          )}
                        >
                          {pending[app.id] ?? "Stopped"}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}

            {filteredApps.length === 0 && (
              <div className="text-center py-8 text-muted-foreground text-sm">
                No apps found matching "{searchQuery}"
              </div>
            )}
          </div>
        </ScrollArea>
      </div>

      {/* Main Content - Detail View */}
      <div
        className={cn(
          "flex-1 flex flex-col bg-card/30 backdrop-blur-sm rounded-3xl border border-border/60 shadow-sm overflow-hidden transition-all duration-300 absolute lg:relative inset-0 z-20 bg-background lg:bg-card/30",
          isCompact && !showDetail
            ? "hidden"
            : "translate-x-0 opacity-100",
        )}
      >
        {selectedApp ? (
          <>
            {/* Header */}
            <div className="p-6 md:p-8 border-b border-border/40 bg-card/40">
              {isCompact && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mb-4 pl-0 hover:bg-transparent"
                  onClick={handleBackToList}
                >
                  <ArrowLeft className="w-4 h-4 mr-2" /> Back to Apps
                </Button>
              )}
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
                <div className="flex items-start gap-5">
                  <AppCatalogIcon
                    appId={selectedApp.id}
                    className="h-16 w-16 rounded-2xl md:h-20 md:w-20"
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-3 mb-2">
                      <h2 className="text-xl md:text-2xl font-bold tracking-tight">
                        {selectedApp.name}
                      </h2>
                      {(() => {
                        const st = displayStatus(selectedApp);
                        const transitioning =
                          st === "starting" || st === "stopping";
                        return (
                          <Badge
                            variant={st === "running" ? "default" : "secondary"}
                            className={cn(
                              "capitalize",
                              st === "running"
                                ? "bg-emerald-500 hover:bg-emerald-600 border-transparent"
                                : "",
                            )}
                          >
                            {transitioning ? (
                              <RefreshCw className="w-3 h-3 mr-1 animate-spin" />
                            ) : st === "running" ? (
                              <CheckCircle2 className="w-3 h-3 mr-1" />
                            ) : (
                              <XCircle className="w-3 h-3 mr-1" />
                            )}
                            {st}
                          </Badge>
                        );
                      })()}
                    </div>
                    <p className="text-muted-foreground max-w-lg mb-4 text-sm leading-relaxed line-clamp-2 md:line-clamp-none">
                      {selectedApp.description}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 md:gap-4 text-xs font-medium text-muted-foreground">
                      <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-muted/50 border border-border/50">
                        <Clock className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Uptime:</span>{" "}
                        {selectedApp.status === "running"
                          ? ((selectedApp as any).uptime ?? "-")
                          : "-"}
                      </div>
                      <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-muted/50 border border-border/50">
                        <Radio className="w-3.5 h-3.5" />
                        {selectedApp.assignedDevice
                          ? selectedApp.assignedDevice
                          : "No device"}
                      </div>
                      <div
                        className="px-2.5 py-1 rounded-md bg-muted/50 border border-border/50"
                        title="The version running now"
                      >
                        v{selectedApp.version}
                      </div>
                      {(selectedApp as any).catalogVersion &&
                        /^\d/.test(selectedApp.version) &&
                        (selectedApp as any).catalogVersion !== selectedApp.version && (
                          <div
                            className="px-2.5 py-1 rounded-md bg-amber-500/10 border border-amber-500/40 text-amber-500"
                            title="Settings, Auto-update Apps, Check now installs it"
                          >
                            v{(selectedApp as any).catalogVersion} available
                          </div>
                        )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 mt-2 md:mt-0">
                  {(() => {
                    const st = displayStatus(selectedApp);
                    const transitioning =
                      st === "starting" || st === "stopping";
                    return (
                      <Button
                        variant={st === "running" ? "destructive" : "default"}
                        disabled={transitioning}
                        className={cn(
                          "flex-1 md:flex-none gap-2 shadow-sm",
                          st === "running" || transitioning
                            ? ""
                            : "bg-emerald-600 hover:bg-emerald-700",
                        )}
                        onClick={() => toggleAppStatus(selectedApp.id)}
                      >
                        {transitioning ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            <span className="capitalize">{st}</span>
                            <span className="hidden sm:inline">…</span>
                          </>
                        ) : st === "running" ? (
                          <>
                            <Power className="w-4 h-4" /> Stop{" "}
                            <span className="hidden sm:inline">App</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-4 h-4 fill-current" /> Start{" "}
                            <span className="hidden sm:inline">App</span>
                          </>
                        )}
                      </Button>
                    );
                  })()}

                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="outline"
                        size="icon"
                        className="text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/20"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          Uninstall {selectedApp.name}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          This action cannot be undone. This will permanently
                          delete the application and its configuration data.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                          onClick={() => handleUninstall(selectedApp.id)}
                        >
                          Uninstall
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            </div>

            {/* Tabs Content */}
            <Tabs
              defaultValue="overview"
              className="flex-1 flex flex-col min-h-0"
            >
              <div className="px-6 border-b border-border/40 overflow-x-auto no-scrollbar">
                <TabsList className="bg-transparent h-12 p-0 space-x-6 w-auto justify-start inline-flex">
                  <TabsTrigger
                    value="overview"
                    className="h-full rounded-none border-b-2 border-transparent px-0 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none font-medium"
                  >
                    Overview
                  </TabsTrigger>
                  <TabsTrigger
                    value="metrics"
                    className="h-full rounded-none border-b-2 border-transparent px-0 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none font-medium"
                  >
                    Metrics
                  </TabsTrigger>
                  <TabsTrigger
                    value="logs"
                    className="h-full rounded-none border-b-2 border-transparent px-0 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none font-medium"
                  >
                    Live logs
                  </TabsTrigger>
                  <TabsTrigger
                    value="config"
                    className="h-full rounded-none border-b-2 border-transparent px-0 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none font-medium"
                  >
                    Configuration
                  </TabsTrigger>
                </TabsList>
              </div>

              <ScrollArea className="flex-1">
                <div className="p-4 md:p-8 pb-20 md:pb-8">
                  <TabsContent
                    value="overview"
                    className="mt-0 space-y-8 animate-in fade-in slide-in-from-bottom-2 duration-300"
                  >
                    {/* Resource Usage */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <Card className="bg-card/50 border-border/50">
                        <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                          <CardTitle className="text-sm font-medium text-muted-foreground">
                            CPU Usage
                          </CardTitle>
                          <Cpu className="w-4 h-4 text-primary" />
                        </CardHeader>
                        <CardContent>
                          <div className="text-2xl font-bold mb-2">
                            <AnimatedNumber
                              value={
                                selectedApp.status === "running"
                                  ? selectedApp.cpuUsage
                                  : 0
                              }
                            />
                            %
                          </div>
                          <Progress
                            value={
                              selectedApp.status === "running"
                                ? selectedApp.cpuUsage
                                : 0
                            }
                            className="h-1.5 bg-muted"
                            indicatorClassName="bg-primary"
                          />
                          <p className="text-xs text-muted-foreground mt-2">
                            Core 1
                          </p>
                        </CardContent>
                      </Card>
                      <Card className="bg-card/50 border-border/50">
                        <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                          <CardTitle className="text-sm font-medium text-muted-foreground">
                            Memory
                          </CardTitle>
                          <Database className="w-4 h-4 text-purple-500" />
                        </CardHeader>
                        <CardContent>
                          <div className="text-2xl font-bold mb-2">
                            <AnimatedNumber
                              value={
                                selectedApp.status === "running"
                                  ? selectedApp.memoryUsage
                                  : 0
                              }
                            />{" "}
                            MB
                          </div>
                          <Progress
                            value={
                              selectedApp.status === "running"
                                ? (selectedApp.memoryUsage /
                                    ((selectedApp as any).memoryLimit || 512)) *
                                  100
                                : 0
                            }
                            className="h-1.5 bg-muted"
                            indicatorClassName="bg-purple-500"
                          />
                          <p className="text-xs text-muted-foreground mt-2">
                            of {(selectedApp as any).memoryLimit || 512} MB
                            Limit
                          </p>
                        </CardContent>
                      </Card>
                      <Card className="bg-card/50 border-border/50">
                        <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                          <CardTitle className="text-sm font-medium text-muted-foreground">
                            Published ports
                          </CardTitle>
                          <HardDrive className="w-4 h-4 text-orange-500" />
                        </CardHeader>
                        <CardContent>
                          <div className="text-2xl font-bold mb-2">
                            {((selectedApp as any).ports ?? []).filter(
                              (p: any) => p.host_port,
                            ).length || 0}
                          </div>
                          <p className="text-xs text-muted-foreground mt-1 font-mono truncate">
                            {((selectedApp as any).ports ?? [])
                              .filter((p: any) => p.host_port)
                              .map(
                                (p: any) =>
                                  `${p.host_port}→${p.container_port}`,
                              )
                              .join(", ") || "none"}
                          </p>
                        </CardContent>
                      </Card>
                    </div>

                    {/* Device Info */}
                    <div className="space-y-4">
                      <h3 className="text-lg font-medium">Assigned radio</h3>
                      <Card className="bg-muted/30 border-dashed border-border">
                        <CardContent className="flex items-center gap-4 p-4">
                          <div className="w-12 h-12 rounded-full bg-emerald-500/10 flex items-center justify-center shrink-0">
                            <Radio className="w-6 h-6 text-emerald-500" />
                          </div>
                          {selectedApp.assignedDevice ? (
                            (() => {
                              const wanted = selectedApp.assignedDevice;
                              const wantedSerial = (serialFromSdrValue(wanted) || wanted).toLowerCase();
                              const sdr = (attachedSdrs ?? []).find(
                                (d) =>
                                  d.id === wanted ||
                                  d.serial?.toLowerCase() === wantedSerial ||
                                  d.name === wanted ||
                                  assignedAppsFor(d).includes((selectedApp as any).containerAppId ?? selectedApp.id),
                              );
                              const connected = !!sdr || (demoModeEnabled && !apiAvailable);
                              return (
                                <div className="flex-1">
                                  <div className="flex items-center justify-between">
                                    <h4 className="font-semibold">
                                      {sdr?.configured_name || sdr?.name || wanted}
                                    </h4>
                                    <Badge
                                      variant="outline"
                                      className={
                                        connected
                                          ? "text-emerald-500 border-emerald-500/20 bg-emerald-500/5"
                                          : "text-amber-500 border-amber-500/20 bg-amber-500/5"
                                      }
                                    >
                                      {connected ? "Connected" : "Not found"}
                                    </Badge>
                                  </div>
                                  <p className="text-sm text-muted-foreground">
                                    {sdr
                                      ? [sdr.device_type, sdr.serial ? `serial ${sdr.serial}` : "", usbPathLabel(sdr.id)]
                                          .filter(Boolean)
                                          .join(" · ")
                                      : connected
                                        ? "RTL-SDR · serial 00000001"
                                        : "This radio isn't plugged in right now. Check the USB connection on the Devices page."}
                                  </p>
                                </div>
                              );
                            })()
                          ) : (
                            <div className="flex-1">
                              <h4 className="font-semibold text-muted-foreground">
                                No device assigned
                              </h4>
                              <p className="text-sm text-muted-foreground">
                                Assign an SDR during install, or reinstall the
                                app with a specific radio selected.
                              </p>
                            </div>
                          )}
                          <Button variant="ghost" size="sm">
                            Configure
                          </Button>
                        </CardContent>
                      </Card>
                    </div>

                    {/* Recent Logs Preview */}
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-lg font-medium">Recent activity</h3>
                        <Button
                          variant="link"
                          size="sm"
                          className="h-auto p-0 text-primary"
                        >
                          View all logs
                        </Button>
                      </div>
                      <div className="bg-card border border-border/50 rounded-lg p-4 font-mono text-xs text-muted-foreground space-y-1 max-h-40 overflow-auto">
                        {logLines.length > 0 ? (
                          logLines.slice(-6).map((line, i) => (
                            <div
                              key={i}
                              className="whitespace-pre-wrap break-all"
                            >
                              {line}
                            </div>
                          ))
                        ) : (
                          <div className={logError ? "text-red-400" : "text-muted-foreground/60"}>
                            {logEmptyText(selectedApp.name)}
                          </div>
                        )}
                      </div>
                    </div>
                  </TabsContent>

                  <TabsContent
                    value="metrics"
                    className="mt-0 p-4 md:p-6 pb-20 md:pb-6 animate-in fade-in slide-in-from-bottom-2 duration-300"
                  >
                    <AppMetrics
                      app={selectedApp}
                      stats={selectedContainerStats}
                      feeds={selectedAppFeeds}
                      apiAvailable={apiAvailable}
                    />
                  </TabsContent>

                  <TabsContent
                    value="logs"
                    className="mt-0 h-[400px] md:h-[500px] flex flex-col rounded-xl overflow-hidden border border-border/50 bg-black shadow-inner"
                  >
                    <div className="flex items-center justify-between px-4 py-2 bg-zinc-900 border-b border-zinc-800 text-zinc-400 text-xs font-mono">
                      <div className="flex items-center gap-2">
                        <Terminal className="w-3.5 h-3.5" />
                        <span className="truncate max-w-[150px] md:max-w-none">
                          docker logs airwaves-{selectedApp.id}
                        </span>
                        {logSessions.length > 1 && (
                          <div className="flex items-center gap-1 ml-2" role="group" aria-label="Show the log of one session">
                            {[{ mode: "all" }, ...logSessions].map((s) => (
                              <button
                                key={s.mode}
                                type="button"
                                onClick={() => setLogSession(s.mode)}
                                className={cn(
                                  "px-2 py-0.5 rounded-md border text-[11px] leading-4",
                                  logSession === s.mode
                                    ? "border-primary/60 bg-primary/20 text-zinc-100"
                                    : "border-zinc-700 text-zinc-400 hover:text-zinc-200",
                                )}
                              >
                                {s.mode === "all" ? "All sessions" : messageTypeLabel(s.mode)}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5">
                          <div
                            className={cn(
                              "w-1.5 h-1.5 rounded-full",
                              logError ? "bg-red-500" : "bg-emerald-500 animate-pulse",
                            )}
                          ></div>
                          <span className="hidden sm:inline">{logError ? "Not loading" : "Live"}</span>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 text-zinc-500 hover:text-zinc-300"
                          aria-label="Reload the log"
                          disabled={!apiAvailable}
                          onClick={() => refetchLogs()}
                        >
                          <RefreshCw className={cn("w-3.5 h-3.5", logFetching && "animate-spin")} />
                        </Button>
                      </div>
                    </div>
                    <ScrollArea className="flex-1 p-4 font-mono text-xs md:text-sm text-zinc-300 selection:bg-zinc-700">
                      <div className="space-y-0.5">
                        {logLines.length > 0 ? (
                          logLines.map((line, i) => {
                            const lower = line.toLowerCase();
                            const cls = /\berror\b|\bfatal\b/.test(lower)
                              ? "text-red-400"
                              : /\bwarn(ing)?\b/.test(lower)
                                ? "text-yellow-400"
                                : /\bsuccess\b|\bready\b|\bstarted\b/.test(
                                      lower,
                                    )
                                  ? "text-emerald-400"
                                  : "";
                            return (
                              <div
                                key={i}
                                className={cn(
                                  "whitespace-pre-wrap break-all",
                                  cls,
                                )}
                              >
                                {line}
                              </div>
                            );
                          })
                        ) : (
                          <div className={logError ? "text-red-400" : "text-zinc-500"}>
                            {logEmptyText(selectedApp.name)}
                          </div>
                        )}
                        {logLines.length > 0 && (
                          <div className="animate-pulse text-zinc-500">_</div>
                        )}
                      </div>
                    </ScrollArea>
                  </TabsContent>

                  <TabsContent
                    value="config"
                    className="mt-0 space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300"
                  >
                    {selectedApp.id === "external-feed-source" ? (
                      <ExternalFeedConfig />
                    ) : (
                      <InstalledAppConfiguration
                        selectedApp={selectedApp}
                        selectedAppFeeds={selectedAppFeeds}
                        apiAvailable={apiAvailable}
                        onLocalUpdate={(appId, env, version) => {
                          setApps((current) =>
                            current.map((app) =>
                              app.id === appId
                                ? {
                                    ...app,
                                    env,
                                    version,
                                    assignedDevice:
                                      assignedDeviceFromEnv(env) ||
                                      app.assignedDevice,
                                  }
                                : app,
                            ),
                          );
                        }}
                      />
                    )}
                  </TabsContent>
                </div>
              </ScrollArea>
            </Tabs>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
            <div className="w-20 h-20 bg-muted/50 rounded-full flex items-center justify-center mb-6">
              <Settings className="w-10 h-10 text-muted-foreground/50" />
            </div>
            <h3 className="text-xl font-semibold mb-2">App unavailable</h3>
            <p className="max-w-xs mx-auto text-muted-foreground">
              Waiting for this app to return. You can select another app from the list.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
