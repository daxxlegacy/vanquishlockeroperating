// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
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
    assert.equal(roles.skipped, 1);
    assert.deepEqual(roles.kept, [{ id: "r2", user_id: "other-1", role: "viewer" }]);

    const perms = filterBackupRowsForOwners(
      "user_permissions",
      [{ id: "p1", user_id: "owner-1", permission: "page_map" }],
      ownerIds,
    );
    assert.equal(perms.skipped, 1);
    assert.deepEqual(perms.kept, []);

    const sites = filterBackupRowsForOwners(
      "admin_site_access",
      [
        { user_id: "owner-1", site_id: "s1" },
        { user_id: "other-1", site_id: "s1" },
      ],
      ownerIds,
    );
    assert.equal(sites.skipped, 1);
    assert.deepEqual(sites.kept, [{ user_id: "other-1", site_id: "s1" }]);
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
    assert.equal(res.skipped, 1);
    assert.deepEqual(res.kept, [{ id: "other-1", email: "other@example.com", full_name: "Other" }]);
  });

  test("leaves non-user data tables untouched", () => {
    const lockers = [{ id: "owner-1", locker_number: "1A" }];
    const res = filterBackupRowsForOwners("lockers", lockers, ownerIds);
    assert.equal(res.skipped, 0);
    assert.equal(res.kept, lockers);
  });

  test("detects owner protection error messages", () => {
    assert.equal(isOwnerProtectedError(OWNER_PROTECTED_MESSAGE), true);
    assert.equal(isOwnerProtectedError("At least one owner must always exist"), true);
    assert.equal(isOwnerProtectedError("permission denied"), false);
  });
});