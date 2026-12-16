// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Stores the set of locker numbers whose batch intake failed to parse during
// the most recent upload. Used by the map and lockers table to surface a
// visual warning on the affected cells/rows.

import { plantKey } from "@/lib/plant";

const KEY = "lockerops.batch_intake_warnings";

export interface BatchIntakeWarningStore {
  lockerNumbers: string[];
  filename: string | null;
  at: string; // ISO timestamp
}

export function saveBatchIntakeWarnings(lockerNumbers: string[], filename: string | null) {
  if (typeof window === "undefined") return;
  try {
    const uniq = Array.from(new Set(lockerNumbers.map((n) => n.trim()).filter(Boolean)));
    const payload: BatchIntakeWarningStore = {
      lockerNumbers: uniq,
      filename,
      at: new Date().toISOString(),
    };
    window.localStorage.setItem(plantKey(KEY), JSON.stringify(payload));
    window.dispatchEvent(new Event("batch-intake-warnings-changed"));
  } catch {
    // ignore
  }
}

export function readBatchIntakeWarnings(): BatchIntakeWarningStore | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(plantKey(KEY));
    if (!raw) return null;
    return JSON.parse(raw) as BatchIntakeWarningStore;
  } catch {
    return null;
  }
}

export function clearBatchIntakeWarnings() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(plantKey(KEY));
    window.dispatchEvent(new Event("batch-intake-warnings-changed"));
  } catch {
    // ignore
  }
}

import { useEffect, useMemo, useState } from "react";

export function useBatchIntakeWarningSet(): {
  set: Set<string>;
  store: BatchIntakeWarningStore | null;
} {
  const [store, setStore] = useState<BatchIntakeWarningStore | null>(() => readBatchIntakeWarnings());
  useEffect(() => {
    const refresh = () => setStore(readBatchIntakeWarnings());
    window.addEventListener("batch-intake-warnings-changed", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("batch-intake-warnings-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  const set = useMemo(
    () => new Set((store?.lockerNumbers ?? []).map((n) => n.trim().toUpperCase())),
    [store],
  );
  return { set, store };
}
