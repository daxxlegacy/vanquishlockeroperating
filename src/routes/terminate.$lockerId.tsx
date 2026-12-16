// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { PlantGate } from "@/lib/plant-context";
import { AppHeader } from "@/components/AppHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { UserMinus, ArrowLeft, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { terminateLocker } from "@/lib/termination-actions";
import { SharedTerminationChoice, useActiveSharers } from "@/components/SharedTerminationChoice";
import { invalidateLockersCache } from "@/lib/lockers-cache";
import { LOCKER_STATUSES, STATUS_LABEL, defaultPostTerminationStatus } from "@/lib/locker-status";
import type { Database } from "@/integrations/supabase/types";
import { TerminationMetadataFields } from "@/components/TerminationMetadataFields";
import { suggestedType, validTerminationMetadata, type TerminationMetadata, type ReasonCode } from "@/lib/termination-reasons";

type Locker = Database["public"]["Tables"]["lockers"]["Row"];

export const Route = createFileRoute("/terminate/$lockerId")({
  head: () => ({
    meta: [
      { name: "robots", content: "noindex, nofollow" },
      { title: "Terminate user — LockerOps" },
      { name: "description", content: "Confirm termination of a locker user with date and reason." },
      { property: "og:title", content: "Terminate user — LockerOps" },
      { property: "og:description", content: "Confirm termination of a locker user with date and reason." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (<PlantGate><TerminatePage /></PlantGate>),
});

function TerminatePage() {
  const { lockerId } = useParams({ from: "/terminate/$lockerId" });
  const { user, role, loading } = useAuth();
  const navigate = useNavigate();
  const [locker, setLocker] = useState<Locker | null | undefined>(undefined);

  const initialDateStr = (() => {
    if (typeof window !== "undefined") {
      const param = new URLSearchParams(window.location.search).get("date");
      const m = param && /^\d{4}-\d{2}-\d{2}$/.test(param) ? param.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
      if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    }
    const today = new Date();
    return `${String(today.getDate()).padStart(2, "0")}/${String(today.getMonth() + 1).padStart(2, "0")}/${today.getFullYear()}`;
  })();
  const [date, setDate] = useState(initialDateStr);
  const [reason, setReason] = useState<ReasonCode | "">("");
  const [metadata, setMetadata] = useState<TerminationMetadata>({});
  const [newStatus, setNewStatus] = useState<Database["public"]["Enums"]["locker_status"]>(() => defaultPostTerminationStatus(null));
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  // Strict dd/mm/yyyy validation with descriptive errors.
  const dateError = (() => {
    if (!date.trim()) return "Termination date is required";
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(date.trim())) return "Format must be exactly dd/mm/yyyy (e.g. 05/05/2026)";
    const [dd, mm, yyyy] = date.trim().split("/").map((n) => parseInt(n, 10));
    if (mm < 1 || mm > 12) return `Month must be 01–12 (got ${String(mm).padStart(2, "0")})`;
    const daysInMonth = new Date(yyyy, mm, 0).getDate();
    if (dd < 1 || dd > daysInMonth) return `Day must be 01–${String(daysInMonth).padStart(2, "0")} for ${String(mm).padStart(2, "0")}/${yyyy}`;
    if (yyyy < 2000 || yyyy > 2100) return "Year must be between 2000 and 2100";
    const picked = new Date(yyyy, mm - 1, dd);
    const oneYearAhead = new Date(); oneYearAhead.setFullYear(oneYearAhead.getFullYear() + 1);
    if (picked > oneYearAhead) return "Date can't be more than 1 year in the future";
    return null;
  })();
  const iso = !dateError ? (() => {
    const [dd, mm, yyyy] = date.trim().split("/");
    return `${yyyy}-${mm}-${dd}`;
  })() : null;

  // Shared lockers only: the sharer takes over as main occupant when the main occupant leaves.
  const { sharers, loading: sharersLoading } = useActiveSharers(locker);
  const promote = sharers[0] ?? null;

  useEffect(() => { if (!loading && !user) navigate({ to: "/auth" }); }, [user, loading, navigate]);

  useEffect(() => {
    if (!user || !lockerId) return;
    supabase.from("lockers").select("*").eq("id", lockerId).maybeSingle().then(({ data }) => setLocker(data));
  }, [user, lockerId]);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const code = p.get("reason");
    if (code && ["RESIGN","AWOL","RTV","OTHER"].includes(code)) {
      setReason(code as ReasonCode);
      const type=p.get("type");
      setMetadata({reason_code:code as ReasonCode,termination_type:type==="Voluntary"||type==="Involuntary"?type:suggestedType(code),reason_category:p.get("category")});
    }
  }, []);

  useEffect(() => {
    if (!user || !window.opener) return;
    const receive=(event:MessageEvent)=>{
      if (event.origin!==window.location.origin || event.source!==window.opener || event.data?.type!=="termination-metadata" || event.data?.lockerId!==lockerId) return;
      const meta=event.data.metadata as TerminationMetadata;
      if (!meta || !meta.reason_code || !["RESIGN","AWOL","RTV","OTHER"].includes(meta.reason_code)) return;
      setReason(meta.reason_code);
      setMetadata({...meta,reason_detail:role==="admin"?meta.reason_detail:null});
    };
    window.addEventListener("message",receive);
    window.opener.postMessage({type:"termination-metadata-request",lockerId},window.location.origin);
    return ()=>window.removeEventListener("message",receive);
  },[user,role,lockerId]);

  if (loading || !user || locker === undefined) {
    return <div className="min-h-screen"><AppHeader /><main className="max-w-2xl mx-auto px-4 sm:px-6 py-8"><Skeleton className="h-96" /></main></div>;
  }

  if (!locker) {
    return (
      <div className="min-h-screen bg-background">
        <AppHeader />
        <main className="max-w-2xl mx-auto px-4 sm:px-6 py-8">
          <Card className="p-8 text-center">
            <AlertCircle className="h-10 w-10 mx-auto text-destructive mb-3" />
            <h1 className="font-display text-xl font-bold">Locker not found</h1>
            <p className="text-muted-foreground text-sm mt-2">It may have been deleted.</p>
          </Card>
        </main>
      </div>
    );
  }

  const isAdmin = role === "admin";
  const canSubmit = !dateError && !busy && !!locker.employee_name && confirmText.trim() === locker.locker_number && isAdmin && !sharersLoading && !!reason && validTerminationMetadata(metadata);

  const handleTerminate = async () => {
    if (!canSubmit || !iso || !reason) return;
    setBusy(true);
    try {
      await terminateLocker(locker, iso, reason === "OTHER" ? "OTHERS" : reason, newStatus, metadata, promote?.id);
      invalidateLockersCache();
      toast.success(promote
        ? `Terminated ${locker.employee_name}; ${promote.employee_name} is now the main occupant of ${locker.locker_number}`
        : `Terminated ${locker.employee_name} from ${locker.locker_number}`);
      setDone(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Termination failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-8">
        <Button variant="ghost" size="sm" onClick={() => window.close()} className="mb-3">
          <ArrowLeft className="h-4 w-4 mr-1" /> Close tab
        </Button>

        <Card className="p-6">
          <div className="flex items-center gap-3 mb-1">
            <UserMinus className="h-6 w-6 text-warning" />
            <h1 className="font-display text-2xl font-bold">Terminate user</h1>
          </div>
          <p className="text-sm text-muted-foreground mb-4">
            Review the details below, then confirm to release the user from this locker. The action is logged in the audit log.
          </p>

          <div className="grid grid-cols-2 gap-4 rounded-md border p-4 bg-muted/30 mb-4">
            <Detail label="Locker #" value={locker.locker_number} mono />
            <Detail label="Location" value={locker.location} />
            <Detail label="Status">
              <Badge variant="outline">{locker.status}</Badge>
            </Detail>
            <Detail label="Employee" value={locker.employee_name ?? "—"} />
            <Detail label="Badge" value={locker.badge_number ?? "—"} mono />
          </div>

          {!locker.employee_name ? (
            <Card className="p-4 bg-muted/40 text-sm text-muted-foreground text-center">
              This locker has no assigned user — nothing to terminate.
            </Card>
          ) : done ? (
            <Card className="p-6 text-center bg-success/10 border-success">
              <div className="font-display text-lg font-bold text-success">User terminated</div>
              <p className="text-sm text-muted-foreground mt-1">Recorded in the termination log and audit trail.</p>
              <Button className="mt-4" onClick={() => window.close()}>Close tab</Button>
            </Card>
          ) : (
            <div className="space-y-4">
              <div>
                <Label htmlFor="td">Termination date (dd/mm/yyyy) *</Label>
                <Input
                  id="td"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className={`font-mono ${dateError ? "border-destructive focus-visible:ring-destructive" : ""}`}
                  placeholder="16/01/2026"
                  inputMode="numeric"
                  maxLength={10}
                  aria-invalid={!!dateError}
                />
                {dateError ? (
                  <p className="text-xs text-destructive mt-1 flex items-center gap-1"><AlertCircle className="h-3 w-3" />{dateError}</p>
                ) : (
                  <p className="text-xs text-muted-foreground mt-1">Looks good — will save as {iso}.</p>
                )}
              </div>
              {promote && <SharedTerminationChoice sharer={promote} lockerNumber={locker.locker_number} />}
              <div className={promote ? "hidden" : undefined}>
                <Label htmlFor="ts">Locker status after termination *</Label>
                <Select value={newStatus} onValueChange={(v) => setNewStatus(v as Database["public"]["Enums"]["locker_status"])}>
                  <SelectTrigger id="ts"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {LOCKER_STATUSES.filter((s) => s !== "active").map((s) => (
                      <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground mt-1">Choose what happens to the locker after the user is released.</p>
              </div>
              <div>
                <Label htmlFor="tr">Reason *</Label>
                <Select value={reason} onValueChange={(v) => { setReason(v as ReasonCode); setMetadata(prev=>({...prev,reason_code:v as ReasonCode,termination_type:suggestedType(v),reason_detail:null})); }}>
                  <SelectTrigger id="tr"><SelectValue placeholder="Select a reason" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="AWOL">AWOL (Absence Without Leave)</SelectItem>
                    <SelectItem value="RESIGN">RESIGN</SelectItem>
                    <SelectItem value="RTV">RTV (Return to Vendor)</SelectItem>
                    <SelectItem value="OTHER">OTHERS</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <TerminationMetadataFields id="termination" value={metadata} onChange={setMetadata} />
              <div>
                <Label htmlFor="tc">Type the locker number <span className="font-mono font-semibold">{locker.locker_number}</span> to confirm *</Label>
                <Input id="tc" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} className="font-mono" />
              </div>

              {!isAdmin && <p className="text-xs text-destructive">Only admins can terminate users.</p>}

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => window.close()} disabled={busy}>Cancel</Button>
                <Button
                  onClick={handleTerminate}
                  disabled={!canSubmit}
                  className="bg-warning text-warning-foreground hover:bg-warning/90"
                >
                  <UserMinus className="h-4 w-4 mr-1" />
                  {busy ? "Saving…" : "Confirm termination"}
                </Button>
              </div>
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}

function Detail({ label, value, mono, children }: { label: string; value?: string; mono?: boolean; children?: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`text-sm mt-0.5 ${mono ? "font-mono font-semibold" : "font-medium"}`}>
        {children ?? value}
      </div>
    </div>
  );
}
