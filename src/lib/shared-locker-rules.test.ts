// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { describe, expect, it } from "vitest";
import { canAddSharer, canSwitchSharedOff, sharedBadgeLabel, sharerIdFromOccupancyRowId, SHARED_LOCKER_LIMIT } from "./shared-locker-rules";

const main = { status: "active", employee_name: "Main Person", badge_number: "T100" };

describe("shared locker rules", () => {
  it("allows exactly two people: the main occupant plus one sharer", () => {
    expect(SHARED_LOCKER_LIMIT).toBe(2);
  });

  it("shows Shared 1/2 with only the main occupant and Shared 2/2 with a sharer", () => {
    expect(sharedBadgeLabel({ ...main, is_shared: true, sharer_count: 0 })).toBe("Shared 1/2");
    expect(sharedBadgeLabel({ ...main, is_shared: true, sharer_count: 1 })).toBe("Shared 2/2");
  });

  it("shows no shared badge on a locker that is not shared", () => {
    expect(sharedBadgeLabel({ ...main, is_shared: false, sharer_count: 0 })).toBeNull();
  });

  it("hides Add sharer once the locker has two people", () => {
    expect(canAddSharer({ ...main, is_shared: true, sharer_count: 0 })).toBe(true);
    expect(canAddSharer({ ...main, is_shared: true, sharer_count: 1 })).toBe(false);
  });

  it("needs a main occupant and the shared switch before a sharer can be added", () => {
    expect(canAddSharer({ status: "empty", employee_name: null, badge_number: null, is_shared: true, sharer_count: 0 })).toBe(false);
    expect(canAddSharer({ ...main, is_shared: false, sharer_count: 0 })).toBe(false);
  });

  it("keeps the shared switch on while someone is still sharing", () => {
    expect(canSwitchSharedOff({ ...main, is_shared: true, sharer_count: 1 })).toBe(false);
    expect(canSwitchSharedOff({ ...main, is_shared: true, sharer_count: 0 })).toBe(true);
  });

  it("recognises sharer rows on the Occupancy page", () => {
    expect(sharerIdFromOccupancyRowId("sharer-abc")).toBe("abc");
    expect(sharerIdFromOccupancyRowId("synthetic-abc")).toBeNull();
  });
});
