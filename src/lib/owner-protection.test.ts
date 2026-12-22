// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { describe, expect, test } from "bun:test";
import { filterBackupRowsForOwners, isOwnerProtectedError, OWNER_PROTECTED_MESSAGE } from "./owner-protection";

describe("owner protection helpers", () => {
  const ownerIds = new Set(["owner-1"]);

  test("skips owner rows in profiles, roles, permissions, and plant access tables", () => {
    const roles = filterBackupRowsForOwners(
      "user_roles",
      [
        { id: "r1", user_id: "owner-1", role: "viewer" },
        { id: "r2", user_id: "other-1", role: "viewer" },
      ],
      ownerIds,
    );
    expect(roles.skipped).toBe(1);
    expect(roles.kept).toEqual([{ id: "r2", user_id: "other-1", role: "viewer" }]);

    const perms = filterBackupRowsForOwners(
      "user_permissions",
      [{ id: "p1", user_id: "owner-1", permission: "page_map" }],
      ownerIds,
    );
    expect(perms.skipped).toBe(1);
    expect(perms.kept).toEqual([]);

    const sites = filterBackupRowsForOwners(
      "admin_site_access",
      [
        { user_id: "owner-1", site_id: "s1" },
        { user_id: "other-1", site_id: "s1" },
      ],
      ownerIds,
    );
    expect(sites.skipped).toBe(1);
    expect(sites.kept).toEqual([{ user_id: "other-1", site_id: "s1" }]);
  });

  test("strips is_owner from non-owner profiles so a backup cannot grant owner status", () => {
    const res = filterBackupRowsForOwners(
      "profiles",
      [
        { id: "owner-1", email: "owner@example.com", is_owner: false },
        { id: "other-1", email: "other@example.com", is_owner: true, full_name: "Other" },
      ],
      ownerIds,
    );
    expect(res.skipped).toBe(1);
    expect(res.kept).toEqual([{ id: "other-1", email: "other@example.com", full_name: "Other" }]);
  });

  test("leaves non-user data tables untouched", () => {
    const lockers = [{ id: "owner-1", locker_number: "1A" }];
    const res = filterBackupRowsForOwners("lockers", lockers, ownerIds);
    expect(res.skipped).toBe(0);
    expect(res.kept).toBe(lockers);
  });

  test("detects owner protection error messages", () => {
    expect(isOwnerProtectedError(OWNER_PROTECTED_MESSAGE)).toBe(true);
    expect(isOwnerProtectedError("At least one owner must always exist")).toBe(true);
    expect(isOwnerProtectedError("permission denied")).toBe(false);
  });
});