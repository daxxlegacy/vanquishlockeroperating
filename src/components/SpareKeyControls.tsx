// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Spare key counts for plants that track them: the Available/Total badge, the Take / Return /
// Set total buttons with their small dialogs, and the key history of one locker or the plant.
// Rendered only where the plant counts its keys, so the original plant never shows any of it.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { History, KeyRound, Undo2, Hash } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TablePagination } from "@/components/TablePagination";
import { availableOfTotal, canReturnKey, canTakeKey, keyCounts, parseKeyTotal, SPARE_KEY_TOTAL_MAX } from "@/lib/spare-key-qty";
import {
  fetchSpareKeyLog, returnSpareKey, setSpareKeyTotal, takeSpareKey, SPARE_LOG_PAGE_SIZE,
  type SpareKeyLogQuery, type SpareKeyLogRow,
} from "@/lib/spare-key-actions";
import { formatDateTime } from "@/lib/format-date";
import type { Database } from "@/integrations/supabase/types";

type Locker = Database["public"]["Tables"]["lockers"]["Row"];

/** "1/2" in green, amber when the last key is out, red at 0 available, "—" while the total is unknown. */
export function KeyAvailabilityBadge({ locker }: { locker: Locker }) {
  const c = keyCounts(locker);
  if (!c) return <span className="text-xs text-muted-foreground">N/A</span>;
  if (c.total == null) return <span className="text-muted-foreground" title="Total not set">—</span>;
  const tone = (c.available ?? 0) <= 0
    ? "border-destructive/40 bg-destructive/10 text-destructive"
    : c.taken > 0 ? "border-warning/40 bg-warning/10 text-warning" : "border-success/40 bg-success/10 text-success";
  return (
    <Badge variant="outline" className={`font-mono tabular-nums ${tone}`} title={`${c.available} of ${c.total} spare keys available`}>
      {availableOfTotal(locker)}
    </Badge>
  );
}

type ButtonsProps = {
  locker: Locker;
  isAdmin: boolean;
  busy?: boolean;
  onTake: (l: Locker) => void;
  onReturn: (l: Locker) => void;
  onSetTotal: (l: Locker) => void;
  onHistory: (l: Locker) => void;
};

/** The key actions of one locker. Nothing is shown for a numeric lock or to people who are not admins. */
export function SpareKeyButtons({ locker, isAdmin, busy, onTake, onReturn, onSetTotal, onHistory }: ButtonsProps) {
  if (!isAdmin || !keyCounts(locker)) return null;
  const n = locker.locker_number;
  return (
    <div className="flex items-center gap-1 flex-wrap" onClick={(e) => e.stopPropagation()}>
      {locker.spare_key_total != null && (
        <>
          <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busy || !canTakeKey(locker)} onClick={() => onTake(locker)} aria-label={`Take 1 key of ${n}`}>
            <KeyRound className="h-3.5 w-3.5 mr-1" /> Take 1 key
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busy || !canReturnKey(locker)} onClick={() => onReturn(locker)} aria-label={`Return 1 key of ${n}`}>
            <Undo2 className="h-3.5 w-3.5 mr-1" /> Return 1 key
          </Button>
        </>
      )}
      <Button type="button" size="sm" variant={locker.spare_key_total == null ? "default" : "ghost"} className="h-7 px-2 text-xs" disabled={busy} onClick={() => onSetTotal(locker)} aria-label={`Set total of ${n}`}>
        <Hash className="h-3.5 w-3.5 mr-1" /> Set total
      </Button>
      <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => onHistory(locker)} aria-label={`Key history of ${n}`}>
        <History className="h-3.5 w-3.5 mr-1" /> Key history
      </Button>
    </div>
  );
}

/** The dialogs and handlers behind the key buttons; `dialogs` goes once into the page. */
export function useSpareKeyActions(onChanged?: (locker: Locker) => void): {
  take: (l: Locker) => void; giveBack: (l: Locker) => void; setTotal: (l: Locker) => void; history: (l: Locker) => void;
  busyId: string | null; dialogs: ReactNode;
} {
  const [open, setOpen] = useState<{ kind: "take" | "total" | "history"; locker: Locker } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const act = async (locker: Locker, work: () => Promise<Locker>, done: (l: Locker) => string) => {
    setBusyId(locker.id);
    try {
      const saved = await work();
      onChanged?.(saved);
      toast.success(done(saved));
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The change could not be saved");
      return false;
    } finally {
      setBusyId(null);
    }
  };
  const left = (l: Locker) => `${availableOfTotal(l)} available`;

  return {
    take: (l) => setOpen({ kind: "take", locker: l }),
    setTotal: (l) => setOpen({ kind: "total", locker: l }),
    history: (l) => setOpen({ kind: "history", locker: l }),
    giveBack: (l) => { void act(l, () => returnSpareKey(l), (s) => `Returned 1 key of ${l.locker_number} · ${left(s)}`); },
    busyId,
    dialogs: (
      <>
        {open?.kind === "take" && (
          <TakeKeyDialog
            locker={open.locker}
            onClose={() => setOpen(null)}
            onSubmit={async (who) => {
              const l = open.locker;
              setOpen(null);
              await act(l, () => takeSpareKey(l, who), (s) => `Took 1 key of ${l.locker_number} · ${left(s)}`);
            }}
          />
        )}
        {open?.kind === "total" && (
          <SetTotalDialog
            locker={open.locker}
            onClose={() => setOpen(null)}
            onSubmit={async (total, note) => {
              const l = open.locker;
              setOpen(null);
              await act(l, () => setSpareKeyTotal(l, total, note), () => `Total keys of ${l.locker_number} set to ${total}`);
            }}
          />
        )}
        {open?.kind === "history" && <KeyHistoryDialog locker={open.locker} onClose={() => setOpen(null)} />}
      </>
    ),
  };
}

