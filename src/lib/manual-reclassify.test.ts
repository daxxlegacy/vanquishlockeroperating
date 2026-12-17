// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReclassifyPreview, expandLockerInput, matchReclassifyCategory } from "./manual-reclassify";
import { manualCategoryOf, parsePlantCategoryConfig } from "./plant-categories";

const CATS = [{ code: "main", label: "Full Locker" }, { code: "idl", label: "IDL Locker" }];
const L = (n: string, category: string | null = "main") => ({ id: `id-${n}`, locker_number: n, location: "Receiving", category });

test("P2 and P3 offer only Full Locker and IDL Locker, by code or label", () => {
  assert.equal(matchReclassifyCategory("IDL Locker", CATS), "idl");
  assert.equal(matchReclassifyCategory("idl", CATS), "idl");
  assert.equal(matchReclassifyCategory(" full ", CATS), "main");
  assert.equal(matchReclassifyCategory("Full Lockers", CATS), "main");
  assert.equal(matchReclassifyCategory("Shoe Locker", CATS), null);
  assert.equal(matchReclassifyCategory("Staff", CATS), null);
  assert.equal(matchReclassifyCategory("", CATS), null);
});

test("a stored category is never derived from the locker number", () => {
  const cats = parsePlantCategoryConfig({ scheme: "manual", categories: [
    { code: "main", label: "Full Locker", sort_order: 1, units_per_cabinet: 18 },
    { code: "idl", label: "IDL Locker", sort_order: 2, units_per_cabinet: null },
  ] }, "p3")!.categories;
  // B13, AA1 and Z5 look like Shoe/Staff numbers in P1 but are Full Locker unless stored otherwise.
  assert.equal(manualCategoryOf(null, "shoe", cats), "main");
  assert.equal(manualCategoryOf(undefined, "staff", cats), "main");
  assert.equal(manualCategoryOf("idl", "main", cats), "idl");
  assert.equal(manualCategoryOf(null, "idl", cats), "idl");
  assert.equal(cats[1]?.unitsPerCabinet, null);
  assert.equal(cats[0]?.unitsPerCabinet, 18);
});

test("a range covers every existing locker between its ends in natural order", () => {
  const lockers = ["1A", "1F", "2A", "10A", "10F", "11A", "B13", "B14", "B24", "C1", "AA1"].map((n) => ({ locker_number: n }));
  assert.deepEqual(expandLockerInput("2A-10F", lockers).numbers, ["2A", "10A", "10F"]);
  assert.deepEqual(expandLockerInput("b13 to b24", lockers).numbers, ["B13", "B14", "B24"]);
  assert.deepEqual(expandLockerInput("10F – 2A", lockers).numbers, ["2A", "10A", "10F"]);
  assert.deepEqual(expandLockerInput("1A, 1a\n AA1 ; C1 11A", lockers).numbers, ["1A", "AA1", "C1", "11A"]);
  const bad = expandLockerInput("1A-B13, 500A-600F, 12-", lockers);
  assert.deepEqual(bad.numbers, []);
  assert.equal(bad.problems.length, 3);
});

test("the preview separates lockers to move, already there, not found and problems", () => {
  const lockers = [L("1A"), L("1B", "idl"), L("B13"), L("Z5")];
  const p = buildReclassifyPreview([
    { lockerNumber: "1a", category: "idl" },
    { lockerNumber: "1B", category: "idl" },
    { lockerNumber: "B13", category: "idl" },
    { lockerNumber: "9Z", category: "idl" },
    { lockerNumber: "Z5", category: null, rawCategory: "Shoe" },
    { lockerNumber: "1A", category: "main" },
    { lockerNumber: "B13", category: "idl" },
  ], lockers);
  assert.deepEqual(p.moves.map((m) => [m.locker.locker_number, m.from, m.to]), [["1A", "main", "idl"], ["B13", "main", "idl"]]);
  assert.deepEqual(p.already.map((l) => l.locker_number), ["1B"]);
  assert.deepEqual(p.notFound, ["9Z"]);
  assert.equal(p.problems.length, 2);
});

test("a file may name the rented category by its new label, its old label or its code", () => {
  const cats = [...CATS, { code: "rented", label: "Rented Locker DSO" }];
  for (const v of ["Rented Locker DSO", "rented locker dso", "Rented Locker", "Rented", "rented"]) assert.equal(matchReclassifyCategory(v, cats), "rented");
  assert.equal(matchReclassifyCategory("Rented Locker NationGate", [...cats, { code: "nationgate", label: "Rented Locker NationGate" }]), "nationgate");
});
