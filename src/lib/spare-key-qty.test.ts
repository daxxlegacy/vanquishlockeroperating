// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  availableOfTotal, buildBulkTotalPreview, canReturnKey, canTakeKey, isOutOfKeys, keyCounts, keysLabel,
  parseKeyTotal, statusForCounts, takenKeysWarning,
} from "./spare-key-qty";

const pull = (total: number | null, taken = 0) => ({ key_lock: "Pull Key Lock Rectangle", spare_key_total: total, spare_key_taken: taken });

test("available is the total minus the keys taken", () => {
  assert.deepEqual(keyCounts(pull(2, 1)), { total: 2, taken: 1, available: 1 });
  assert.equal(keysLabel(pull(2, 1)), "Keys: 1/2 available");
  assert.equal(availableOfTotal(pull(2, 2)), "0/2");
});

test("an unknown total shows a dash and is never guessed", () => {
  assert.equal(availableOfTotal(pull(null)), "—");
  assert.equal(keysLabel(pull(null)), null);
  assert.equal(canTakeKey(pull(null)), false);
  assert.equal(isOutOfKeys(pull(null)), false);
});

test("set total 2, take 1, take 1, a third take is blocked, return 1", () => {
  assert.equal(canTakeKey(pull(2, 0)), true);
  assert.equal(canTakeKey(pull(2, 1)), true);
  assert.equal(canTakeKey(pull(2, 2)), false);
  assert.equal(isOutOfKeys(pull(2, 2)), true);
  assert.equal(canReturnKey(pull(2, 2)), true);
  assert.equal(availableOfTotal(pull(2, 1)), "1/2");
});

test("returning is blocked when no key is taken", () => {
  assert.equal(canReturnKey(pull(2, 0)), false);
});

test("a numeric lock has no spare key: no counts, no label, no take or return", () => {
  const numeric = { key_lock: "Numeric Lock", spare_key_total: null, spare_key_taken: 0 };
  assert.equal(keyCounts(numeric), null);
  assert.equal(keysLabel(numeric), null);
  assert.equal(availableOfTotal(numeric), null);
  assert.equal(canTakeKey(numeric), false);
  assert.equal(canReturnKey(numeric), false);
});

test("termination warns only when a key is taken", () => {
  assert.equal(takenKeysWarning(pull(2, 0)), null);
  assert.equal(takenKeysWarning(pull(2, 1)), "1 spare key still with the employee");
  assert.equal(takenKeysWarning(pull(3, 2)), "2 spare keys still with the employee");
});

test("status follows the counts with existing values and never overwrites missing", () => {
  assert.equal(statusForCounts(null, 2, 0), "available");
  assert.equal(statusForCounts("available", 2, 1), "taken");
  assert.equal(statusForCounts("taken", 2, 0), "available");
  assert.equal(statusForCounts("missing", 2, 1), "missing");
  assert.equal(statusForCounts("missing", 2, 0), "missing");
});

test("total keys must be a whole number from 0 to 99", () => {
  assert.equal(parseKeyTotal("2"), 2);
  assert.equal(parseKeyTotal(" 0 "), 0);
  assert.equal(parseKeyTotal("2.5"), null);
  assert.equal(parseKeyTotal("-1"), null);
  assert.equal(parseKeyTotal("100"), null);
  assert.equal(parseKeyTotal(""), null);
});

test("bulk preview: changes, already set, not found, numeric lock and totals below the keys taken", () => {
  const lockers = [
    { id: "a", locker_number: "1A", location: "1st Floor", ...pull(null) },
    { id: "b", locker_number: "1B", location: "1st Floor", ...pull(2) },
    { id: "c", locker_number: "1C", location: "1st Floor", ...pull(3, 3) },
    { id: "d", locker_number: "139A", location: "Walkway Café", key_lock: "Numeric Lock", spare_key_total: null, spare_key_taken: 0 },
  ];
  const p = buildBulkTotalPreview(
    [{ lockerNumber: "1a", total: 2 }, { lockerNumber: "1B", total: 2 }, { lockerNumber: "1C", total: 2 }, { lockerNumber: "139A", total: 2 },
     { lockerNumber: "9Z", total: 2 }, { lockerNumber: "1A", total: 5 }, { lockerNumber: "2A", total: null, raw: "two" }],
    lockers,
  );
  assert.deepEqual(p.changes.map((c) => [c.locker.locker_number, c.from, c.to]), [["1A", null, 2]]);
  assert.deepEqual(p.already.map((l) => l.locker_number), ["1B"]);
  assert.deepEqual(p.notFound, ["9Z"]);
  assert.equal(p.problems.length, 4);
});
