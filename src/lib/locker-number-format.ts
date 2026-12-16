// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Which locker numbers are well formed. Every plant uses digits+letters (1411E) or
// letters+digits (B08). Rented lockers, which exist only in P2, use exactly three
// digits with their leading zeros kept (001); "1" is never the same locker as "001".
export const STANDARD_LOCKER_NUMBER = /^([0-9]+[A-Z]+|[A-Z]+[0-9]+)$/;
export const RENTED_LOCKER_NUMBER = /^[0-9]{3}$/;
export const RENTED_CATEGORY = "rented";

/** Plants whose public forms accept a Rented locker number. The server decides from the plant's categories. */
const RENTED_PLANT_CODES: readonly string[] = ["P2"];

export function isDigitsOnlyNumber(n: string): boolean {
  return /^[0-9]+$/.test(n);
}

/** A number for a locker of the given stored category (undefined in plants that derive the category). */
export function lockerNumberFitsCategory(n: string, category?: string | null): boolean {
  if (category === RENTED_CATEGORY) return RENTED_LOCKER_NUMBER.test(n) || STANDARD_LOCKER_NUMBER.test(n);
  return STANDARD_LOCKER_NUMBER.test(n);
}

/** A number someone may type when the category is not known: three digits only where Rented lockers exist. */
export function lockerNumberWellFormed(n: string, rentedAllowed: boolean): boolean {
  return STANDARD_LOCKER_NUMBER.test(n) || (rentedAllowed && RENTED_LOCKER_NUMBER.test(n));
}

export function plantCodeHasRentedLockers(code: string | null | undefined): boolean {
  return RENTED_PLANT_CODES.includes(String(code ?? "").toUpperCase());
}
