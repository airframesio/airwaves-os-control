import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckCircle2, ExternalLink, KeyRound, Loader2, LogOut } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { airframesApi, type AirframesSigninStart } from "@/lib/api";

/** Device sign-in (RFC 8628). Signing in also links the device to the account. */
export default function AirframesAccountCard({ description }: { description?: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const account = useQuery({
    queryKey: ["airframes", "account"],
    queryFn: airframesApi.account,
    staleTime: 30_000,
    retry: 1,
  });
  const [code, setCode] = useState<AirframesSigninStart | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const r = await airframesApi.pollSignin();
        if (cancelled) return;
        if (r.status === "pending") {
          timer.current = window.setTimeout(tick, code.interval * 1000);
          return;
        }
        setCode(null);
        qc.invalidateQueries({ queryKey: ["airframes"] });
        if (r.status === "signed_in") {
          toast({ title: "Signed in to Airframes", description: r.username ? `As ${r.username}.` : undefined });
        } else if (r.status === "denied") {
          toast({ title: "Sign-in declined", variant: "destructive" });
        } else if (r.status === "expired") {
          toast({ title: "The code expired", description: "Start the sign-in again.", variant: "destructive" });
        }
      } catch (e) {
        if (cancelled) return;
        setCode(null);
        toast({ title: "Sign-in failed", description: String((e as Error).message), variant: "destructive" });
      }
    };
    timer.current = window.setTimeout(tick, code.interval * 1000);
    return () => {
      cancelled = true;
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [code, qc, toast]);

  const start = useMutation({
    mutationFn: airframesApi.startSignin,
    onSuccess: (c) => setCode(c),
    onError: (e: Error) =>
      toast({ title: "Couldn't start sign-in", description: e.message, variant: "destructive" }),
  });
  const signOut = useMutation({
    mutationFn: airframesApi.signOut,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["airframes"] }),
  });

  const signedIn = account.data?.signed_in;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound className="h-4 w-4" /> Airframes account
        </CardTitle>
        <CardDescription>
          {description ??
            "Optional. Sign this device in once to link it to your Airframes account. It lets xng feed ATC audio under your account; message feeds only need the station ID."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {code ? (
          <div className="rounded-lg border bg-muted/40 p-4 space-y-3" data-testid="signin-code">
            <p className="text-sm text-muted-foreground">
              Open the link on any phone or computer, sign in to Airframes, and enter this code:
            </p>
            <div className="font-mono text-3xl tracking-[0.3em] font-semibold">{code.user_code}</div>
            <div className="flex flex-wrap items-center gap-3">
              <Button asChild size="sm">
                <a href={code.verification_uri_complete ?? code.verification_uri} target="_blank" rel="noreferrer">
                  Open {new URL(code.verification_uri).host}
                  <ExternalLink className="ml-2 h-3.5 w-3.5" />
                </a>
              </Button>
              <span className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Waiting for approval…
              </span>
              <Button variant="ghost" size="sm" onClick={() => setCode(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : signedIn ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-sm">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              <span>
                Signed in{account.data?.username ? <> as <span className="font-medium">{account.data.username}</span></> : null}
              </span>
            </div>
            <Button variant="outline" size="sm" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
              <LogOut className="mr-2 h-3.5 w-3.5" /> Sign out and unlink
            </Button>
          </div>
        ) : (
          <Button onClick={() => start.mutate()} disabled={start.isPending || account.isError}>
            {start.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
            Sign in to Airframes
          </Button>
        )}
        {account.isError && (
          <p className="text-sm text-muted-foreground">Connect to the device's manager to sign in.</p>
        )}
      </CardContent>
    </Card>
  );
}
