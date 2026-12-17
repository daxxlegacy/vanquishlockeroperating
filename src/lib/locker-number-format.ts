// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Which locker numbers are well formed. Every plant uses digits+letters (1411E) or
// letters+digits (B08). Two categories, which exist only in P2, have their own form:
// rented lockers use exactly three digits with their leading zeros kept (001; "1" is
// never the same locker as "001"), and NationGate lockers use P7- plus four digits
// (P7-0749), the only numbers that may hold a hyphen.
export const STANDARD_LOCKER_NUMBER = /^([0-9]+[A-Z]+|[A-Z]+[0-9]+)$/;
export const RENTED_LOCKER_NUMBER = /^[0-9]{3}$/;
export const RENTED_CATEGORY = "rented";
export const NATIONGATE_LOCKER_NUMBER = /^P7-[0-9]{4}$/;
export const NATIONGATE_CATEGORY = "nationgate";

/** Which special number forms a plant accepts, from its category setup. */
export type SpecialNumberForms = { rented: boolean; nationgate: boolean };
export const NO_SPECIAL_FORMS: SpecialNumberForms = { rented: false, nationgate: false };

export function specialNumberForms(categories: readonly { code: string }[]): SpecialNumberForms {
  return { rented: categories.some((c) => c.code === RENTED_CATEGORY), nationgate: categories.some((c) => c.code === NATIONGATE_CATEGORY) };
}

/** Plants whose public forms accept the special number forms. The server decides from the plant's categories. */
const SPECIAL_FORM_PLANT_CODES: readonly string[] = ["P2"];

export function isDigitsOnlyNumber(n: string): boolean {
  return /^[0-9]+$/.test(n);
}

export function isNationGateNumber(n: string): boolean {
  return NATIONGATE_LOCKER_NUMBER.test(n);
}

/** The number series a number belongs to; a typed range never crosses series. */
export function numberSeries(n: string): "digits" | "nationgate" | "standard" {
  return isDigitsOnlyNumber(n) ? "digits" : isNationGateNumber(n) ? "nationgate" : "standard";
}

/** A number for a locker of the given stored category (undefined in plants that derive the category). */
export function lockerNumberFitsCategory(n: string, category?: string | null): boolean {
  if (category === RENTED_CATEGORY) return RENTED_LOCKER_NUMBER.test(n);
  if (category === NATIONGATE_CATEGORY) return NATIONGATE_LOCKER_NUMBER.test(n);
  return STANDARD_LOCKER_NUMBER.test(n);
}

/** A number someone may type when the category is not known: the special forms only where the plant has them. */
export function lockerNumberWellFormed(n: string, forms: SpecialNumberForms | boolean): boolean {
  const f = typeof forms === "boolean" ? { rented: forms, nationgate: false } : forms;
  return STANDARD_LOCKER_NUMBER.test(n) || (f.rented && RENTED_LOCKER_NUMBER.test(n)) || (f.nationgate && NATIONGATE_LOCKER_NUMBER.test(n));
}

export function plantCodeHasRentedLockers(code: string | null | undefined): boolean {
  return SPECIAL_FORM_PLANT_CODES.includes(String(code ?? "").toUpperCase());
}

/** Special number forms of a public page's plant, which has no category setup loaded. */
export function plantCodeSpecialForms(code: string | null | undefined): SpecialNumberForms {
  const on = plantCodeHasRentedLockers(code);
  return { rented: on, nationgate: on };
}

/**
 * Search text as the lists send it: "P70749" typed without its hyphen is looked up as
 * "P7-0749", only where the plant has NationGate lockers. Every other search is unchanged.
 */
export function lockerSearchText(raw: string, hasNationGate: boolean): string {
  const t = raw.trim();
  const m = hasNationGate ? /^P7(\d{1,4})$/i.exec(t) : null;
  return m ? `P7-${m[1]}` : t;
}
