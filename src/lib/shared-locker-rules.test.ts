// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canAddSharer, canSwitchSharedOff, looksLikeNationalId, sharedBadgeLabel, sharerIdFromOccupancyRowId, SHARED_LOCKER_LIMIT } from "./shared-locker-rules";

const main = { status: "active", employee_name: "Main Person", badge_number: "T100" };

test("a shared locker holds exactly two people: the main occupant plus one sharer", () => {
  assert.equal(SHARED_LOCKER_LIMIT, 2);
});

test("the badge reads Shared 1/2 with only the main occupant and Shared 2/2 with a sharer", () => {
  assert.equal(sharedBadgeLabel({ ...main, is_shared: true, sharer_count: 0 }), "Shared 1/2");
  assert.equal(sharedBadgeLabel({ ...main, is_shared: true, sharer_count: 1 }), "Shared 2/2");
});

test("a locker that is not shared has no shared badge", () => {
  assert.equal(sharedBadgeLabel({ ...main, is_shared: false, sharer_count: 0 }), null);
});

test("Add sharer is hidden once the locker has two people", () => {
  assert.equal(canAddSharer({ ...main, is_shared: true, sharer_count: 0 }), true);
  assert.equal(canAddSharer({ ...main, is_shared: true, sharer_count: 1 }), false);
});

test("a sharer needs a main occupant and the shared switch", () => {
  assert.equal(canAddSharer({ status: "empty", employee_name: null, badge_number: null, is_shared: true, sharer_count: 0 }), false);
  assert.equal(canAddSharer({ ...main, is_shared: false, sharer_count: 0 }), false);
});

test("the shared switch stays on while someone is still sharing", () => {
  assert.equal(canSwitchSharedOff({ ...main, is_shared: true, sharer_count: 1 }), false);
  assert.equal(canSwitchSharedOff({ ...main, is_shared: true, sharer_count: 0 }), true);
});

test("sharer rows on the Occupancy page are recognised by their id", () => {
  assert.equal(sharerIdFromOccupancyRowId("sharer-abc"), "abc");
  assert.equal(sharerIdFromOccupancyRowId("synthetic-abc"), null);
});

test("a national ID typed into search is recognised so it is never remembered", () => {
  assert.equal(looksLikeNationalId("910202026666"), true);
  assert.equal(looksLikeNationalId("910202-02-6666"), true);
  assert.equal(looksLikeNationalId("1240F"), false);
  assert.equal(looksLikeNationalId("TEST200"), false);
  assert.equal(looksLikeNationalId("12345"), false);
});
