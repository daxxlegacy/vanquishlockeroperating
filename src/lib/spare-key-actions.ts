// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Take / return / set total for spare keys. Each action shows its result at once and is
// confirmed by the server, which locks the locker, enforces the limits and writes the log.
import { supabase } from "@/integrations/supabase/client";
import { patchLockersInCache } from "@/lib/lockers-cache";
import { statusForCounts } from "@/lib/spare-key-qty";
import type { Database } from "@/integrations/supabase/types";

type Locker = Database["public"]["Tables"]["lockers"]["Row"];
type KeyStatus = Database["public"]["Enums"]["key_status"];
export type SpareKeyLogRow = Database["public"]["Tables"]["spare_key_log"]["Row"];

const pending = new Map<string, number>();
/** True while an action on this locker is waiting for the server; list refreshes keep the shown counts. */
export function isSpareKeyActionPending(id: string): boolean {
  return (pending.get(id) ?? 0) > 0;
}

type Result = { changed?: boolean; locker?: Locker | null };

async function run(locker: Locker, next: { total: number | null; taken: number }, call: () => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Locker> {
  const optimistic: Locker = {
    ...locker,
    spare_key_total: next.total,
    spare_key_taken: next.taken,
    spare_key_status: statusForCounts(locker.spare_key_status, next.total, next.taken) as KeyStatus | null,
  };
  pending.set(locker.id, (pending.get(locker.id) ?? 0) + 1);
  patchLockersInCache([optimistic]);
  let failure: string | null = null;
  let saved: Locker | null = null;
  try {
    const { data, error } = await call();
    if (error) failure = error.message;
    else saved = ((data ?? {}) as Result).locker ?? null;
  } catch (e) {
    failure = e instanceof Error ? e.message : "The change could not be saved";
  }
  pending.set(locker.id, Math.max(0, (pending.get(locker.id) ?? 1) - 1));
  if (failure) {
    patchLockersInCache([locker]);
    throw new Error(failure);
  }
  // Only the key fields come back into the cache: the masked row never replaces a full national ID.
  const final: Locker = saved
    ? { ...locker, spare_key_total: saved.spare_key_total, spare_key_taken: saved.spare_key_taken, spare_key_status: saved.spare_key_status, updated_at: saved.updated_at }
    : optimistic;
  patchLockersInCache([final]);
  return final;
}

export function takeSpareKey(locker: Locker, who: { name: string; badge: string; note?: string }): Promise<Locker> {
  return run(locker, { total: locker.spare_key_total, taken: locker.spare_key_taken + 1 }, () =>
    supabase.rpc("spare_key_take", { _locker_id: locker.id, _qty: 1, _name: who.name.trim(), _badge: who.badge.trim(), ...(who.note?.trim() ? { _note: who.note.trim() } : {}) }));
}

export function returnSpareKey(locker: Locker, note?: string): Promise<Locker> {
  return run(locker, { total: locker.spare_key_total, taken: Math.max(0, locker.spare_key_taken - 1) }, () =>
    supabase.rpc("spare_key_return", { _locker_id: locker.id, _qty: 1, ...(note?.trim() ? { _note: note.trim() } : {}) }));
}

export function setSpareKeyTotal(locker: Locker, total: number, note?: string): Promise<Locker> {
  return run(locker, { total, taken: locker.spare_key_taken }, () =>
    supabase.rpc("spare_key_set_total", { _locker_id: locker.id, _total: total, ...(note?.trim() ? { _note: note.trim() } : {}) }));
}

export type BulkTotalResult = { updated: number; skipped: { id?: string; locker_number?: string; reason: string }[] };

/** Saves many totals; lockers the server refuses come back in `skipped` with the reason. */
export async function bulkSetSpareKeyTotals(changes: { locker: Locker; total: number }[], note?: string): Promise<BulkTotalResult> {
  const CHUNK = 1000;
  const out: BulkTotalResult = { updated: 0, skipped: [] };
  const byId = new Map(changes.map((c) => [c.locker.id, c.locker]));
  for (let i = 0; i < changes.length; i += CHUNK) {
    const batch = changes.slice(i, i + CHUNK);
    const { data, error } = await supabase.rpc("spare_key_bulk_set_total", {
      _changes: batch.map((c) => ({ id: c.locker.id, total: c.total })),
      ...(note?.trim() ? { _note: note.trim() } : {}),
    });
    if (error) throw new Error(error.message);
    const res = (data ?? {}) as { updated?: number; skipped?: BulkTotalResult["skipped"]; lockers?: Locker[] };
    out.updated += res.updated ?? 0;
    out.skipped.push(...(res.skipped ?? []));
    const patched = (res.lockers ?? []).flatMap((saved) => {
      const before = byId.get(saved.id);
      return before ? [{ ...before, spare_key_total: saved.spare_key_total, spare_key_taken: saved.spare_key_taken, spare_key_status: saved.spare_key_status, updated_at: saved.updated_at }] : [];
    });
    if (patched.length) patchLockersInCache(patched);
  }
  return out;
}

export const SPARE_LOG_PAGE_SIZE = 25;
export type SpareKeyLogQuery = { lockerId?: string; lockerNumber?: string; admin?: string; from?: string; to?: string; page: number };

/** Reads the spare key log, newest first. Only admins receive rows. */
export async function fetchSpareKeyLog(q: SpareKeyLogQuery): Promise<{ rows: SpareKeyLogRow[]; total: number }> {
  const like = (v: string) => `%${v.trim().replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  let query = supabase.from("spare_key_log").select("*", { count: "exact" });
  if (q.lockerId) query = query.eq("locker_id", q.lockerId);
  if (q.lockerNumber?.trim()) query = query.ilike("locker_number", like(q.lockerNumber));
  if (q.admin?.trim()) query = query.ilike("changed_by_email", like(q.admin));
  if (q.from) query = query.gte("changed_at", new Date(`${q.from}T00:00:00`).toISOString());
  if (q.to) query = query.lte("changed_at", new Date(`${q.to}T23:59:59.999`).toISOString());
  const start = Math.max(0, (q.page - 1) * SPARE_LOG_PAGE_SIZE);
  const { data, error, count } = await query.order("changed_at", { ascending: false }).order("id").range(start, start + SPARE_LOG_PAGE_SIZE - 1);
  if (error) throw new Error(error.message);
  return { rows: data ?? [], total: count ?? 0 };
}