function TakeKeyDialog({ locker, onClose, onSubmit }: { locker: Locker; onClose: () => void; onSubmit: (who: { name: string; badge: string; note: string }) => void }) {
  const [name, setName] = useState("");
  const [badge, setBadge] = useState("");
  const [note, setNote] = useState("");
  const ok = !!name.trim() && !!badge.trim();
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display">Take 1 key · locker {locker.locker_number}</DialogTitle>
          <DialogDescription>{availableOfTotal(locker)} spare keys available. Record who is taking the key.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok) onSubmit({ name, badge, note }); }}>
          <div>
            <Label htmlFor="take-key-name">Name *</Label>
            <Input id="take-key-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus />
          </div>
          <div>
            <Label htmlFor="take-key-badge">Badge *</Label>
            <Input id="take-key-badge" value={badge} onChange={(e) => setBadge(e.target.value)} maxLength={40} className="font-mono" />
          </div>
          <div>
            <Label htmlFor="take-key-note">Note (optional)</Label>
            <Textarea id="take-key-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!ok}>Take 1 key</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SetTotalDialog({ locker, onClose, onSubmit }: { locker: Locker; onClose: () => void; onSubmit: (total: number, note: string) => void }) {
  const [value, setValue] = useState(locker.spare_key_total == null ? "" : String(locker.spare_key_total));
  const [note, setNote] = useState("");
  const total = parseKeyTotal(value);
  const tooLow = total != null && total < locker.spare_key_taken;
  const ok = total != null && !tooLow;
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display">Set total keys · locker {locker.locker_number}</DialogTitle>
          <DialogDescription>How many spare keys exist for this locker in total, including any that are taken now.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok && total != null) onSubmit(total, note); }}>
          <div>
            <Label htmlFor="set-key-total">Total keys *</Label>
            <Input id="set-key-total" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} className="font-mono w-28" autoFocus />
            {value.trim() !== "" && total == null && <p className="text-xs text-destructive mt-1">Enter a whole number from 0 to {SPARE_KEY_TOTAL_MAX}.</p>}
            {tooLow && <p className="text-xs text-destructive mt-1">{locker.spare_key_taken} key{locker.spare_key_taken === 1 ? " is" : "s are"} still taken; the total cannot be lower.</p>}
          </div>
          <div>
            <Label htmlFor="set-key-note">Note (optional)</Label>
            <Textarea id="set-key-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!ok}>Save total</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const ACTION_LABEL: Record<string, string> = { take: "Took", return: "Returned", set_total: "Set total", adjust: "Adjusted" };
const shown = (n: number | null) => (n == null ? "—" : String(n));

function describe(r: SpareKeyLogRow): string {
  if (r.action === "take" || r.action === "return") return `${ACTION_LABEL[r.action]} ${r.quantity} key${r.quantity === 1 ? "" : "s"}`;
  return `${ACTION_LABEL[r.action] ?? r.action}: ${shown(r.total_before)} → ${shown(r.total_after)}`;
}

