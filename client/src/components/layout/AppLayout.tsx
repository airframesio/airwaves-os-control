import React, { useState, useEffect, useRef } from "react";
import { Link, useLocation } from "wouter";
import {
  LayoutDashboard,
  Radio,
  AppWindow,
  Rss,
  Send,
  Settings,
  UserRound,
  Archive,
  Gauge,
  Menu,
  X,
  Terminal,
  Globe,
  Server,
  ChevronsUpDown,
  Check,
  AudioWaveform,
  Map,
  ChevronLeft,
  ChevronRight,
  MessageSquareText,
  Monitor,
  DownloadCloud,
  Wand2,
  Stethoscope,
  PanelTop,
  Shield,
  Thermometer,
  Wind,
  Share2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import logoIcon from "@/assets/airwaves-logo.png";
import { installAsciiEggTrigger } from "@/lib/asciiEggs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { CommandMenu } from "@/components/CommandMenu";
import { useNodeStore } from "@/lib/nodeStore";
import { demoModeEnabled } from "@/lib/demoMode";
import { useApiStatus } from "@/hooks/useApiStatus";
import {
  useAppCatalog,
  useContainers,
  useSystemStats,
} from "@/hooks/useAirwavesApi";
import { useManagerEvents } from "@/hooks/useManagerEvents";
import RemoteSessionBanner from "@/components/airframes/RemoteSessionBanner";
import SidebarUpdateIndicator from "@/components/SidebarUpdateIndicator";
import { useAppSites, siteNavLabel } from "@/hooks/useAppSites";

interface SidebarProps {
  children: React.ReactNode;
}

/** Paths with a fixed sidebar entry; app-provided pages never duplicate them. */
const FIXED_NAV_PATHS = new Set([
  "/",
  "/map",
  "/messages",
  "/airframes",
  "/feeds",
  "/adsb-networks",
  "/account",
  "/setup",
  "/devices",
]);

export default function AppLayout({ children }: SidebarProps) {
  // A small surprise: the shared ASCII pieces (airframesio/assets ascii/),
  // without the Airframes symbol, since Airwaves OS isn't Airframes branded.
  useEffect(
    () =>
      installAsciiEggTrigger({
        logo: "[data-app-logo]",
        show: { pieces: ["plane", "ship", "spaceship", "ufo", "satellite", "tower"] },
      }),
    [],
  );
  const [location] = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mounted, setMounted] = useState(false);

  // An app's own page gets the whole width: the sidebar folds when one opens
  // (the toggle still expands it) and comes back as it was on leaving.
  const onSite = location.startsWith("/sites/");
  const beforeSite = useRef<boolean | null>(null);
  useEffect(() => {
    if (onSite && beforeSite.current === null) {
      beforeSite.current = collapsed;
      setCollapsed(true);
    } else if (!onSite && beforeSite.current !== null) {
      setCollapsed(beforeSite.current);
      beforeSite.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSite]);
  const { sites } = useAppSites();
  const { activeNode, nodes, setActiveNode, data } = useNodeStore();

  // Real system health when connected to a device. Demo fallback is available
  // only for explicitly configured example deployments.
  const apiAvailable = useApiStatus();
  const { data: restStats } = useSystemStats();
  const { data: containers } = useContainers();
  const { data: catalogApps } = useAppCatalog();
  const { liveStats: wsStats } = useManagerEvents();
  const realStats = wsStats ?? restStats;
  const statusOnline = apiAvailable;
  const systemStats =
    apiAvailable && realStats
      ? {
          cpu: Math.round(realStats.cpu_usage),
          ram: Math.round(realStats.memory_percent),
        }
      : demoModeEnabled
        ? { cpu: 45, ram: 62 }
        : { cpu: 0, ram: 0 };

  const installedAppIds = new Set(
    containers
      ? (containers ?? [])
          .map((c) => c.name.replace(/^airwaves-/, "").replace(/^\//, ""))
          .flatMap((id) => [id, id.replace("_", "-")])
      : demoModeEnabled
      ? data.apps
          .filter((app) => app.installed)
          .flatMap((app) => [app.id, app.id.replace("_", "-")])
      : [],
  );

  const providedPageItems = catalogApps
    ? (catalogApps ?? []).flatMap((app) => {
        if (!installedAppIds.has(app.id)) return [];
        return (app.bundled_features ?? [])
          // Screens that already have a fixed nav item (Feed Airframes for
          // xng) are not added twice.
          .filter(
            (feature) =>
              feature.kind === "control_page" &&
              feature.path &&
              !FIXED_NAV_PATHS.has(feature.path),
          )
          .map((feature) => ({
            label: feature.label,
            icon: feature.path === "/airband" ? Radio : feature.path === "/radiosondes" ? Wind : app.category === "feeder" ? Rss : AppWindow,
            href: feature.path!,
            // Feeder screens (Plane.Watch) sit with the other sharing pages.
            sharing: app.category === "feeder",
          }));
      })
    : demoModeEnabled && data.apps.some(
          (app) =>
            (app.id === "rtl_airband" || app.id === "rtl-airband") &&
            app.installed,
        )
      ? [{ label: "Airband", icon: Radio, href: "/airband" }]
      : [];

  // Avoid hydration mismatch
  useEffect(() => {
    setMounted(true);
  }, []);

  // Grouped by what people come to do: watch traffic, run apps, share data
  // with the networks they choose, and look after the device.
  const navGroups: { title?: string; items: { label: string; icon: any; href: string; hint?: string }[] }[] = [
    {
      items: [
        { label: "Overview", icon: LayoutDashboard, href: "/" },
        { label: "Map", icon: Map, href: "/map" },
        { label: "Military", icon: Shield, href: "/military" },
        { label: "Live messages", icon: MessageSquareText, href: "/messages" },
        ...providedPageItems.filter((item) => !("sharing" in item && item.sharing)),
      ],
    },
    {
      title: "Apps",
      items: [
        { label: "My apps", icon: AppWindow, href: "/apps" },
        { label: "App catalog", icon: Globe, href: "/store" },
      ],
    },
    ...(sites.length
      ? [{
          title: "App sites",
          items: sites.map((s) => ({ ...siteNavLabel(s), icon: PanelTop, href: s.href })),
        }]
      : []),
    {
      title: "Sharing",
      items: [
        { label: "Feeds", icon: Rss, href: "/feeds" },
        { label: "Feed Airframes", icon: Send, href: "/airframes" },
        { label: "ADS-B networks", icon: Share2, href: "/adsb-networks" },
        ...providedPageItems.filter((item) => "sharing" in item && item.sharing),
        { label: "Airframes account", icon: UserRound, href: "/account" },
      ],
    },
    {
      title: "Device",
      items: [
        { label: "Guided setup", icon: Wand2, href: "/setup" },
        { label: "Radios", icon: Radio, href: "/devices" },
        { label: "SDR diagnostics", icon: Stethoscope, href: "/diagnostics" },
        { label: "Sensors", icon: Thermometer, href: "/sensors" },
        { label: "Monitor", icon: Monitor, href: "/monitor" },
        { label: "Fleet", icon: Server, href: "/systems" },
        { label: "Updates", icon: DownloadCloud, href: "/updates" },
        { label: "Backups", icon: Archive, href: "/backups" },
        { label: "Hardware profiling", icon: Gauge, href: "/profiling" },
        { label: "Settings", icon: Settings, href: "/settings" },
      ],
    },
  ];

  // Helper function to render nav link
  const NavLink = ({ item }: { item: any }) => {
    const isActive =
      item.href === "/" ? location === "/" : location === item.href || location.startsWith(`${item.href}/`);

    if (collapsed) {
      return (
        <Tooltip key={item.href} delayDuration={0}>
          <TooltipTrigger asChild>
            <Link
              href={item.href}
              className={cn(
                "flex items-center justify-center w-10 h-10 mx-auto rounded-lg transition-colors duration-150",
                isActive
                  ? "bg-sidebar-accent text-sidebar-accent-foreground ring-1 ring-sidebar-border"
                  : "text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
              )}
              onClick={() => setMobileMenuOpen(false)}
            >
              <item.icon
                className={cn(
                  "w-5 h-5",
                  isActive
                    ? "text-sidebar-primary"
                    : "text-sidebar-foreground/50",
                )}
              />
            </Link>
          </TooltipTrigger>
          <TooltipContent side="right">
            {item.label}
            {item.hint && <span className="ml-1.5 opacity-60">{item.hint}</span>}
          </TooltipContent>
        </Tooltip>
      );
    }

    return (
      <Link
        href={item.href}
        className={cn(
          "relative flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors duration-150",
          isActive
            ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium ring-1 ring-sidebar-border"
            : "text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
        )}
        onClick={() => setMobileMenuOpen(false)}
      >
        {isActive && (
          <span className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-sunset" />
        )}
        <item.icon
          className={cn(
            "w-[18px] h-[18px]",
            isActive ? "text-sidebar-primary" : "text-sidebar-foreground/45",
          )}
        />
        <span className="truncate">{item.label}</span>
        {item.hint && (
          <span className="ml-auto shrink-0 text-[11px] text-sidebar-foreground/40">{item.hint}</span>
        )}
      </Link>
    );
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex overflow-hidden selection:bg-primary/20">
      <CommandMenu />
      {/* Mobile Menu Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-background/80 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed lg:static inset-y-0 left-0 z-50 bg-sidebar border-r border-sidebar-border flex flex-col transition-all duration-300 ease-in-out",
          mobileMenuOpen
            ? "translate-x-0 w-64"
            : "-translate-x-full lg:translate-x-0",
          collapsed ? "lg:w-16 items-center" : "lg:w-64",
        )}
      >
        <div
          className={cn(
            "h-16 flex items-center border-b border-sidebar-border/50 relative w-full",
            collapsed ? "justify-center px-0" : "px-6",
          )}
        >
          <div
            className={cn(
              "flex items-center gap-2.5 font-semibold text-[17px] tracking-tight text-sidebar-foreground w-full",
              collapsed && "justify-center",
            )}
          >
            <div className="w-7 h-7 flex items-center justify-center shrink-0">
              <img
                src={logoIcon}
                alt="Airwaves OS Logo"
                data-app-logo=""
                className="w-full h-full object-contain"
              />
            </div>
            {!collapsed && (
              <div className="flex-1 min-w-0 animate-in fade-in duration-300">
                <span className="truncate block">
                  Airwaves <span className="text-sidebar-foreground/50 font-normal">OS</span>
                </span>
              </div>
            )}
          </div>

          {/* Collapse Toggle - Only visible on desktop */}
          <Button
            variant="outline"
            size="icon"
            className="absolute -right-3 top-1/2 -translate-y-1/2 h-6 w-6 rounded-full border border-sidebar-border shadow-md bg-sidebar hidden lg:flex z-50 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground p-0"
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? (
              <ChevronRight className="h-3 w-3" />
            ) : (
              <ChevronLeft className="h-3 w-3" />
            )}
          </Button>
        </div>

        {/* System Selector */}
        <div
          className={cn(
            "pt-4 w-full",
            collapsed ? "px-2 flex justify-center" : "px-3",
          )}
        >
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className={cn(
                  "bg-sidebar-accent/50 border-sidebar-border hover:bg-sidebar-accent hover:text-sidebar-foreground group",
                  collapsed
                    ? "px-0 justify-center h-10 w-10 p-0 rounded-lg"
                    : "w-full justify-between",
                )}
              >
                {!collapsed ? (
                  <>
                    <span className="flex items-center gap-2 min-w-0">
                      <div
                        className={cn(
                          "w-2 h-2 rounded-full animate-pulse",
                          statusOnline ? "bg-emerald-500" : "bg-red-500",
                        )}
                      ></div>
                      <span className="truncate">{activeNode.name}</span>
                    </span>
                    <ChevronsUpDown className="w-4 h-4 opacity-50 group-hover:opacity-100" />
                  </>
                ) : (
                  <div
                    className={cn(
                      "w-2 h-2 rounded-full animate-pulse",
                      statusOnline ? "bg-emerald-500" : "bg-red-500",
                    )}
                  ></div>
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              className="w-[230px]"
              align="start"
              side={collapsed ? "right" : "bottom"}
            >
              <div className="px-2 py-1.5 text-xs text-muted-foreground font-medium">
                Switch system
              </div>
              {nodes.map((node) => (
                <DropdownMenuItem
                  key={node.id}
                  className="gap-2"
                  onClick={() => setActiveNode(node.id)}
                >
                  <div
                    className={cn(
                      "w-2 h-2 rounded-full",
                      node.status === "online"
                        ? "bg-emerald-500"
                        : "bg-red-500",
                    )}
                  ></div>
                  <span>{node.name}</span>
                  {activeNode.id === node.id && (
                    <Check className="w-4 h-4 ml-auto" />
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex-1 overflow-y-auto py-6">
          <nav
            className={cn(
              "space-y-1 w-full",
              collapsed ? "px-2 flex flex-col items-center" : "px-3",
            )}
          >
            {navGroups.map((group, i) => (
              <div key={group.title ?? i} className={cn("space-y-0.5 w-full", collapsed && "flex flex-col items-center")}>
                {group.title &&
                  (collapsed ? (
                    <div className="h-px w-8 bg-sidebar-border my-3" />
                  ) : (
                    <div className="px-3 pt-6 pb-1.5 text-[11px] font-medium text-sidebar-foreground/40 uppercase tracking-[0.08em]">
                      {group.title}
                    </div>
                  ))}
                {group.items.map((item) => (
                  <NavLink key={item.href} item={item} />
                ))}
              </div>
            ))}
          </nav>
        </div>

        {/* Update notification — above the footer divider. The indicator
            renders nothing when up to date, so the wrapper stays empty (no
            stray gap) thanks to the indicator owning its own bottom margin. */}
        {!collapsed && (
          <div className="px-4">
            <SidebarUpdateIndicator collapsed={false} />
          </div>
        )}

        <div
          className={cn(
            "border-t border-sidebar-border/50 w-full",
            collapsed
              ? "p-2 flex flex-col items-center gap-2"
              : "px-4 py-4 space-y-4",
          )}
        >
          {collapsed && <SidebarUpdateIndicator collapsed />}
          {!collapsed && (
            <div className="flex items-center justify-between">
              <span className="text-xs text-sidebar-foreground/60">Theme</span>
              <ThemeSwitcher size="sm" />
            </div>
          )}

          {collapsed ? (
            <div className="flex flex-col items-center gap-3 py-2 bg-sidebar-accent/30 rounded-lg w-10">
              <div
                className={cn(
                  "w-1.5 h-1.5 rounded-full animate-pulse",
                  statusOnline ? "bg-emerald-500" : "bg-red-500",
                )}
              ></div>
              <div className="h-1 bg-sidebar-border rounded-full overflow-hidden w-6">
                <div
                  className="h-full bg-sidebar-primary transition-all duration-1000 ease-in-out"
                  style={{ width: `${systemStats.cpu}%` }}
                ></div>
              </div>
              <div className="h-1 bg-sidebar-border rounded-full overflow-hidden w-6">
                <div
                  className="h-full bg-[hsl(var(--sunset-3))] transition-all duration-1000 ease-in-out"
                  style={{ width: `${systemStats.ram}%` }}
                ></div>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/40 p-3 text-xs text-sidebar-foreground/60">
              <div className="flex justify-between items-center mb-2">
                <span>Device</span>
                <span
                  className={cn(
                    "font-medium flex items-center gap-1.5",
                    statusOnline ? "text-emerald-500" : "text-red-500",
                  )}
                >
                  <span
                    className={cn(
                      "w-1.5 h-1.5 rounded-full animate-pulse",
                      statusOnline ? "bg-emerald-500" : "bg-red-500",
                    )}
                  ></span>
                  {statusOnline ? "Online" : "Offline"}
                </span>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between">
                  <span>CPU</span>
                  <span>{Math.round(systemStats.cpu)}%</span>
                </div>
                <div className="h-1 bg-sidebar-border rounded-full overflow-hidden">
                  <div
                    className="h-full bg-sidebar-primary transition-all duration-1000 ease-in-out"
                    style={{ width: `${systemStats.cpu}%` }}
                  ></div>
                </div>
                <div className="flex justify-between mt-2">
                  <span>RAM</span>
                  <span>{Math.round(systemStats.ram)}%</span>
                </div>
                <div className="h-1 bg-sidebar-border rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[hsl(var(--sunset-3))] transition-all duration-1000 ease-in-out"
                    style={{ width: `${systemStats.ram}%` }}
                  ></div>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col h-screen overflow-hidden relative">
        {/* Mobile Header */}
        <header className="h-16 lg:hidden flex items-center justify-between px-4 border-b border-border bg-background/50 backdrop-blur-md sticky top-0 z-30">
          <div className="flex items-center gap-2 font-semibold text-lg tracking-tight">
            <div className="w-8 h-8 flex items-center justify-center overflow-hidden">
              <img
                src={logoIcon}
                alt="Airwaves OS Logo"
                data-app-logo=""
                className="w-full h-full object-contain"
              />
            </div>
            Airwaves OS
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setMobileMenuOpen(true)}
          >
            <Menu className="w-6 h-6" />
          </Button>
        </header>

        <RemoteSessionBanner />

        {/* Scrollable Area */}
        <div
          className={cn(
            "flex-1 overflow-y-auto overflow-x-hidden relative app-backdrop",
            location === "/map" || onSite
              ? "p-0"
              : location === "/apps"
                ? "p-4 lg:p-6"
                : "p-4 lg:p-8",
          )}
        >
          <div
            className={cn(
              "space-y-8 animate-in fade-in slide-in-from-bottom-2 duration-300",
              location === "/map" || onSite
                ? "h-full"
                : location === "/apps" || location === "/updates"
                  ? "h-full w-full max-w-none"
                  : "max-w-7xl mx-auto",
            )}
          >
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
