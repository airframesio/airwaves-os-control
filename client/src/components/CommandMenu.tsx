import * as React from "react";
import {
  Calculator,
  Calendar,
  CreditCard,
  Settings,
  Smile,
  User,
  LayoutDashboard,
  Map,
  MessageSquareText,
  Monitor,
  AppWindow,
  Globe,
  Radio,
  Rss,
  Server,
  Search,
  Plane,
  Ship,
  Terminal,
  LogOut,
  Shield,
  Share2,
} from "lucide-react";
import { useLocation } from "wouter";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";

export function CommandMenu() {
  const [open, setOpen] = React.useState(false);
  const [location, setLocation] = useLocation();

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((open) => !open);
      }
    };

    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  const runCommand = (command: () => void) => {
    setOpen(false);
    command();
  };

  return (
    <>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="Type a command or search…" />
        <CommandList>
          <CommandEmpty>No results found.</CommandEmpty>
          <CommandGroup heading="Navigation">
            <CommandItem onSelect={() => runCommand(() => setLocation("/"))}>
              <LayoutDashboard className="mr-2 h-4 w-4" />
              <span>Dashboard</span>
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setLocation("/map"))}>
              <Map className="mr-2 h-4 w-4" />
              <span>Map & tracking</span>
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setLocation("/military"))}>
              <Shield className="mr-2 h-4 w-4" />
              <span>Military</span>
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setLocation("/messages"))}>
              <MessageSquareText className="mr-2 h-4 w-4" />
              <span>Live messages</span>
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setLocation("/apps"))}>
              <AppWindow className="mr-2 h-4 w-4" />
              <span>My apps</span>
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setLocation("/store"))}>
              <Globe className="mr-2 h-4 w-4" />
              <span>App catalog</span>
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setLocation("/monitor"))}>
              <Monitor className="mr-2 h-4 w-4" />
              <span>System monitor</span>
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setLocation("/devices"))}>
              <Radio className="mr-2 h-4 w-4" />
              <span>Devices</span>
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setLocation("/feeds"))}>
              <Rss className="mr-2 h-4 w-4" />
              <span>Feeds</span>
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setLocation("/feeds/adsb"))}>
              <Share2 className="mr-2 h-4 w-4" />
              <span>ADS-B networks</span>
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setLocation("/feeds/ais"))}>
              <Ship className="mr-2 h-4 w-4" />
              <span>AIS networks</span>
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setLocation("/systems"))}>
              <Server className="mr-2 h-4 w-4" />
              <span>Fleet</span>
            </CommandItem>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Quick actions">
            <CommandItem onSelect={() => runCommand(() => setLocation("/store"))}>
              <Search className="mr-2 h-4 w-4" />
              <span>Search catalog…</span>
            </CommandItem>
            <CommandItem onSelect={() => runCommand(() => setLocation("/settings"))}>
              <Settings className="mr-2 h-4 w-4" />
              <span>Settings</span>
              <CommandShortcut>⌘S</CommandShortcut>
            </CommandItem>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="System">
             <CommandItem onSelect={() => runCommand(() => setLocation("/settings"))}>
              <Terminal className="mr-2 h-4 w-4" />
              <span>View system logs</span>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}
