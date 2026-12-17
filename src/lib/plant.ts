// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// The plant (site) the signed-in person is working in. The chosen plant is sent
// with every database request as the `x-plant-id` header; the database narrows
// access to it and files new rows under it, so pages never filter by plant themselves.
import { supabase } from "@/integrations/supabase/client";

export type Plant = { id: string; code: string; name: string };
export type PlantOption = Plant & { lockerCount: number | null; occupantCount: number | null };
type SavedPlant = Plant & { userId: string };

const STORAGE_KEY = "lockerops.plant.v1";
const CATEGORY_STORAGE_KEY = "lockerops.plant.categories.v1";
const HEADER = "x-plant-id";
/** The original plant keeps the storage keys and public URLs it always had. */
const ORIGINAL_PLANT_CODE = "P1";

let current: SavedPlant | null = null;

function applyHeader(id: string | null) {
  try {
    const headers = (supabase as unknown as { rest: { headers: Headers } }).rest.headers;
    if (id) headers.set(HEADER, id);
    else headers.delete(HEADER);
  } catch { /* client not available (server render) */ }
}

function readSaved(): SavedPlant | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<SavedPlant> | null;
    if (!p || typeof p.id !== "string" || typeof p.code !== "string" || typeof p.name !== "string" || typeof p.userId !== "string") return null;
    return { id: p.id, code: p.code, name: p.name, userId: p.userId };
  } catch { return null; }
}

// Apply the remembered plant before any page asks for data.
if (typeof window !== "undefined") {
  current = readSaved();
  if (current) applyHeader(current.id);
}

export function getSavedPlant(): SavedPlant | null {
  return current;
}

export function savePlant(userId: string, plant: Plant) {
  current = { id: plant.id, code: plant.code, name: plant.name, userId };
  applyHeader(plant.id);
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current)); } catch { /* ignore */ }
}

export function clearPlant() {
  current = null;
  applyHeader(null);
  try { window.localStorage.removeItem(STORAGE_KEY); window.localStorage.removeItem(CATEGORY_STORAGE_KEY); } catch { /* ignore */ }
}

// Warm caches and saved settings kept in the browser for one plant.
const PLANT_STORAGE_BASES = [
  "lockerops.lockers.lastpage.v1", "lockerops.lockers.filters", "lockerops.batch_intake_warnings", "reconcile:meta",
];
const PLANT_STORAGE_PREFIXES = ["lockerops.occupancy.cache.v1."];

/** Remove what this browser kept for the plant in use, when the person may no longer open it. */
export function purgePlantStorage() {
  try {
    for (const base of PLANT_STORAGE_BASES) window.localStorage.removeItem(plantKey(base));
    const prefixes = PLANT_STORAGE_PREFIXES.map(plantKey);
    for (const key of Object.keys(window.localStorage)) {
      // What follows the plant is a lowercase name, so "P2" never reaches into "P2A".
      if (prefixes.some((p) => key.startsWith(p) && /^[a-z_]*$/.test(key.slice(p.length)))) window.localStorage.removeItem(key);
    }
  } catch { /* ignore */ }
}

export function currentPlantId(): string | null {
  return current?.id ?? null;
}

/** True for the plant that existed before plants were introduced. */
export function isOriginalPlantCode(code: string): boolean {
  return code === ORIGINAL_PLANT_CODE;
}

export function currentPlantCode(): string {
  return current?.code ?? ORIGINAL_PLANT_CODE;
}

/** Browser storage key for the current plant; the original plant keeps the bare key. */
export function plantKey(base: string): string {
  const code = currentPlantCode();
  return code === ORIGINAL_PLANT_CODE ? base : `${base}.${code}`;
}

/** True when a live-update row belongs to a plant other than the one in use. */
export function isOtherPlantRow(row: unknown): boolean {
  const siteId = (row as { site_id?: unknown } | null | undefined)?.site_id;
  return !!current && typeof siteId === "string" && siteId !== current.id;
}

/** "" for the original plant; the plant code in lowercase for the others ("/p2", "/p2a", "/p3"). */
export function plantPathPrefix(code: string = currentPlantCode()): string {
  return code === ORIGINAL_PLANT_CODE ? "" : `/${code.toLowerCase()}`;
}

/** Shape of a plant code as it appears in a public address: "p2", "p2a", "p3". */
const PLANT_PATH_SEGMENT = "p\\d+[a-z]*";
const PUBLIC_PAGES = new RegExp(`^/(?:(${PLANT_PATH_SEGMENT})/)?(find-locker|locker-identity-update|ticket)/?$`, "i");
const PLANT_PARAM = new RegExp(`^${PLANT_PATH_SEGMENT}$`, "i");

/** Plant of a public QR page, taken from its address; other pages use the plant in use. */
export function publicPlantCode(pathname: string = typeof window === "undefined" ? "" : window.location.pathname): string {
  const m = PUBLIC_PAGES.exec(pathname);
  if (m) return (m[1] ?? ORIGINAL_PLANT_CODE).toUpperCase();
  return currentPlantCode();
}

/** Route param for links between public pages: undefined keeps the original plant's addresses. */
export function publicPlantParam(pathname?: string): string | undefined {
  const code = publicPlantCode(pathname);
  return code === ORIGINAL_PLANT_CODE ? undefined : code.toLowerCase();
}

/**
 * True when a public address could belong to a plant: no plant (the original one) or a
 * plant code other than the original's. Whether that plant exists is checked against
 * the plant list by `isKnownPublicPlant` in public-plant.ts.
 */
export function isPublicPlantParamWellFormed(plant: string | undefined): boolean {
  return plant === undefined || (PLANT_PARAM.test(plant) && plant.toUpperCase() !== ORIGINAL_PLANT_CODE);
}

export async function fetchMyPlants(): Promise<PlantOption[]> {
  const { data, error } = await supabase.rpc("list_my_sites");
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: r.id, code: r.code, name: r.name,
    lockerCount: r.locker_count ?? null, occupantCount: r.occupant_count ?? null,
  }));
}
