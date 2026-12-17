// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { useParams } from "@tanstack/react-router";
import { isPublicPlantParamWellFormed } from "@/lib/plant";
import { publicPlantExists } from "@/lib/public-plant.functions";

/** Route params that keep links between public QR pages inside the same plant. */
export function usePublicPlantParams(): { plant?: string } {
  const { plant } = useParams({ strict: false }) as { plant?: string };
  return plant ? { plant } : {};
}

const known = new Map<string, boolean>();

/**
 * True when a public QR address belongs to a plant in the plant list. The original
 * plant's bare addresses need no lookup. If the list cannot be read this throws, so the
 * page shows a retryable error instead of opening for a plant that may not exist.
 */
export async function isKnownPublicPlant(plant: string | undefined): Promise<boolean> {
  if (plant === undefined) return true;
  if (plant.length > 32 || !isPublicPlantParamWellFormed(plant)) return false;
  const code = plant.toUpperCase();
  const cached = known.get(code);
  if (cached !== undefined) return cached;
  const exists = await publicPlantExists({ data: { code } });
  if (typeof window !== "undefined") known.set(code, exists);
  return exists;
}
