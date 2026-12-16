// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// "Shared locker" switch and "Shared with" list inside the locker window. Rendered only in
// plants that allow shared lockers, so the original plant never shows it.
import { useCallback, useEffect, useState } from "react";
import { Users, UserPlus, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NationalIdCell } from "@/components/NationalIdCell";
import { addLockerSharer, endLockerSharer, fetchLockerSharers, setLockerShared, type LockerSharer } from "@/lib/locker-sharers";
import { canAddSharer, canSwitchSharedOff, hasMainOccupant, sharedBadgeLabel } from "@/lib/shared-locker-rules";
import { formatBatchIntake } from "@/lib/locker-utils";
import type { Database } from "@/integrations/supabase/types";

type Locker = Database["public"]["Tables"]["lockers"]["Row"];

interface Props {
  locker: Locker;
  /** Admins switch sharing on or off; people who may edit lockers add and end sharers. */
  isAdmin: boolean;
  canEdit: boolean;
  /** Reports the saved shared flag and sharer count so the window keeps the person's unsaved edits. */
  onChanged: (fields: Pick<Locker, "is_shared" | "sharer_count">) => void;
}

const EMPTY_FORM = { name: "", badge: "", nationalId: "", workLocation: "" };

export function SharedLockerSection({ locker, isAdmin, canEdit, onChanged }: Props) {
  const [sharers, setSharers] = useState<LockerSharer[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [ending, setEnding] = useState<LockerSharer | null>(null);

  const load = useCallback(async () => {
    try { setSharers(await fetchLockerSharers(locker.id)); }
    catch (e) { setSharers([]); toast.error(e instanceof Error ? e.message : "Could not load sharers"); }
  }, [locker.id]);

  useEffect(() => {
    if (locker.is_shared) void load(); else setSharers([]);
  }, [locker.is_shared, load]);

  const active = (sharers ?? []).filter((s) => !s.ended_at);
  const past = (sharers ?? []).filter((s) => s.ended_at && s.ended_kind === "ended");
  // The list just read is the truth for the count; the locker row can be a moment behind.
  const live = { ...locker, sharer_count: sharers ? active.length : locker.sharer_count };
  const label = sharedBadgeLabel(live);

  const report = (l: Locker | null | undefined) => {
    if (l) onChanged({ is_shared: l.is_shared, sharer_count: l.sharer_count });
  };

  const toggle = async (next: boolean) => {
    setBusy(true);
    try {
      report(await setLockerShared(locker.id, next));
      toast.success(next ? `Locker ${locker.locker_number} is now a shared locker` : `Locker ${locker.locker_number} is no longer shared`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not change sharing");
    } finally { setBusy(false); }
  };

  const add = async () => {
    if (!form.name.trim() || !form.badge.trim()) { toast.error("Name and badge number are required"); return; }
    setBusy(true);
    try {
      const result = await addLockerSharer(locker.id, form);
      report(result.locker);
      toast.success(`${form.name.trim()} now shares locker ${locker.locker_number}`);
      setForm(EMPTY_FORM);
      setAdding(false);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add the sharer");
    } finally { setBusy(false); }
  };

  return (
    <div className="sm:col-span-2 rounded-md border p-3 space-y-3" data-testid="shared-locker-section">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <Label htmlFor="shared-locker-switch" className="flex items-center gap-2">
            <Users className="h-4 w-4" /> Shared locker
            {label && <Badge variant="secondary">{label}</Badge>}
          </Label>
          <p className="text-xs text-muted-foreground mt-1">
            Two people use this locker: the main occupant above plus one sharer.
          </p>
        </div>
        <Switch
          id="shared-locker-switch"
          checked={locker.is_shared}
          disabled={!isAdmin || busy || (locker.is_shared && !canSwitchSharedOff(live))}
          onCheckedChange={(v) => void toggle(v)}
        />
      </div>
      {locker.is_shared && !canSwitchSharedOff(live) && isAdmin && (
        <p className="text-xs text-muted-foreground">End sharing below before switching this off.</p>
      )}

      {locker.is_shared && (
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Shared with</div>
          {sharers === null ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : active.length === 0 ? (
            <p className="text-sm text-muted-foreground">No one is sharing this locker yet.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {active.map((s) => (
                <li key={s.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-2 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{s.employee_name}</div>
                    <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>Badge <span className="font-mono">{s.badge_number}</span></span>
                      <span className="inline-flex items-center gap-1">ID <NationalIdCell value={s.national_id} recordId={s.id} table="locker_sharers" /></span>
                      <span>Since {formatBatchIntake(s.added_at.slice(0, 10))}</span>
                      {s.work_location && <span>{s.work_location}</span>}
                    </div>
                  </div>
                  {canEdit && (
                    <Button size="sm" variant="outline" className="shrink-0" disabled={busy} onClick={() => setEnding(s)}>
                      <UserMinus className="h-4 w-4 mr-1" /> End sharing
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {canEdit && sharers !== null && canAddSharer(live) && !adding && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => setAdding(true)}>
              <UserPlus className="h-4 w-4 mr-1" /> Add sharer
            </Button>
          )}
          {canEdit && sharers !== null && active.length === 0 && !hasMainOccupant(locker) && (
            <p className="text-xs text-muted-foreground">Save the main occupant first; a sharer is added after that.</p>
          )}

          {adding && canAddSharer(live) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-md bg-muted/30 p-3">
              <div><Label htmlFor="sharer-name">Sharer name *</Label><Input id="sharer-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div><Label htmlFor="sharer-badge">Sharer badge number *</Label><Input id="sharer-badge" value={form.badge} onChange={(e) => setForm({ ...form, badge: e.target.value })} /></div>
              <div><Label htmlFor="sharer-nid">Sharer national ID</Label><Input id="sharer-nid" value={form.nationalId} autoComplete="off" onChange={(e) => setForm({ ...form, nationalId: e.target.value })} /></div>
              <div><Label htmlFor="sharer-work">Sharer work location</Label><Input id="sharer-work" value={form.workLocation} onChange={(e) => setForm({ ...form, workLocation: e.target.value })} /></div>
              <div className="sm:col-span-2 flex gap-2 justify-end">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => { setAdding(false); setForm(EMPTY_FORM); }}>Cancel</Button>
                <Button size="sm" disabled={busy} onClick={() => void add()}>{busy ? "Saving…" : "Save sharer"}</Button>
              </div>
            </div>
          )}

          {past.length > 0 && (
            <div className="text-xs text-muted-foreground">
              Previously shared with: {past.map((s) => `${s.employee_name} (${s.badge_number}) — ${s.ended_reason ?? "ended"}`).join("; ")}
            </div>
          )}
        </div>
      )}

      <EndSharingDialog
        target={ending ? { sharerId: ending.id, name: ending.employee_name, lockerNumber: locker.locker_number } : null}
        onClose={() => setEnding(null)}
        onEnded={(l) => { report(l); void load(); }}
      />
    </div>
  );
}

export type EndSharingTarget = { sharerId: string; name: string | null; lockerNumber: string };

/** Asks for the reason and ends sharing for one person; the main occupant is not touched. */
export function EndSharingDialog({ target, onClose, onEnded }: { target: EndSharingTarget | null; onClose: () => void; onEnded?: (locker: Locker | null) => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (target) setReason(""); }, [target]);

  const end = async () => {
    if (!target || !reason.trim()) return;
    setBusy(true);
    try {
      const result = await endLockerSharer(target.sharerId, reason);
      toast.success(`Sharing ended for ${target.name ?? "this person"}`);
      onEnded?.(result.locker ?? null);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not end sharing");
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={!!target} onOpenChange={(v) => { if (!v && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>End sharing</DialogTitle>
          <DialogDescription>
            Removes <span className="font-semibold">{target?.name}</span> from locker {target?.lockerNumber}. The main occupant stays, and this is recorded in the locker's history.
          </DialogDescription>
        </DialogHeader>
        <div>
          <Label htmlFor="end-sharing-reason">Reason *</Label>
          <Textarea id="end-sharing-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Resigned, moved to own locker" />
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button disabled={busy || !reason.trim()} onClick={() => void end()}>{busy ? "Saving…" : "End sharing"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
