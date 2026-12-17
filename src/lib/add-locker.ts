// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { deriveOccCategory, OCC_CATEGORY_SHORT } from "@/lib/locker-category";
import { lockerNumberFitsCategory } from "@/lib/locker-number-format";

export function normalizedNewLockerNumber(raw: string): string {
  return raw.trim().toUpperCase();
}

/** `storedCategory` is given only in plants that store the category; three digits fit the rented category only. */
export function validNewLockerNumber(raw: string, storedCategory?: string): boolean {
  return lockerNumberFitsCategory(normalizedNewLockerNumber(raw), storedCategory);
}

/**
 * `storedCategory` is given only in plants that store the category on the locker; there the
 * number is never used to derive it and the unit type is left for the admin to fill in.
 */
export function newLockerPayload(number: string, location: string, keyLock: string | null, storedCategory?: string) {
  const locker_number = normalizedNewLockerNumber(number);
  const category = storedCategory ? null : deriveOccCategory(locker_number);
  return {
    ...(storedCategory ? { category: storedCategory } : {}),
    locker_number,
    location,
    map_location: location,
    key_lock: keyLock,
    unit_type: category ? OCC_CATEGORY_SHORT[category] : null,
    status: "empty" as const,
    employee_name: null,
    badge_number: null,
    national_id: null,
    batch_intake: null,
    remark: null,
    row_label: null,
  };
}