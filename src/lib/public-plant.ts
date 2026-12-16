// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { useParams } from "@tanstack/react-router";

/** Route params that keep links between public QR pages inside the same plant. */
export function usePublicPlantParams(): { plant?: string } {
  const { plant } = useParams({ strict: false }) as { plant?: string };
  return plant ? { plant } : {};
}
