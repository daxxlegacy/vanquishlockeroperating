// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// The locker categories of the plant in use. The original plant derives Full / Staff /
// Shoe / HR from the locker number exactly as it always has ("standard"); other plants
// can store the category on each locker and list their own categories ("manual").
import { supabase } from "@/integrations/supabase/client";
import { currentPlantId } from "@/lib/plant";

export type CategoryCode = "main" | "staff" | "shoe" | "hr" | "idl" | "rented";
export type PlantCategory = { code: CategoryCode; label: string; sortOrder: number; unitsPerCabinet: number | null };
export type PlantCategoryConfig = { plantId: string | null; scheme: "standard" | "manual"; categories: PlantCategory[]; /** One locker may be used by two people in this plant. */ allowShared: boolean; /** This plant counts its spare keys (total, taken, available). */ trackSpareKeys: boolean };

const CODES: readonly CategoryCode[] = ["main", "staff", "shoe", "hr", "idl", "rented"];

export const STANDARD_CATEGORIES: PlantCategory[] = [
  { code: "main", label: "Full Locker", sortOrder: 1, unitsPerCabinet: 18 },
  { code: "staff", label: "Staff Locker", sortOrder: 2, unitsPerCabinet: 18 },
  { code: "shoe", label: "Shoe Locker", sortOrder: 3, unitsPerCabinet: 40 },
  { code: "hr", label: "HR Locker", sortOrder: 4, unitsPerCabinet: 40 },
];
const STANDARD: PlantCategoryConfig = { plantId: null, scheme: "standard", categories: STANDARD_CATEGORIES, allowShared: false, trackSpareKeys: false };

const STORAGE_KEY = "lockerops.plant.categories.v1";
let saved: PlantCategoryConfig | null = null;

function isCode(v: unknown): v is CategoryCode {
  return typeof v === "string" && (CODES as readonly string[]).includes(v);
}

/** Reads a category setup as the database or browser storage holds it; null when it is not usable. */
export function parsePlantCategoryConfig(raw: unknown, plantId: string): PlantCategoryConfig | null {
  const o = raw as { scheme?: unknown; categories?: unknown; allow_shared_lockers?: unknown; allowShared?: unknown; track_spare_key_qty?: unknown; trackSpareKeys?: unknown } | null;
  if (!o || (o.scheme !== "standard" && o.scheme !== "manual") || !Array.isArray(o.categories)) return null;
  const categories: PlantCategory[] = [];
  for (const item of o.categories as Array<Record<string, unknown> | null>) {
    if (!item || !isCode(item["code"]) || typeof item["label"] !== "string" || !item["label"].trim()) continue;
    const units = item["units_per_cabinet"] ?? item["unitsPerCabinet"];
    const order = item["sort_order"] ?? item["sortOrder"];
    categories.push({
      code: item["code"],
      label: item["label"].trim(),
      sortOrder: typeof order === "number" ? order : categories.length + 1,
      unitsPerCabinet: typeof units === "number" && units > 0 ? units : null,
    });
  }
  if (o.scheme === "manual" && categories.length === 0) return null;
  categories.sort((a, b) => a.sortOrder - b.sortOrder);
  return { plantId, scheme: o.scheme, categories, allowShared: (o.allow_shared_lockers ?? o.allowShared) === true, trackSpareKeys: (o.track_spare_key_qty ?? o.trackSpareKeys) === true };
}

if (typeof window !== "undefined") {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const p = raw ? (JSON.parse(raw) as { plantId?: unknown } | null) : null;
    if (p && typeof p.plantId === "string") saved = parsePlantCategoryConfig(p, p.plantId);
  } catch { saved = null; }
}

/** Categories in force: a plant that derives them from the number always uses the built-in four. */
export function plantCategoryConfig(): PlantCategoryConfig {
  const id = currentPlantId();
  if (saved && id && saved.plantId === id && saved.scheme === "manual") return saved;
  return STANDARD;
}

/** True when the plant in use stores each locker's category instead of deriving it from the number. */
export function isManualPlant(): boolean {
  return plantCategoryConfig().scheme === "manual";
}

/** True when the plant in use lets two people share one locker. The original plant never does. */
export function sharedLockersAllowed(): boolean {
  const id = currentPlantId();
  return !!saved && !!id && saved.plantId === id && saved.allowShared;
}

/** True when the plant in use counts its spare keys. The original plant never does. */
export function spareKeyQtyTracked(): boolean {
  const id = currentPlantId();
  return !!saved && !!id && saved.plantId === id && saved.trackSpareKeys;
}

export function plantCategories(): PlantCategory[] {
  return plantCategoryConfig().categories;
}

export function plantCategoryLabel(code: string | null | undefined): string {
  if (!code) return "—";
  return plantCategories().find((c) => c.code === code)?.label
    ?? STANDARD_CATEGORIES.find((c) => c.code === code)?.label
    ?? (code === "idl" ? "IDL Locker" : code === "rented" ? "Rented Locker" : code);
}

/** Stored category of a locker in a manual plant: the stored value, else the given one, else the plant's first. */
export function manualCategoryOf(stored: string | null | undefined, fallback: string | null | undefined, categories: PlantCategory[] = plantCategories()): CategoryCode {
  const has = (v: string | null | undefined) => categories.find((c) => c.code === v)?.code;
  return has(stored) ?? has(fallback) ?? categories[0]?.code ?? "main";
}

export function hasPlantCategoryConfig(plantId: string): boolean {
  return saved?.plantId === plantId;
}

function signature(c: PlantCategoryConfig): string {
  return JSON.stringify([c.scheme, c.categories.map((x) => [x.code, x.label, x.unitsPerCabinet]), c.allowShared, c.trackSpareKeys]);
}

/** Loads the category setup of the plant in use. Resolves true when it differs from what pages were using. */
export async function loadPlantCategories(plantId: string): Promise<boolean> {
  const before = signature(plantCategoryConfig()) + sharedLockersAllowed() + spareKeyQtyTracked();
  const { data, error } = await supabase.rpc("plant_categories");
  if (error) throw new Error(error.message);
  const next = parsePlantCategoryConfig(data, plantId);
  if (!next) throw new Error("Could not read this plant's categories");
  saved = next;
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return signature(plantCategoryConfig()) + sharedLockersAllowed() + spareKeyQtyTracked() !== before;
}
