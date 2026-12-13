import { useAppCatalog, useContainers } from "@/hooks/useAirwavesApi";
import { demoModeEnabled } from "@/lib/demoMode";
import { useNodeStore } from "@/lib/nodeStore";
import type { CatalogApp, ContainerInfo } from "@/lib/api";

/** One web page an installed app serves itself (a catalog `web_app` feature). */
export interface AppSite {
  appId: string;
  appName: string;
  featureId: string;
  label: string;
  description?: string;
  port: number;
  path: string;
  /** This control app's route that frames it. */
  href: string;
  /** The page itself, on this device's address. */
  url: string;
  running: boolean;
  /** Demo only: a picture shown in place of the page. */
  demoImage?: string;
}

const norm = (id: string) => id.replace(/^\/?airwaves-/, "").replace(/^\//, "").replace(/_/g, "-");

export function siteUrl(port: number, path = "/"): string {
  return `${window.location.protocol}//${window.location.hostname}:${port}${path}`;
}

function site(app: Pick<CatalogApp, "id" | "name">, f: { id: string; label: string; description?: string; port: number; path?: string }, running: boolean, demoImage?: string): AppSite {
  const path = f.path || "/";
  return {
    appId: app.id,
    appName: app.name,
    featureId: f.id,
    label: f.label,
    description: f.description,
    port: f.port,
    path,
    href: `/sites/${app.id}/${f.id}`,
    url: siteUrl(f.port, path),
    running,
    demoImage,
  };
}

/** Installed apps' own web pages whose port the container really publishes. */
export function appSitesFrom(catalog: CatalogApp[], containers: ContainerInfo[]): AppSite[] {
  return catalog.flatMap((app) => {
    const c = containers.find((c) => norm(c.name) === norm(app.id));
    if (!c) return [];
    return (app.bundled_features ?? [])
      .filter((f) => f.kind === "web_app" && f.port && c.ports?.some((p) => p.host_port === f.port))
      .map((f) => site(app, { ...f, port: f.port! }, c.state === "running"));
  });
}

/** Sample pages for the demo site, shown as pictures from the catalog screenshots. */
const DEMO_SITES: AppSite[] = [
  site({ id: "xng", name: "xng" }, { id: "xng-dashboard", label: "xng dashboard", port: 8090, path: "/" }, true, "/app-screenshots/xng/dashboard-map.webp"),
  site({ id: "xng", name: "xng" }, { id: "xng-airband", label: "Airband listening page", port: 8090, path: "/airband" }, true, "/app-screenshots/xng/airband-listen.webp"),
  site({ id: "acarshub", name: "ACARS Hub" }, { id: "acarshub-web", label: "ACARS Hub", port: 8900, path: "/" }, true, "/app-screenshots/acarshub/live-messages.webp"),
  site({ id: "readsb", name: "readsb" }, { id: "readsb-web", label: "readsb web UI", port: 8078, path: "/" }, true, "/app-screenshots/readsb/map-aircraft-list.webp"),
  site({ id: "ais-catcher", name: "AIS-catcher" }, { id: "ais-catcher-web", label: "AIS-catcher web UI", port: 8100, path: "/" }, true, "/app-screenshots/ais-catcher/map.webp"),
];

export function useAppSites(): { sites: AppSite[]; loading: boolean } {
  const { data: catalog, isLoading: l1 } = useAppCatalog();
  const { data: containers, isLoading: l2 } = useContainers();
  const { data } = useNodeStore();
  if (catalog && containers) return { sites: appSitesFrom(catalog, containers), loading: false };
  if (demoModeEnabled && !containers) {
    const installed = new Set(data.apps.filter((a) => a.installed).map((a) => norm(a.id)));
    installed.add("xng");
    return { sites: DEMO_SITES.filter((s) => installed.has(norm(s.appId))), loading: false };
  }
  return { sites: [], loading: l1 || l2 };
}

/** Sidebar label: drop a trailing "web UI" and name the app when the label doesn't. */
export function siteNavLabel(s: AppSite): { label: string; hint?: string } {
  const label = s.label.replace(/\s+(web UI|page)$/i, "");
  const named = label.toLowerCase().includes(s.appName.toLowerCase());
  return named ? { label } : { label, hint: s.appName };
}
