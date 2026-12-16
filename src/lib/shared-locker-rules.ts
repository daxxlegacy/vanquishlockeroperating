// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Display rules for shared lockers: one main occupant plus one sharer. The database
// enforces the same limit; this module only decides what the pages show.

/** People allowed on one shared locker, main occupant included. */
export const SHARED_LOCKER_LIMIT = 2;

export type SharedLockerFields = {
  is_shared?: boolean | null;
  sharer_count?: number | null;
  status?: string | null;
  employee_name?: string | null;
  badge_number?: string | null;
};

export function hasMainOccupant(l: SharedLockerFields): boolean {
  return l.status === "active" && (!!l.employee_name?.trim() || !!l.badge_number?.trim());
}

/** People on the locker now: the main occupant, when there is one, plus active sharers. */
export function sharedPeopleCount(l: SharedLockerFields): number {
  return (hasMainOccupant(l) ? 1 : 0) + Math.max(0, l.sharer_count ?? 0);
}

/** "Shared 1/2" or "Shared 2/2" for a shared locker; null for any other locker. */
export function sharedBadgeLabel(l: SharedLockerFields): string | null {
  if (!l.is_shared) return null;
  return `Shared ${Math.min(sharedPeopleCount(l), SHARED_LOCKER_LIMIT)}/${SHARED_LOCKER_LIMIT}`;
}

/** A sharer can be added only to a shared locker that has a main occupant and is not full. */
export function canAddSharer(l: SharedLockerFields): boolean {
  return !!l.is_shared && hasMainOccupant(l) && sharedPeopleCount(l) < SHARED_LOCKER_LIMIT;
}

/** The shared switch stays on while someone is still sharing the locker. */
export function canSwitchSharedOff(l: SharedLockerFields): boolean {
  return (l.sharer_count ?? 0) === 0;
}

/** A search that is a national ID (8 or more digits, with optional spaces or dashes). Such a
 *  search is used once and never remembered in browser storage or the address bar. */
export function looksLikeNationalId(text: string): boolean {
  const t = text.trim();
  return /^[\d\s-]+$/.test(t) && t.replace(/\D/g, "").length >= 8;
}

/** Occupancy row ids of sharers look like "sharer-<id>"; returns the sharer id, or null for other rows. */
export function sharerIdFromOccupancyRowId(id: string): string | null {
  return id.startsWith("sharer-") ? id.slice("sharer-".length) : null;
}
