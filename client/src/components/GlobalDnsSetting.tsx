import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, ExternalLink, Globe, RefreshCw } from "lucide-react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { ApiError, globalDnsApi, isNotFound, type GlobalDnsSettings, type GlobalDnsStatus } from "@/lib/api";

const queryKey = ["airframes", "dns"] as const;

export function validDnsLabel(label: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) && !label.startsWith("xn--") && !/^\d+$/.test(label);
}

function dnsError(error: Error) {
  if (isNotFound(error)) return "Update Airwaves OS to use global DNS.";
  if (error instanceof ApiError) {
    if (error.status === 403) return "Open Settings on the local network to manage global DNS.";
    if (error.status === 409) return "That name is taken. Try another feeder name or change the selected domains.";
    return error.message;
  }
  return "Could not reach the device. Check your connection and try again.";
}

function NameActions({ name }: { name: string }) {
  const { toast } = useToast();
  const port = typeof window !== "undefined" && window.location.protocol === "http:" ? window.location.port : "";
  const href = `http://${name}${port ? `:${port}` : ""}/`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(name);
      toast({ title: "Name copied", description: name });
    } catch {
      // The browser may block clipboard access over plain HTTP on the LAN.
      window.prompt("Copy this DNS name", name);
    }
  }

  return (
    <div className="flex shrink-0">
      <Button type="button" variant="ghost" size="icon" aria-label={`Copy ${name}`} title="Copy name" onClick={copy}>
        <Copy />
      </Button>
      <Button asChild variant="ghost" size="icon">
        <a href={href} target="_blank" rel="noreferrer" aria-label={`Open ${name}`} title="Open on this network">
          <ExternalLink />
        </a>
      </Button>
    </div>
  );
}

