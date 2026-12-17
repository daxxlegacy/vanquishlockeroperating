// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Rules for moving lockers between the categories of a plant that stores them
// (Full Locker / IDL Locker): reading typed ranges and lists, and building the preview.
import { compareLockerNumbers, lockerSortKey } from "@/lib/locker-utils";
import { isDigitsOnlyNumber, isNationGateNumber, lockerNumberWellFormed, NATIONGATE_CATEGORY, numberSeries, RENTED_CATEGORY, type SpecialNumberForms } from "@/lib/locker-number-format";

export type ReclassifyCategory = { code: string; label: string };
export type ReclassifyLocker = { id: string; locker_number: string; location: string; category: string | null };
export type ReclassifyRequest = { lockerNumber: string; category: string | null; rawCategory?: string };
export type ReclassifyMove = { locker: ReclassifyLocker; from: string | null; to: string };
export type ReclassifyPreview = {
  moves: ReclassifyMove[];
  already: ReclassifyLocker[];
  notFound: string[];
  problems: { lockerNumber: string; reason: string }[];
};

export function normalizeReclassifyNumber(raw: unknown): string {
  return String(raw ?? "").replace(/\u2060/g, "").trim().toUpperCase().replace(/\s+/g, "");
}


/** Accepts a category code or its label, with or without the word "Locker"; so an earlier label that was the code plus "Locker" still matches. */
export function matchReclassifyCategory(raw: unknown, categories: ReclassifyCategory[]): string | null {
  const key = (v: string) => v.toLowerCase().replace(/lockers?/g, "").replace(/[^a-z0-9]/g, "");
  const wanted = key(String(raw ?? ""));
  if (!wanted) return null;
  return categories.find((c) => key(c.code) === wanted || key(c.label) === wanted)?.code ?? null;
}

/**
 * Turns typed text into locker numbers. Entries are separated by commas, semicolons,
 * new lines or spaces; "94A-138F" (or "94A to 138F") means every existing locker from
 * the first to the last in natural order.
 */
export function expandLockerInput(text: string, lockers: { locker_number: string }[], forms: SpecialNumberForms | boolean = false): { numbers: string[]; problems: { lockerNumber: string; reason: string }[] } {
  const numbers: string[] = [];
  const seen = new Set<string>();
  const problems: { lockerNumber: string; reason: string }[] = [];
  const add = (n: string) => { if (!seen.has(n)) { seen.add(n); numbers.push(n); } };
  const valid = (n: string) => lockerNumberWellFormed(n, forms);
  const sorted = [...lockers].sort((a, b) => compareLockerNumbers(a.locker_number, b.locker_number));

  for (const chunk of text.split(/[\n,;]+/)) {
    const entry = chunk.trim();
    if (!entry) continue;
    // A NationGate number holds a hyphen itself (P7-0749), so it is read before the
    // hyphen is taken as "from - to".
    const whole = normalizeReclassifyNumber(entry);
    if (isNationGateNumber(whole) && valid(whole)) { add(whole); continue; }
    const range = /^(P7-\d{4})\s*(?:-|–|—|\bto\b)\s*(P7-\d{4})$/i.exec(entry) ?? /^(\S+?)\s*(?:-|–|—|\bto\b)\s*(\S+)$/i.exec(entry);
    if (range) {
      let a = normalizeReclassifyNumber(range[1]);
      let b = normalizeReclassifyNumber(range[2]);
      if (!valid(a) || !valid(b)) { problems.push({ lockerNumber: entry, reason: "Not a valid range" }); continue; }
      // A range never mixes number series (three-digit, P7-0000, digits+letters, letters+digits).
      if (lockerSortKey(a)[0] !== lockerSortKey(b)[0] || numberSeries(a) !== numberSeries(b)) { problems.push({ lockerNumber: entry, reason: "Range must start and end in the same number series" }); continue; }
      if (compareLockerNumbers(a, b) > 0) [a, b] = [b, a];
      const inside = sorted.filter((l) => numberSeries(normalizeReclassifyNumber(l.locker_number)) === numberSeries(a) && compareLockerNumbers(a, l.locker_number) <= 0 && compareLockerNumbers(l.locker_number, b) <= 0);
      if (inside.length === 0) { problems.push({ lockerNumber: entry, reason: "No lockers in this range" }); continue; }
      for (const l of inside) add(normalizeReclassifyNumber(l.locker_number));
      continue;
    }
    for (const word of entry.split(/\s+/)) {
      const n = normalizeReclassifyNumber(word);
      if (!n) continue;
      if (!valid(n)) { problems.push({ lockerNumber: word, reason: "Not a valid locker number" }); continue; }
      add(n);
    }
  }
  return { numbers, problems };
}

/** Sorts each requested locker into: to move, already in that category, not found, or a problem. */
export function buildReclassifyPreview(requests: ReclassifyRequest[], lockers: ReclassifyLocker[], categories: ReclassifyCategory[] = []): ReclassifyPreview {
  // The category's name comes from the plant's setup, never from this file.
  const rentedLabel = categories.find((c) => c.code === RENTED_CATEGORY)?.label ?? "the rented category";
  const nationGateLabel = categories.find((c) => c.code === NATIONGATE_CATEGORY)?.label ?? "the NationGate category";
  const byNumber = new Map(lockers.map((l) => [normalizeReclassifyNumber(l.locker_number), l]));
  const preview: ReclassifyPreview = { moves: [], already: [], notFound: [], problems: [] };
  const wanted = new Map<string, string>();
  for (const r of requests) {
    const n = normalizeReclassifyNumber(r.lockerNumber);
    if (!n) continue;
    if (!r.category) {
      preview.problems.push({ lockerNumber: n, reason: r.rawCategory ? `Unknown category "${r.rawCategory}"` : "Category is missing" });
      continue;
    }
    const earlier = wanted.get(n);
    if (earlier !== undefined) {
      if (earlier !== r.category) preview.problems.push({ lockerNumber: n, reason: "Listed more than once with different categories; the first one is used" });
      continue;
    }
    wanted.set(n, r.category);
    const locker = byNumber.get(n);
    if (!locker) { preview.notFound.push(n); continue; }
    if (isDigitsOnlyNumber(n) && r.category !== RENTED_CATEGORY) {
      preview.problems.push({ lockerNumber: n, reason: `A 3-digit locker number can only be in ${rentedLabel}` });
      continue;
    }
    if (!isDigitsOnlyNumber(n) && r.category === RENTED_CATEGORY) {
      preview.problems.push({ lockerNumber: n, reason: `${rentedLabel} holds only 3-digit numbers such as 001` });
      continue;
    }
    if (isNationGateNumber(n) && r.category !== NATIONGATE_CATEGORY) {
      preview.problems.push({ lockerNumber: n, reason: `A P7- locker number can only be in ${nationGateLabel}` });
      continue;
    }
    if (!isNationGateNumber(n) && r.category === NATIONGATE_CATEGORY) {
      preview.problems.push({ lockerNumber: n, reason: `${nationGateLabel} holds only numbers such as P7-0749` });
      continue;
    }
    if (locker.category === r.category) preview.already.push(locker);
    else preview.moves.push({ locker, from: locker.category, to: r.category });
  }
  return preview;
}
