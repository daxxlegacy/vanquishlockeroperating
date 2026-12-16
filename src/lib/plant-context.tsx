// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { clearPlant, fetchMyPlants, getSavedPlant, isOriginalPlantCode, plantKey, purgePlantStorage, savePlant, type Plant, type PlantOption } from "@/lib/plant";
import { hasPlantCategoryConfig, loadPlantCategories } from "@/lib/plant-categories";

interface PlantCtx {
  /** Plant in use, or null when none is chosen or assigned. */
  plant: Plant | null;
  /** Plants this person may open; null until loaded. */
  plants: PlantOption[] | null;
  /** False while the plant is still being worked out; pages must not load data before it is true. */
  ready: boolean;
  /** Only admins choose and switch plants. */
  canChoose: boolean;
  error: string | null;
  reload: () => void;
  /** Switch plant and reload so no cached data of the previous plant survives. */
  choose: (plant: Plant, goTo?: string) => void;
}

const PlantContext = createContext<PlantCtx | undefined>(undefined);

export function PlantProvider({ children }: { children: ReactNode }) {
  const { user, role, loading } = useAuth();
  const userId = user?.id ?? null;
  const [plant, setPlant] = useState<Plant | null>(null);
  const [plants, setPlants] = useState<PlantOption[] | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // First plant this page worked with; a different one later forces a reload.
  const loadedPlantId = useRef<string | null>(null);

  const use = useCallback((p: Plant | null) => {
    if (p && loadedPlantId.current && loadedPlantId.current !== p.id) {
      window.location.reload();
      return;
    }
    if (p) loadedPlantId.current = p.id;
    setPlant(p);
  }, []);

  // Start from the remembered plant so pages open as fast as before.
  useEffect(() => {
    if (loading) return;
    if (!userId) { setPlant(null); setPlants(null); setReady(true); return; }
    const saved = getSavedPlant();
    // A plant with its own categories waits for them; the original plant opens at once as before.
    if (saved && saved.userId === userId) { use(saved); setReady(isOriginalPlantCode(saved.code) || hasPlantCategoryConfig(saved.id)); }
    else { if (saved) clearPlant(); setPlant(null); setReady(false); }
  }, [userId, loading, use]);

  // Confirm it against what the server allows.
  useEffect(() => {
    if (!userId || role === null) return;
    let cancelled = false;
    setError(null);
    fetchMyPlants().then(async (list) => {
      if (cancelled) return;
      setPlants(list);
      const saved = getSavedPlant();
      const kept = saved && saved.userId === userId ? list.find((p) => p.id === saved.id) : undefined;
      // The remembered plant opens pages at once for speed; when the server no longer allows it,
      // drop what this browser cached for it before moving on.
      if (saved && !kept) {
        purgePlantStorage();
        const reconcileKey = plantKey("state");
        void import("@/lib/reconcile-store").then((m) => m.clearReconcileState(reconcileKey)).catch(() => {});
      }
      // Non-admins have exactly one assigned plant and go straight in.
      const next = kept ?? (role !== "admin" ? list[0] : undefined);
      if (next) {
        const shown = isOriginalPlantCode(next.code) || hasPlantCategoryConfig(next.id);
        savePlant(userId, next);
        use(next);
        try {
          const changed = await loadPlantCategories(next.id);
          if (cancelled) return;
          // Pages already on screen were drawn with the old categories.
          if (changed && shown) { window.location.reload(); return; }
        } catch (e) {
          if (cancelled) return;
          if (!shown) {
            setPlant(null);
            setError(e instanceof Error ? e.message : "Could not load this plant's categories");
          }
        }
      } else {
        clearPlant();
        if (loadedPlantId.current) { window.location.reload(); return; }
        setPlant(null);
      }
      setReady(true);
    }).catch((e: unknown) => {
      if (cancelled) return;
      setError(e instanceof Error ? e.message : "Could not load plants");
      setReady(true);
    });
    return () => { cancelled = true; };
  }, [userId, role, attempt, use]);

  const choose = useCallback((p: Plant, goTo?: string) => {
    if (!userId) return;
    savePlant(userId, p);
    window.location.assign(goTo ?? "/");
  }, [userId]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return (
    <PlantContext.Provider value={{ plant, plants, ready, canChoose: role === "admin", error, reload, choose }}>
      {children}
    </PlantContext.Provider>
  );
}

export function usePlant() {
  const ctx = useContext(PlantContext);
  if (!ctx) throw new Error("usePlant must be used inside PlantProvider");
  return ctx;
}

/** Holds a signed-in page back until a plant is in use. */
export function PlantGate({ children }: { children: ReactNode }) {
  const { user, loading, signOut } = useAuth();
  const { plant, ready, canChoose, error, reload } = usePlant();
  const navigate = useNavigate();
  const needsChoice = !loading && !!user && ready && !plant && canChoose && !error;

  useEffect(() => {
    if (needsChoice) navigate({ to: "/select-plant" });
  }, [needsChoice, navigate]);

  if (loading || !user) return <>{children}</>;
  if (!ready || needsChoice) return <div className="min-h-screen" />;
  if (!plant) {
    return (
      <div className="min-h-screen bg-background">
        <main className="max-w-2xl mx-auto px-4 sm:px-6 py-12 space-y-4">
          <Alert variant="destructive">
            <ShieldAlert className="h-4 w-4" />
            <AlertTitle>{error ? "Could not load your plant" : "No plant assigned"}</AlertTitle>
            <AlertDescription>
              {error
                ? "Please check your connection and try again."
                : "Your account is not assigned to a plant yet. Please contact an administrator."}
            </AlertDescription>
          </Alert>
          <div className="flex gap-2">
            {error ? <Button onClick={reload}>Try again</Button> : null}
            <Button variant="outline" onClick={async () => { await signOut(); navigate({ to: "/auth" }); }}>Sign out</Button>
          </div>
        </main>
      </div>
    );
  }
  return <>{children}</>;
}
