// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Server-side paginated access to the Spare Keys listing.
// Numeric / numerical (combination) locks have no spare key and are excluded
// inside the database function, together with the four status counts and the
// location list, so the browser never scans the full table.
import { lockerSearchText, NATIONGATE_CATEGORY } from "@/lib/locker-number-format";
import { plantCategories } from "@/lib/plant-categories";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { subscribeRowsChanged } from "@/lib/row-events";
import { subscribeLockerPatches } from "@/lib/lockers-cache";
import { isSpareKeyActionPending } from "@/lib/spare-key-actions";
import { isCombinationLock } from "@/lib/combination-lock";
import type { Locker } from "@/lib/lockers-page";

export const SPARE_PAGE_SIZE = 100;

export type SpareKeysQuery = {
  page: number;
  search: string;
  spareFilter: string;
  locFilter: string;
  /** Stored category; only plants with stored categories set it. */
  categoryFilter?: string;
  /** Only lockers with 0 keys available; only plants that count spare keys set it. */
  outOfKeys?: boolean;
};

/** Key totals of the plant's lockers that have a spare key; null where keys are not counted. */
export type SpareKeyTotals = { total: number; taken: number; available: number; outOfKeys: number; unknownTotal: number };

export type SpareKeysPageResult = {
  rows: Locker[];
  total: number;
  eligibleTotal: number;
  counts: Record<string, number>;
  locations: string[];
  keys: SpareKeyTotals | null;
};

function args(q: SpareKeysQuery, limit: number, offset: number) {
  return {
    _search: lockerSearchText(q.search, plantCategories().some((c) => c.code === NATIONGATE_CATEGORY)),
    _spare: q.spareFilter,
    _location: q.locFilter,
    _limit: limit,
    _offset: offset,
    ...(q.categoryFilter && q.categoryFilter !== "all" ? { _category: q.categoryFilter } : {}),
    ...(q.outOfKeys ? { _out_of_keys: true } : {}),
  };
}

function parse(data: unknown): SpareKeysPageResult {
  const r = (data ?? {}) as {
    rows?: Locker[]; total?: number; eligible_total?: number;
    counts?: Record<string, number>; locations?: string[];
    keys?: { total?: number; taken?: number; available?: number; out_of_keys?: number; unknown_total?: number } | null;
  };
  return {
    rows: r.rows ?? [],
    total: r.total ?? 0,
    eligibleTotal: r.eligible_total ?? 0,
    counts: r.counts ?? {},
    locations: r.locations ?? [],
    keys: r.keys ? { total: r.keys.total ?? 0, taken: r.keys.taken ?? 0, available: r.keys.available ?? 0, outOfKeys: r.keys.out_of_keys ?? 0, unknownTotal: r.keys.unknown_total ?? 0 } : null,
  };
}

const outOf = (l: Locker) => l.spare_key_total != null && l.spare_key_total - l.spare_key_taken <= 0;

/** Shows a key action at once: swaps the changed lockers into the page and moves the totals with them. */
function applyPatches(current: SpareKeysPageResult, patched: Locker[]): SpareKeysPageResult {
  const byId = new Map(patched.map((r) => [r.id, r]));
  let keys = current.keys;
  let touched = false;
  const rows = current.rows.map((row) => {
    const next = byId.get(row.id);
    if (!next || isCombinationLock(row.key_lock)) return row;
    if (next.spare_key_total === row.spare_key_total && next.spare_key_taken === row.spare_key_taken && next.spare_key_status === row.spare_key_status) return row;
    touched = true;
    if (keys) {
      const dTotal = (next.spare_key_total ?? 0) - (row.spare_key_total ?? 0);
      const dTaken = next.spare_key_taken - row.spare_key_taken;
      keys = {
        total: keys.total + dTotal,
        taken: keys.taken + dTaken,
        available: keys.available + dTotal - dTaken,
        outOfKeys: keys.outOfKeys + (outOf(next) ? 1 : 0) - (outOf(row) ? 1 : 0),
        unknownTotal: keys.unknownTotal + (next.spare_key_total == null ? 1 : 0) - (row.spare_key_total == null ? 1 : 0),
      };
    }
    return { ...row, spare_key_total: next.spare_key_total, spare_key_taken: next.spare_key_taken, spare_key_status: next.spare_key_status };
  });
  return touched ? { ...current, rows, keys } : current;
}

export async function fetchSpareKeysPage(q: SpareKeysQuery, pageSize = SPARE_PAGE_SIZE): Promise<SpareKeysPageResult> {
  const offset = Math.max(0, (q.page - 1) * pageSize);
  const { data, error } = await supabase.rpc("search_spare_keys", args(q, pageSize, offset));
  if (error) throw new Error(error.message);
  return parse(data);
}

/** Stream all matching spare-key rows in chunks, for the Excel export. */
export async function fetchAllMatchingSpareKeys(q: SpareKeysQuery): Promise<Locker[]> {
  const CHUNK = 1000;
  const out: Locker[] = [];
  let total = Infinity;
  for (let offset = 0; offset < total; offset += CHUNK) {
    const { data, error } = await supabase.rpc("search_spare_keys", args(q, CHUNK, offset));
    if (error) throw new Error(error.message);
    const res = parse(data);
    total = res.total;
    out.push(...res.rows);
    if (res.rows.length < CHUNK) break;
  }
  return out;
}

export function useSpareKeysPage(q: SpareKeysQuery, pageSize = SPARE_PAGE_SIZE) {
  const key = JSON.stringify({ ...q, pageSize });
  const [result, setResult] = useState<SpareKeysPageResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef(0);
  const rowsRef = useRef<Locker[]>([]);
  rowsRef.current = result?.rows ?? [];

  const load = useCallback(async (showSpinner: boolean) => {
    const id = ++reqId.current;
    if (showSpinner) setLoading(true);
    try {
      const res = await fetchSpareKeysPage(q, pageSize);
      if (id !== reqId.current) return;
      // A locker whose key action is still being saved keeps the counts already on screen.
      const shown = new Map(rowsRef.current.map((r) => [r.id, r]));
      const held = res.rows.flatMap((r) => { const s = shown.get(r.id); return s && isSpareKeyActionPending(r.id) ? [s] : []; });
      setResult(held.length ? applyPatches(res, held) : res);
      setError(null);
    } catch (e) {
      if (id !== reqId.current) return;
      setError(e instanceof Error ? e.message : "Failed to load spare keys");
    } finally {
      if (id === reqId.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, pageSize]);

  useEffect(() => { void load(true); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [key]);

  useEffect(() => {
    const channel = supabase
      .channel(`spare-keys-page-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "lockers" }, (payload) => {
        const id = (payload.new as { id?: string })?.id ?? (payload.old as { id?: string })?.id;
        if (id && rowsRef.current.some((r) => r.id === id)) void load(false);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  useEffect(() => subscribeLockerPatches((patched) => {
    setResult((current) => (current ? applyPatches(current, patched) : current));
  }), []);

  useEffect(() => subscribeRowsChanged((table, ids) => {
    if (table !== "lockers") return;
    if (ids.includes("*") || ids.some((id) => rowsRef.current.some((r) => r.id === id))) void load(false);
  }), [load]);

  return {
    rows: result?.rows ?? null,
    total: result?.total ?? 0,
    eligibleTotal: result?.eligibleTotal ?? 0,
    counts: result?.counts ?? {},
    locations: result?.locations ?? [],
    keys: result?.keys ?? null,
    loading: loading && !result,
    refreshing: loading,
    error,
    refresh: () => load(false),
  };
}