function DnsEditor({ dns }: { dns: GlobalDnsStatus }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<GlobalDnsSettings | null>(null);
  const save = useMutation({
    mutationFn: (settings: GlobalDnsSettings | null) => (settings ? globalDnsApi.save(settings) : globalDnsApi.disable()),
    onSuccess: async (next) => {
      await qc.cancelQueries({ queryKey });
      qc.setQueryData(queryKey, next);
      setDraft(null);
    },
  });

  // Keep an in-progress edit intact during polling. Only submit domains the
  // service still offers, and never add new ones to a previous selection.
  const label = draft?.label ?? dns.label ?? "";
  const selected = dns.domains.filter((d) => (draft?.domains ?? dns.selected).includes(d));
  const all = selected.length === dns.domains.length;
  const valid = validDnsLabel(label);
  const changed =
    label !== dns.label || selected.length !== dns.selected.length || selected.some((d) => !dns.selected.includes(d));
  const retry = dns.status === "error" || dns.status === "expired";
  const available = dns.available && dns.domains.length > 0;
  const removing = dns.status === "pending" && !dns.selected.length;
  const ready = available && valid && selected.length > 0 && (changed || retry) && !save.isPending && !removing;

  function edit(next: GlobalDnsSettings | null) {
    save.reset();
    setDraft(next);
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) save.mutate({ label, domains: selected });
      }}
    >
      {dns.status !== "disabled" && (
        <div role="status" className={retry ? "text-amber-500" : "text-muted-foreground"}>
          {dns.status === "active" && (
            <span>
              Published address <code className="text-foreground">{dns.address}</code>.
              If your network filters private DNS answers, use the IP address or your device’s .local name.
            </span>
          )}
          {dns.status === "pending" && (removing ? "Removing names…" : "Updating DNS records…")}
          {dns.status === "expired" && "The address expired. Your names are reserved and will update automatically when the feeder reconnects to a private network."}
          {dns.status === "error" && (dns.error || "Airframes could not update these names. Try again.")}
        </div>
      )}
      {!available ? (
        <p>Global DNS is unavailable. Airframes can queue removal until service returns.</p>
      ) : (
        <fieldset disabled={save.isPending || removing} className="grid min-w-0 gap-4">
          <div className="grid gap-2">
            <Label htmlFor="dns-label">Feeder name</Label>
            <Input
              id="dns-label"
              value={label}
              placeholder="rooftop"
              className="font-mono"
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
              aria-invalid={!!label && !valid}
              aria-describedby="dns-hint"
              onChange={(e) => edit({ label: e.target.value.toLowerCase(), domains: selected })}
            />
            <p id="dns-hint" className={label && !valid ? "text-amber-500" : "text-muted-foreground"}>
              {label && !valid
                ? "Use 1–63 letters, numbers or internal hyphens. Avoid numbers alone and the xn-- prefix."
                : "Pick a public name without personal information. Your device hostname stays the same."}
            </p>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">Domains</span>
              <Button
                type="button"
                variant="link"
                size="sm"
                className="px-0"
                onClick={() => edit({ label, domains: all ? [] : dns.domains })}
              >
                {all ? "Clear selection" : "Select all"}
              </Button>
            </div>
            <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
              {dns.domains.map((domain) => {
                const checked = selected.includes(domain);
                const name = `${label}.${domain}`;
                const active =
                  dns.status === "active" && checked && valid && label === dns.label && dns.selected.includes(domain);
                return (
                  <li key={domain} className="flex items-center gap-2 px-3">
                    <Checkbox
                      id={`dns-${domain}`}
                      checked={checked}
                      disabled={save.isPending || removing}
                      aria-label={domain}
                      onCheckedChange={(on) =>
                        edit({
                          label,
                          domains: on ? [...selected, domain] : selected.filter((d) => d !== domain),
                        })
                      }
                    />
                    <Label htmlFor={`dns-${domain}`} className="min-w-0 flex-1 cursor-pointer break-all py-4 font-mono leading-5">
                      <span className={valid ? "text-primary" : "text-muted-foreground"}>{valid ? label : "rooftop"}</span>.
                      {domain}
                    </Label>
                    {active && <NameActions name={name} />}
                  </li>
                );
              })}
            </ul>
            {draft && !selected.length && (
              <p className="mt-2 text-muted-foreground">
                Choose at least one domain to publish a name.
                {dns.selected.length ? " To remove all names, turn off global DNS." : ""}
              </p>
            )}
          </div>
        </fieldset>
      )}
      {available && (
        <p className="text-muted-foreground">
          Anyone can look up the names you publish and see this feeder’s private IPv4 address. This opens no ports and gives no
          remote access.
        </p>
      )}
      {save.error && (
        <p role="alert" className="text-amber-500">
          {dnsError(save.error)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {available && (
          <Button type="submit" disabled={!ready}>
            {save.isPending ? "Saving…" : dns.selected.length ? "Save changes" : "Publish names"}
          </Button>
        )}
        {draft && (
          <Button type="button" variant="ghost" disabled={save.isPending} onClick={() => edit(null)}>
            Cancel
          </Button>
        )}
        {dns.selected.length > 0 && (
          <Button
            type="button"
            variant="outline"
            className="sm:ml-auto"
            disabled={save.isPending}
            onClick={() => {
              if (window.confirm("Turn off global DNS and remove all published names for this feeder?")) save.mutate(null);
            }}
          >
            Turn off global DNS
          </Button>
        )}
      </div>
    </form>
  );
}

export default function GlobalDnsSetting({ apiAvailable }: { apiAvailable: boolean }) {
  const query = useQuery({
    queryKey,
    queryFn: globalDnsApi.get,
    enabled: apiAvailable,
    staleTime: 0,
    retry: false,
    refetchInterval: (q) => {
      const status = q.state.data?.status;
      if (status === "pending") return 10_000;
      return status && status !== "disabled" ? 60_000 : false;
    },
  });
  const dns = query.data;
  useEffect(() => {
    if (window.location.hash === "#global-dns") {
      document.getElementById("global-dns")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  return (
    <Card id="global-dns" className="min-w-0 scroll-mt-4 bg-card/50 backdrop-blur-sm border-border/50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Globe className="h-5 w-5 text-primary" /> Global DNS
          {apiAvailable && dns?.linked && !query.isError && dns.available && (
            <Badge variant="outline" className="ml-auto capitalize">
              {dns.status === "disabled" ? "Off" : dns.status}
            </Badge>
          )}
        </CardTitle>
        <CardDescription>
          Open this feeder by name on your local network, even when its IP address changes. Choose one or more domains.
        </CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        {!apiAvailable ? (
          <p>Connect to the device to manage global DNS.</p>
        ) : query.isError ? (
          <div className="flex flex-wrap items-center gap-2">
            <span role="alert">{dnsError(query.error)}</span>
            <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => query.refetch()}>
              <RefreshCw /> Try again
            </Button>
          </div>
        ) : !dns ? (
          <p>Checking DNS settings…</p>
        ) : !dns.linked ? (
          <p>
            <Link href="/account" className="text-primary hover:underline">
              Link your Airframes account
            </Link>{" "}
            to set up global DNS.
          </p>
        ) : dns.status === "disabled" && (!dns.available || !dns.domains.length) ? (
          <p>{dns.error || "Global DNS is unavailable right now."}</p>
        ) : (
          <DnsEditor dns={dns} />
        )}
      </CardContent>
    </Card>
  );
}