/** Log rows as a table; the locker column is shown in the plant-wide log only. */
export function SpareKeyLogTable({ rows, showLocker }: { rows: SpareKeyLogRow[]; showLocker?: boolean }) {
  return (
    <div className="border rounded-md overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-semibold">When</th>
            {showLocker && <th className="px-3 py-2 font-semibold">Locker</th>}
            <th className="px-3 py-2 font-semibold">Action</th>
            <th className="px-3 py-2 font-semibold">Who took it</th>
            <th className="px-3 py-2 font-semibold">Available after</th>
            <th className="px-3 py-2 font-semibold">Note</th>
            <th className="px-3 py-2 font-semibold">Recorded by</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t align-top">
              <td className="px-3 py-1.5 whitespace-nowrap">{formatDateTime(r.changed_at)}</td>
              {showLocker && <td className="px-3 py-1.5 font-mono">{r.locker_number}</td>}
              <td className="px-3 py-1.5 whitespace-nowrap">{describe(r)}</td>
              <td className="px-3 py-1.5">{r.taken_by_name ? `${r.taken_by_name}${r.taken_by_badge ? ` (${r.taken_by_badge})` : ""}` : "—"}</td>
              <td className="px-3 py-1.5 font-mono tabular-nums">{r.total_after == null ? "—" : `${r.total_after - r.taken_after}/${r.total_after}`}</td>
              <td className="px-3 py-1.5 text-muted-foreground break-words max-w-[16rem]">{r.note ?? ""}</td>
              <td className="px-3 py-1.5 text-muted-foreground break-all">{r.changed_by_email ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function useSpareKeyLog(query: SpareKeyLogQuery) {
  const key = JSON.stringify(query);
  const [state, setState] = useState<{ rows: SpareKeyLogRow[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try { setState(await fetchSpareKeyLog(JSON.parse(key) as SpareKeyLogQuery)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : "The key history could not be read"); }
    finally { setLoading(false); }
  }, [key]);
  useEffect(() => { void load(); }, [load]);
  return { rows: state?.rows ?? null, total: state?.total ?? 0, error, loading };
}

function KeyHistoryDialog({ locker, onClose }: { locker: Locker; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const { rows, total, error, loading } = useSpareKeyLog({ lockerId: locker.id, page });
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-4xl w-[calc(100vw-2rem)] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display">Key history · locker {locker.locker_number}</DialogTitle>
          <DialogDescription>Who took or returned a spare key, when, and who recorded it. Newest first.</DialogDescription>
        </DialogHeader>
        {error ? <p className="text-sm text-destructive">{error}</p>
          : rows == null ? <p className="text-sm text-muted-foreground">Loading…</p>
          : rows.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="key-history-empty">No key activity recorded for this locker yet.</p>
          : (
            <div data-testid="key-history">
              <SpareKeyLogTable rows={rows} />
              {total > SPARE_LOG_PAGE_SIZE && <TablePagination page={page} pageSize={SPARE_LOG_PAGE_SIZE} total={total} loading={loading} onPageChange={setPage} label="entries" />}
            </div>
          )}
      </DialogContent>
    </Dialog>
  );
}

/** Plant-wide key log with filters by date, admin and locker. */
export function SpareKeyLogDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [admin, setAdmin] = useState("");
  const [lockerNumber, setLockerNumber] = useState("");
  const [applied, setApplied] = useState<Omit<SpareKeyLogQuery, "page">>({});
  const [page, setPage] = useState(1);
  if (!open) return null;
  const apply = () => {
    setApplied({ ...(from ? { from } : {}), ...(to ? { to } : {}), ...(admin.trim() ? { admin } : {}), ...(lockerNumber.trim() ? { lockerNumber } : {}) });
    setPage(1);
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-5xl w-[calc(100vw-2rem)] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display">Spare key log</DialogTitle>
          <DialogDescription>Every key taken, returned or total changed in this plant. Newest first.</DialogDescription>
        </DialogHeader>
        <form className="grid grid-cols-2 lg:grid-cols-5 gap-3 items-end" onSubmit={(e) => { e.preventDefault(); apply(); }}>
          <div><Label htmlFor="key-log-from">From</Label><Input id="key-log-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><Label htmlFor="key-log-to">To</Label><Input id="key-log-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div><Label htmlFor="key-log-admin">Recorded by</Label><Input id="key-log-admin" value={admin} onChange={(e) => setAdmin(e.target.value)} placeholder="admin email" /></div>
          <div><Label htmlFor="key-log-locker">Locker</Label><Input id="key-log-locker" value={lockerNumber} onChange={(e) => setLockerNumber(e.target.value)} placeholder="e.g. 100A" className="font-mono" /></div>
          <Button type="submit">Apply filters</Button>
        </form>
        <SpareKeyLogResults query={{ ...applied, page }} onPageChange={setPage} />
      </DialogContent>
    </Dialog>
  );
}

function SpareKeyLogResults({ query, onPageChange }: { query: SpareKeyLogQuery; onPageChange: (p: number) => void }) {
  const { rows, total, error, loading } = useSpareKeyLog(query);
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (rows == null) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (rows.length === 0) return <p className="text-sm text-muted-foreground" data-testid="key-log-empty">No key activity matches these filters.</p>;
  return (
    <div data-testid="key-log">
      <SpareKeyLogTable rows={rows} showLocker />
      <TablePagination page={query.page} pageSize={SPARE_LOG_PAGE_SIZE} total={total} loading={loading} onPageChange={onPageChange} label="entries" />
    </div>
  );
}
