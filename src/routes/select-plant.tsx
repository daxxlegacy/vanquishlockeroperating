// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Building2, Lock, LogOut, Search } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { usePlant } from "@/lib/plant-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/select-plant")({
  head: () => ({ meta: [
    { name: "robots", content: "noindex, nofollow" },
    { title: "Select a plant — LockerOps" },
    { name: "description", content: "Choose which plant to manage in LockerOps." },
    { property: "og:title", content: "Select a plant — LockerOps" },
    { property: "og:description", content: "Choose which plant to manage in LockerOps." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: SelectPlantPage,
});

const fmt = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-US"));

function SelectPlantPage() {
  const { user, loading, signOut } = useAuth();
  const { plant, plants, ready, canChoose, error, reload, choose } = usePlant();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (loading) return;
    if (!user) navigate({ to: "/auth" });
    // Only admins choose a plant; everyone else goes straight to their own.
    else if (ready && !canChoose) navigate({ to: "/" });
  }, [user, loading, ready, canChoose, navigate]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = plants ?? [];
    return q ? list.filter((p) => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)) : list;
  }, [plants, query]);

  if (loading || !user || !ready || !canChoose) return <div className="min-h-screen" />;

  return (
    <div className="min-h-screen bg-background">
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-16">
        <div className="flex items-center gap-2 font-display font-bold text-lg">
          <div className="h-8 w-8 rounded-md bg-primary grid place-items-center">
            <Lock className="h-4 w-4 text-primary-foreground" />
          </div>
          LockerOps
        </div>
        <h1 className="mt-8 text-2xl sm:text-3xl font-bold font-display">Select a plant</h1>
        <p className="mt-1 text-sm text-muted-foreground">Choose the plant you want to work in. You can switch at any time from the Plant selector at the top of every page.</p>

        <div className="relative mt-6">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search plants"
            aria-label="Search plants"
            className="pl-9"
          />
        </div>

        {error ? (
          <div className="mt-6 rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm">
            <p className="font-medium">Could not load plants.</p>
            <Button size="sm" className="mt-3" onClick={reload}>Try again</Button>
          </div>
        ) : plants === null ? (
          <p className="mt-6 text-sm text-muted-foreground">Loading plants…</p>
        ) : plants.length === 0 ? (
          <p className="mt-6 text-sm text-muted-foreground">You don't have access to any plant yet. Please ask another administrator to give you access.</p>
        ) : shown.length === 0 ? (
          <p className="mt-6 text-sm text-muted-foreground">No plant matches "{query.trim()}".</p>
        ) : (
          <ul className="mt-6 grid gap-3">
            {shown.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => choose(p, "/")}
                  className="w-full text-left rounded-lg border bg-card p-4 sm:p-5 transition-colors hover:border-primary hover:bg-accent/40 focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring grid grid-cols-[auto_minmax(0,1fr)] gap-4 items-center"
                >
                  <div className="h-11 w-11 rounded-md bg-primary/10 text-primary grid place-items-center shrink-0">
                    <Building2 className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold truncate">{p.name}</span>
                      {plant?.id === p.id ? <span className="shrink-0 text-xs rounded-full bg-primary/10 text-primary px-2 py-0.5">Current</span> : null}
                    </div>
                    <div className="mt-1 text-sm text-muted-foreground flex flex-wrap gap-x-4 gap-y-0.5">
                      <span><span className="font-medium text-foreground tabular-nums">{fmt(p.lockerCount)}</span> lockers</span>
                      <span><span className="font-medium text-foreground tabular-nums">{fmt(p.occupantCount)}</span> occupants</span>
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-8 flex items-center gap-3 text-sm text-muted-foreground min-w-0">
          <span className="truncate">{user.email}</span>
          <Button variant="ghost" size="sm" className="shrink-0" onClick={async () => { await signOut(); navigate({ to: "/auth" }); }}>
            <LogOut className="h-4 w-4 mr-2" /> Sign out
          </Button>
        </div>
      </main>
    </div>
  );
}
