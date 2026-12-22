// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Pure helpers for Protected Owner backup filtering and error detection.

export const OWNER_PROTECTED_MESSAGE = "The owner account can't be changed";
export const OWNER_TOOLTIP_MESSAGE = "Owner account is protected";

/** Tables that store user account, role, permission, or plant-access rows. */
const USER_KEY_BY_TABLE: Record<string, "id" | "user_id"> = {
  profiles: "id",
  user_roles: "user_id",
  user_permissions: "user_id",
  admin_site_access: "user_id",
  user_sites: "user_id",
};

export function isOwnerProtectedError(message: string | null | undefined): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return lower.includes("owner account can't be changed") || lower.includes("at least one owner must always exist");
}

/**
 * Removes any backup rows belonging to protected owners and strips `is_owner`
 * from non-owner profile rows so a restore can never overwrite an owner or
 * promote another user to owner.
 */
export function filterBackupRowsForOwners(
  table: string,
  rows: unknown[],
  ownerIds: ReadonlySet<string>,
): { kept: unknown[]; skipped: number } {
  const key = USER_KEY_BY_TABLE[table];
  if (!key) return { kept: rows, skipped: 0 };

  const kept: unknown[] = [];
  let skipped = 0;
  for (const row of rows) {
    if (!row || typeof row !== "object") {
      kept.push(row);
      continue;
    }
    const record = row as Record<string, unknown>;
    const uid = typeof record[key] === "string" ? record[key] : null;
    if (uid && ownerIds.has(uid)) {
      skipped += 1;
      continue;
    }
    if (table === "profiles" && "is_owner" in record) {
      const { is_owner: _stripped, ...rest } = record;
      kept.push(rest);
    } else {
      kept.push(row);
    }
  }
  return { kept, skipped };
}