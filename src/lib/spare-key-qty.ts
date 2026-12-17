// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Rules for counting spare keys (total, taken, available) in plants that track them.
// The server enforces the same rules; these drive the buttons, labels and bulk preview.
import { isCombinationLock } from "@/lib/combination-lock";
import { normalizeReclassifyNumber } from "@/lib/manual-reclassify";

export const SPARE_KEY_TOTAL_MAX = 99;

export type KeyCountLocker = { key_lock: string | null; spare_key_total: number | null; spare_key_taken: number };
export type KeyCounts = { total: number | null; taken: number; available: number | null };

/** The counts of a locker, or null when its lock has no spare key (numeric lock). */
export function keyCounts(l: KeyCountLocker): KeyCounts | null {
  if (isCombinationLock(l.key_lock)) return null;
  const total = l.spare_key_total;
  const taken = l.spare_key_taken ?? 0;
  return { total, taken, available: total == null ? null : total - taken };
}

/** "1/2" (available/total), "—" while the total is unknown, null for a numeric lock. */
export function availableOfTotal(l: KeyCountLocker): string | null {
  const c = keyCounts(l);
  if (!c) return null;
  return c.total == null ? "—" : `${c.available}/${c.total}`;
}

/** "Keys: 1/2 available"; null for a numeric lock or while the total is unknown. */
export function keysLabel(l: KeyCountLocker): string | null {
  const c = keyCounts(l);
  if (!c || c.total == null) return null;
  return `Keys: ${c.available}/${c.total} available`;
}

export function isOutOfKeys(l: KeyCountLocker): boolean {
  const c = keyCounts(l);
  return !!c && c.total != null && (c.available ?? 0) <= 0;
}

export function canTakeKey(l: KeyCountLocker): boolean {
  const c = keyCounts(l);
  return !!c && c.total != null && (c.available ?? 0) > 0;
}

export function canReturnKey(l: KeyCountLocker): boolean {
  const c = keyCounts(l);
  return !!c && c.taken > 0;
}

/** Termination warning: "N spare key(s) still with the employee" when any key is taken. */
export function takenKeysWarning(l: KeyCountLocker): string | null {
  const c = keyCounts(l);
  if (!c || c.taken <= 0) return null;
  return `${c.taken} spare key${c.taken === 1 ? "" : "s"} still with the employee`;
}

/** The existing status value that goes with the counts; manual statuses are never overwritten. */
export function statusForCounts(current: string | null, total: number | null, taken: number): string | null {
  if (current === "missing" || current === "damaged" || current === "taken_for_cleaning") return current;
  if (taken > 0) return "taken";
  if ((total ?? 0) > 0) return "available";
  if (current === "available" || current === "taken" || current === "with_employee") return null;
  return current;
}

/** A whole number from 0 to 99, or null when the text is not one. */
export function parseKeyTotal(raw: unknown): number | null {
  const s = String(raw ?? "").trim();
  if (!/^\d{1,2}$/.test(s)) return null;
  return Number(s);
}

export type BulkTotalLocker = KeyCountLocker & { id: string; locker_number: string; location: string };
export type BulkTotalRequest = { lockerNumber: string; total: number | null; raw?: string };
export type BulkTotalPreview = {
  changes: { locker: BulkTotalLocker; from: number | null; to: number }[];
  already: BulkTotalLocker[];
  notFound: string[];
  problems: { lockerNumber: string; reason: string }[];
};

/** Sorts each requested locker into: to change, already that total, not found, or a problem. */
export function buildBulkTotalPreview(requests: BulkTotalRequest[], lockers: BulkTotalLocker[]): BulkTotalPreview {
  const byNumber = new Map(lockers.map((l) => [normalizeReclassifyNumber(l.locker_number), l]));
  const preview: BulkTotalPreview = { changes: [], already: [], notFound: [], problems: [] };
  const seen = new Map<string, number | null>();
  for (const r of requests) {
    const n = normalizeReclassifyNumber(r.lockerNumber);
    if (!n) continue;
    if (seen.has(n)) {
      if (seen.get(n) !== r.total) preview.problems.push({ lockerNumber: n, reason: "Listed more than once with different totals; the first one is used" });
      continue;
    }
    seen.set(n, r.total);
    if (r.total == null) {
      preview.problems.push({ lockerNumber: n, reason: r.raw ? `"${r.raw}" is not a whole number from 0 to ${SPARE_KEY_TOTAL_MAX}` : "Total keys is missing" });
      continue;
    }
    const locker = byNumber.get(n);
    if (!locker) { preview.notFound.push(n); continue; }
    if (isCombinationLock(locker.key_lock)) { preview.problems.push({ lockerNumber: n, reason: "Numeric lock (no spare key)" }); continue; }
    if (r.total < locker.spare_key_taken) {
      preview.problems.push({ lockerNumber: n, reason: `${locker.spare_key_taken} key${locker.spare_key_taken === 1 ? "" : "s"} still taken; the total cannot be lower` });
      continue;
    }
    if (locker.spare_key_total === r.total) preview.already.push(locker);
    else preview.changes.push({ locker, from: locker.spare_key_total, to: r.total });
  }
  return preview;
}
