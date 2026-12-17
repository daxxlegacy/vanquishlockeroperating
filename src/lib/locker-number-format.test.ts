// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lockerSearchText, lockerNumberFitsCategory, lockerNumberWellFormed, plantCodeHasRentedLockers } from "./locker-number-format";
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

test("a NationGate number is P7- plus four digits, and only that category takes a hyphen", () => {
  for (const n of ["P7-0749", "P7-0798", "P7-0001"]) assert.equal(lockerNumberFitsCategory(n, "nationgate"), true);
  for (const n of ["P7-749", "P70749", "P8-0749", "P7-07490", "001", "139A", "P7"]) assert.equal(lockerNumberFitsCategory(n, "nationgate"), false);
  for (const c of ["main", "idl", "rented", undefined]) assert.equal(lockerNumberFitsCategory("P7-0749", c), false);
  assert.equal(validNewLockerNumber("p7-0750 ", "nationgate"), true);
  assert.equal(validNewLockerNumber("P7-0750"), false);
});

test("P7- numbers are well formed only where the plant has the NationGate category", () => {
  assert.equal(lockerNumberWellFormed("P7-0749", { rented: true, nationgate: true }), true);
  assert.equal(lockerNumberWellFormed("P7-0749", { rented: true, nationgate: false }), false);
  assert.equal(lockerNumberWellFormed("P7-0749", true), false);
  assert.equal(lockerNumberWellFormed("1411E", { rented: false, nationgate: false }), true);
});

test("P7- numbers sort in order as one run, and typed lists and ranges read the hyphen correctly", () => {
  const nums = ["P7-0751", "001", "P7-0749", "139A", "B13", "P7-0750", "AA1"];
  const sorted = [...nums].sort(compareLockerNumbers);
  assert.deepEqual(sorted.slice(-3), ["P7-0749", "P7-0750", "P7-0751"]);
  const lockers = nums.map((n) => ({ locker_number: n }));
  const forms = { rented: true, nationgate: true };
  assert.deepEqual(expandLockerInput("P7-0750", lockers, forms), { numbers: ["P7-0750"], problems: [] });
  assert.deepEqual(expandLockerInput("P7-0749-P7-0751", lockers, forms).numbers, ["P7-0749", "P7-0750", "P7-0751"]);
  assert.deepEqual(expandLockerInput("p7-0749 to p7-0750, 139A", lockers, forms).numbers, ["P7-0749", "P7-0750", "139A"]);
  assert.equal(expandLockerInput("139A-P7-0750", lockers, forms).numbers.length, 0);
  assert.equal(expandLockerInput("P7-0750", lockers, { rented: true, nationgate: false }).numbers.length, 0);
});

test("Reclassify keeps P7- lockers in NationGate and other numbers out of it", () => {
  const lockers = [{ id: "a", locker_number: "P7-0749", location: "Walkway Café", category: "nationgate" }, { id: "b", locker_number: "139A", location: "Walkway Café", category: "main" }];
  const cats = [{ code: "main", label: "Full Locker" }, { code: "nationgate", label: "Rented Locker NationGate" }];
  const p = buildReclassifyPreview([{ lockerNumber: "P7-0749", category: "main" }, { lockerNumber: "139A", category: "nationgate" }], lockers, cats);
  assert.equal(p.moves.length, 0);
  assert.equal(p.problems.length, 2);
  assert.ok(p.problems.every((x) => x.reason.includes("Rented Locker NationGate")));
});

test("a P7 number typed without its hyphen is searched with it, only where NationGate lockers exist", () => {
  assert.equal(lockerSearchText(" P70749 ", true), "P7-0749");
  assert.equal(lockerSearchText("p707", true), "P7-07");
  assert.equal(lockerSearchText("P7-0749", true), "P7-0749");
  for (const v of ["0750", "P7", "139A", "P712345", "Ali"]) assert.equal(lockerSearchText(v, true), v);
  assert.equal(lockerSearchText("P70749", false), "P70749");
});
