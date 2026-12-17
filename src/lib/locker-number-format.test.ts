// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lockerNumberFitsCategory, lockerNumberWellFormed, plantCodeHasRentedLockers } from "./locker-number-format";
import { validNewLockerNumber } from "./add-locker";
import { compareLockerNumbers } from "./locker-utils";
import { buildReclassifyPreview, expandLockerInput } from "./manual-reclassify";

test("a Rented Locker number is exactly three digits with leading zeros kept", () => {
  for (const n of ["001", "045", "090"]) assert.equal(lockerNumberFitsCategory(n, "rented"), true);
  for (const n of ["1", "01", "0001", "1234", "139A", "B13"]) assert.equal(lockerNumberFitsCategory(n, "rented"), false);
});

test("three digits are refused for every category other than Rented Locker", () => {
  for (const c of ["main", "idl", undefined, null]) assert.equal(lockerNumberFitsCategory("001", c), false);
  assert.equal(validNewLockerNumber("001", "main"), false);
  assert.equal(validNewLockerNumber("001", "rented"), true);
  assert.equal(validNewLockerNumber("001"), false);
});

test("the plant without stored categories keeps its number rule", () => {
  for (const n of ["12A", "A01", "AA01", "LK01"]) assert.equal(validNewLockerNumber(n), true);
  for (const n of ["", "12", "001", "AB", "1A2"]) assert.equal(validNewLockerNumber(n), false);
});

test("public forms accept three digits only in P2", () => {
  assert.equal(plantCodeHasRentedLockers("P2"), true);
  for (const c of ["P1", "P3", "", null]) assert.equal(plantCodeHasRentedLockers(c), false);
  assert.equal(lockerNumberWellFormed("001", false), false);
  assert.equal(lockerNumberWellFormed("001", true), true);
  assert.equal(lockerNumberWellFormed("1", true), false);
});

test("001 to 090 sort in order and a typed range stays within the three-digit lockers", () => {
  assert.deepEqual(["010", "002", "090", "001"].sort(compareLockerNumbers), ["001", "002", "010", "090"]);
  assert.deepEqual(["002", "2A", "001", "1F", "1398F", "1A"].sort(compareLockerNumbers), ["1A", "1F", "2A", "1398F", "001", "002"]);
  const lockers = ["001", "002", "003", "2A", "2B", "139A"].map((n) => ({ locker_number: n }));
  assert.deepEqual(expandLockerInput("001-003", lockers, true).numbers, ["001", "002", "003"]);
  assert.equal(expandLockerInput("001-003", lockers, false).numbers.length, 0);
  assert.equal(expandLockerInput("001-2B", lockers, true).numbers.length, 0);
  assert.deepEqual(expandLockerInput("2A-2B", lockers, true).numbers, ["2A", "2B"]);
});

test("Reclassify refuses to move a three-digit locker out of Rented Locker or a lettered locker into it", () => {
  const lockers = [{ id: "a", locker_number: "001", location: "Walkway Café", category: "rented" }, { id: "b", locker_number: "139A", location: "Walkway Café", category: "main" }];
  const cats = [{ code: "main", label: "Full Locker" }, { code: "rented", label: "Rented Locker DSO" }];
  const p = buildReclassifyPreview([{ lockerNumber: "001", category: "main" }, { lockerNumber: "139A", category: "rented" }], lockers, cats);
  assert.equal(p.moves.length, 0);
  assert.equal(p.problems.length, 2);
  assert.ok(p.problems.every((x) => x.reason.includes("Rented Locker DSO")));
});
