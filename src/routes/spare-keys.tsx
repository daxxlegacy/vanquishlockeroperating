// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { isManualPlant, plantCategories, plantCategoryLabel, spareKeyQtyTracked } from "@/lib/plant-categories";
import { KeyAvailabilityBadge, SpareKeyButtons, SpareKeyLogDialog, useSpareKeyActions } from "@/components/SpareKeyControls";
import { BulkSpareKeyTotalDialog } from "@/components/BulkSpareKeyTotalDialog";
import { keyCounts } from "@/lib/spare-key-qty";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PageGuard } from "@/components/PageGuard";
import { useEffect, useMemo, useState, memo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { AppHeader } from "@/components/AppHeader";
import { LockerDetail } from "@/components/LockerDetail";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription, DialogTrigger } from "@/components/ui/dialog";
import { Search, Key, Plus, Download, History, ListChecks } from "lucide-react";
import { getXLSX } from "@/lib/xlsx-lazy";
import { toast } from "sonner";
import { List, type RowComponentProps } from "react-window";
import { invalidateLockersCache } from "@/lib/lockers-cache";
import { useSpareKeysPage, fetchAllMatchingSpareKeys, SPARE_PAGE_SIZE, type SpareKeysQuery } from "@/lib/spare-keys-page";
import { TablePagination } from "@/components/TablePagination";
import { useDebounced } from "@/hooks/use-debounced";
import { KeyBadge, SPARE_KEY_SWATCH } from "@/components/KeyBadge";
import type { Database } from "@/integrations/supabase/types";

type Locker = Database["public"]["Tables"]["lockers"]["Row"];
type KeyStatus = Database["public"]["Enums"]["key_status"];

const ROW_HEIGHT = 40;
const VIEWPORT_HEIGHT = 600;
const COLS = [
  { key: "num", w: 140 },
  { key: "loc", w: 200 },
  { key: "spare", w: 220 },
];
const GRID_TEMPLATE = COLS.map((c) => `${c.w}px`).join(" ");
const GRID_TOTAL_WIDTH = COLS.reduce((s, c) => s + c.w, 0);
// Plants that count spare keys add Total / Taken / Available and the key actions.
const QTY_COLS = [{ key: "num", w: 120 }, { key: "loc", w: 180 }, { key: "spare", w: 190 }, { key: "total", w: 70 }, { key: "taken", w: 70 }, { key: "avail", w: 100 }, { key: "actions", w: 420 }];
const QTY_GRID_TEMPLATE = QTY_COLS.map((c) => `${c.w}px`).join(" ");
const QTY_GRID_TOTAL_WIDTH = QTY_COLS.reduce((s, c) => s + c.w, 0);
const SPARE_OPTIONS = [
  "missing",
  "available",
  "taken",
  "taken_for_cleaning",
] as const;

export const Route = createFileRoute("/spare-keys")({
  head: () => ({
    meta: [
      { name: "robots", content: "noindex, nofollow" },
      { title: "Spare Keys — LockerOps" },
      { name: "description", content: "Listing of every locker's spare key status, synced from the spare key sheet." },
      { property: "og:title", content: "Spare Keys — LockerOps" },
      { property: "og:description", content: "View and export locker spare key statuses." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (<PageGuard permission="page_spare_keys"><SpareKeysPage /></PageGuard>),
});

function SpareKeysPage() {
  const { user, role, loading } = useAuth();
  const navigate = useNavigate();
  const isAdmin = role === "admin";
  const [addOpen, setAddOpen] = useState(false);
  const [search, setSearch] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("search") ?? "";
  });
  const debouncedSearch = useDebounced(search, 300);
  const [spareFilter, setSpareFilter] = useState("all");
  const [locFilter, setLocFilter] = useState("all");
  // Plants that store the category on each locker can filter by it.
  const manualCategories = isManualPlant() ? plantCategories() : null;
  const [categoryFilter, setCategoryFilter] = useState("all");
  // Plants that count spare keys (never the original plant) get the counts, actions and log.
  const tracked = spareKeyQtyTracked();
  const [outOfKeys, setOutOfKeys] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const keyActions = useSpareKeyActions();
  const [selected, setSelected] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  useEffect(() => { if (!loading && !user) navigate({ to: "/auth" }); }, [user, loading, navigate]);

  const query: SpareKeysQuery = useMemo(
    () => ({ page, search: debouncedSearch, spareFilter, locFilter, ...(manualCategories ? { categoryFilter } : {}), ...(tracked && outOfKeys ? { outOfKeys: true } : {}) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page, debouncedSearch, spareFilter, locFilter, categoryFilter, tracked, outOfKeys],
  );
  const {
    rows, total, eligibleTotal, counts, locations, keys,
    loading: rowsLoading, refreshing,
  } = useSpareKeysPage(query, SPARE_PAGE_SIZE);
  const filtered = rows ?? [];

  useEffect(() => { setPage(1); }, [debouncedSearch, spareFilter, locFilter, categoryFilter, outOfKeys]);

  if (loading || !user) return <div className="min-h-screen" />;

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 py-8">
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <Key className="h-6 w-6 text-primary" />
              <h1 className="font-display text-3xl font-bold">Spare Keys</h1>
            </div>
            <p className="text-muted-foreground text-sm">
              {eligibleTotal.toLocaleString()} lockers with spare keys · {total.toLocaleString()} match
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              onClick={() => exportSpareKeysToExcel(query)}
              disabled={total === 0}
            >
              <Download className="h-4 w-4 mr-1" /> Export to Excel
            </Button>
            {tracked && isAdmin && (
              <>
                <Button variant="outline" onClick={() => setLogOpen(true)}><History className="h-4 w-4 mr-1" /> Key log</Button>
                <Button variant="outline" onClick={() => setBulkOpen(true)}><ListChecks className="h-4 w-4 mr-1" /> Bulk set total</Button>
              </>
            )}
            {isAdmin && (
              <Dialog open={addOpen} onOpenChange={setAddOpen}>
                <DialogTrigger asChild>
                  <Button><Plus className="h-4 w-4 mr-1" /> Add Spare Key Locker</Button>
                </DialogTrigger>
                <AddSpareKeyLockerDialog
                  existingLocations={locations}
                  onClose={() => setAddOpen(false)}
                  onCreated={() => { setAddOpen(false); invalidateLockersCache(); }}
                />
              </Dialog>
            )}
          </div>
        </div>

        {tracked && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4" data-testid="key-totals">
            {([
              ["Total keys", keys?.total, ""],
              ["Taken", keys?.taken, ""],
              ["Available", keys?.available, ""],
              ["Lockers with 0 available", keys?.outOfKeys, (keys?.outOfKeys ?? 0) > 0 ? "text-destructive" : ""],
            ] as const).map(([label, value, tone]) => (
              <Card key={label} className="p-3">
                <div className={`text-2xl font-bold font-display leading-tight tabular-nums ${tone}`}>{value == null ? "…" : value.toLocaleString()}</div>
                <div className="text-xs text-muted-foreground leading-tight">{label}</div>
              </Card>
            ))}
          </div>
        )}
        {tracked && keys && keys.unknownTotal > 0 && (
          <p className="text-xs text-muted-foreground mt-2">
            {keys.unknownTotal.toLocaleString()} locker{keys.unknownTotal === 1 ? " has" : "s have"} no total set yet (shown as "—") and {keys.unknownTotal === 1 ? "is" : "are"} not counted above.
          </p>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
          {SPARE_OPTIONS.map((k) => (
            <Card key={k} className="p-3 flex items-center gap-2">
              <span className={`h-2.5 w-2.5 rounded-full ${SPARE_KEY_SWATCH[k]}`} />
              <div>
                <div className="text-lg font-bold font-display leading-tight">{(counts[k] ?? 0).toLocaleString()}</div>
                <div className="text-[10px] text-muted-foreground capitalize leading-tight">{k.replace(/_/g, " ")}</div>
              </div>
            </Card>
          ))}
        </div>

        <Card className="p-4 mt-6 flex gap-3 flex-wrap items-center">
          <div className="relative flex-1 min-w-0 sm:min-w-[240px] w-full sm:w-auto">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search locker number, location…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>
          <Select value={spareFilter} onValueChange={setSpareFilter}>
            <SelectTrigger className="w-full sm:w-52"><SelectValue placeholder="Spare key" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All spare statuses</SelectItem>
              {SPARE_OPTIONS.map((s) => <SelectItem key={s} value={s} className="capitalize">{s.replace(/_/g, " ")}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={locFilter} onValueChange={setLocFilter}>
            <SelectTrigger className="w-full sm:w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All locations</SelectItem>
              {locations.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
            </SelectContent>
          </Select>
          {manualCategories && (
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-full sm:w-44" aria-label="Category"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {manualCategories.map((c) => <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {tracked && (
            <Button type="button" variant={outOfKeys ? "default" : "outline"} aria-pressed={outOfKeys} onClick={() => setOutOfKeys((v) => !v)}>
              Out of keys (0 available)
            </Button>
          )}
        </Card>


        <Card className="mt-4 overflow-hidden">
          {rowsLoading ? (
            <div className="p-6 space-y-2">{[...Array(8)].map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
          ) : (
            <>
              {/* Mobile: stacked card list */}
              <div className="sm:hidden divide-y">
                {filtered.length === 0 ? (
                  <div className="p-8 text-center text-muted-foreground text-sm">No lockers match these filters.</div>
                ) : (
                  <>
                    {filtered.map((l) => { const card = (
                      <button
                        type="button"
                        key={l.id}
                        onClick={() => setSelected(l.id)}
                        className="w-full text-left px-4 py-3 active:bg-muted/60 hover:bg-muted/40 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-base truncate">{l.locker_number}</div>
                            <div className="text-xs text-muted-foreground truncate">
                              {l.location}
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1">
                            <KeyBadge status={l.spare_key_status} />
                            {tracked && <KeyAvailabilityBadge locker={l} />}
                          </div>
                        </div>
                      </button>
                    );
                    // Plants that count keys put the key actions under the card, outside its button.
                    return tracked ? (
                      <div key={l.id}>
                        {card}
                        <div className="px-4 pb-3 empty:hidden">
                          <SpareKeyButtons locker={l} isAdmin={isAdmin} busy={keyActions.busyId === l.id} onTake={keyActions.take} onReturn={keyActions.giveBack} onSetTotal={keyActions.setTotal} onHistory={keyActions.history} />
                        </div>
                      </div>
                    ) : card; })}
                    <TablePagination page={page} pageSize={SPARE_PAGE_SIZE} total={total} loading={refreshing} onPageChange={setPage} label="lockers" />
                  </>
                )}
              </div>

              {/* Desktop / tablet: virtualized table */}
              <div className="hidden sm:block overflow-x-auto">
                <div style={{ minWidth: tracked ? QTY_GRID_TOTAL_WIDTH : GRID_TOTAL_WIDTH }}>
                  <div className="bg-muted/50 grid text-left text-xs uppercase font-semibold tracking-wide text-muted-foreground" style={{ gridTemplateColumns: tracked ? QTY_GRID_TEMPLATE : GRID_TEMPLATE }}>
                    <Th>Locker #</Th>
                    <Th>Location</Th>
                    
                    <Th>Spare Key Status</Th>
                    {tracked && (<><Th>Total</Th><Th>Taken</Th><Th>Available</Th><Th>Keys</Th></>)}
                  </div>
                  {filtered.length === 0 ? (
                    <div className="px-3 py-12 text-center text-muted-foreground text-sm">No lockers match these filters.</div>
                  ) : (
                    <List
                      rowComponent={SpareRow as any}
                      rowCount={filtered.length}
                      rowHeight={ROW_HEIGHT}
                      rowProps={{ rows: filtered, onPick: setSelected, tracked, isAdmin, busyId: keyActions.busyId, onTake: keyActions.take, onReturn: keyActions.giveBack, onSetTotal: keyActions.setTotal, onHistory: keyActions.history }}
                      style={{ height: Math.min(VIEWPORT_HEIGHT, filtered.length * ROW_HEIGHT + 4) }}
                    />
                  )}
                </div>
                <TablePagination page={page} pageSize={SPARE_PAGE_SIZE} total={total} loading={refreshing} onPageChange={setPage} label="lockers" />
              </div>
            </>
          )}
        </Card>

      </main>
      <LockerDetail lockerId={selected} open={!!selected} onClose={() => setSelected(null)} onUpdated={() => invalidateLockersCache()} mode="spare" />
      {tracked && keyActions.dialogs}
      {tracked && isAdmin && logOpen && <SpareKeyLogDialog open onClose={() => setLogOpen(false)} />}
      {tracked && isAdmin && bulkOpen && <BulkSpareKeyTotalDialog open onClose={() => setBulkOpen(false)} />}
    </div>
  );
}

async function exportSpareKeysToExcel(query: SpareKeysQuery) {
  // Stream every matching row from the server so the export isn't limited to
  // the page currently on screen.
  const rows = await fetchAllMatchingSpareKeys(query);
  const data = rows.map((l) => ({
    "Locker #": l.locker_number,
    Location: l.location,
    ...(isManualPlant() ? { Category: plantCategoryLabel(l.category) } : {}),
    "Spare Key Status": (l.spare_key_status ?? "unknown").replace(/_/g, " "),
    ...(spareKeyQtyTracked() ? (() => { const c = keyCounts(l); return { "Total Keys": c?.total ?? "", "Taken": c && c.total != null ? c.taken : "", "Available": c?.available ?? "" }; })() : {}),
  }));
  const XLSX = await getXLSX();
  const ws = XLSX.utils.json_to_sheet(data);
  ws["!cols"] = [{ wch: 14 }, { wch: 24 }, { wch: 22 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Spare Keys");
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `spare-keys-${stamp}.xlsx`);
  toast.success(`Exported ${rows.length.toLocaleString()} lockers`);
}

function Th({ children }: { children: React.ReactNode }) {
  return <div className="px-3 py-2.5">{children}</div>;
}

type SpareRowProps = {
  rows: Locker[]; onPick: (id: string) => void;
  tracked: boolean; isAdmin: boolean; busyId: string | null;
  onTake: (l: Locker) => void; onReturn: (l: Locker) => void; onSetTotal: (l: Locker) => void; onHistory: (l: Locker) => void;
};
const SpareRow = memo(function SpareRow({ index, style, rows, onPick, tracked, isAdmin, busyId, onTake, onReturn, onSetTotal, onHistory }: RowComponentProps<SpareRowProps>) {
  const l = rows[index];
  if (!l) return null;
  return (
    <div
      style={{ ...style, gridTemplateColumns: tracked ? QTY_GRID_TEMPLATE : GRID_TEMPLATE }}
      onClick={() => onPick(l.id)}
      className="grid items-center border-t hover:bg-muted/40 cursor-pointer text-sm"
    >
      <div className="px-3 truncate font-medium">{l.locker_number}</div>
      <div className="px-3 truncate">{l.location}</div>
      <div className="px-3"><KeyBadge status={l.spare_key_status} /></div>
      {tracked && (
        <>
          <div className="px-3 font-mono tabular-nums">{l.spare_key_total ?? "—"}</div>
          <div className="px-3 font-mono tabular-nums">{l.spare_key_total == null ? "—" : l.spare_key_taken}</div>
          <div className="px-3"><KeyAvailabilityBadge locker={l} /></div>
          <div className="px-3 overflow-hidden">
            <div className="flex flex-nowrap [&>div]:flex-nowrap">
              <SpareKeyButtons locker={l} isAdmin={isAdmin} busy={busyId === l.id} onTake={onTake} onReturn={onReturn} onSetTotal={onSetTotal} onHistory={onHistory} />
            </div>
          </div>
        </>
      )}
    </div>
  );
});



function AddSpareKeyLockerDialog({
  existingLocations,
  onClose,
  onCreated,
}: {
  existingLocations: string[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [form, setForm] = useState({
    locker_number: "",
    location: existingLocations[0] ?? "",
    
    spare_key_status: "available" as KeyStatus,
  });
  const [saving, setSaving] = useState(false);

  const trimmedNumber = form.locker_number.trim();
  const duplicate = false; // uniqueness is enforced by the database on insert

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const handleSave = async () => {
    if (!trimmedNumber) { toast.error("Locker number is required"); return; }
    if (!form.location.trim()) { toast.error("Location is required"); return; }
    if (duplicate) { toast.error(`Locker "${trimmedNumber}" already exists in the listing`); return; }
    setSaving(true);
    const { data: inserted, error } = await supabase.from("lockers").insert({
      locker_number: trimmedNumber,
      location: form.location.trim(),
      
      status: "empty",
      spare_key_status: form.spare_key_status,
    }).select().single();
    setSaving(false);
    if (error) {
      toast.error(error.message.toLowerCase().includes("duplicate")
        ? `Locker "${trimmedNumber}" already exists in the listing`
        : error.message);
      return;
    }
    if (inserted) {
      try {
        const { syncMetadataToOccupancy } = await import("@/lib/occupancy-sync");
        await syncMetadataToOccupancy(inserted);
      } catch { /* non-fatal */ }
    }
    toast.success(`Spare key locker ${trimmedNumber} added`);
    onCreated();
  };

  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle className="font-display flex items-center gap-2">
          <Key className="h-5 w-5 text-primary" /> Add spare key locker
        </DialogTitle>
        <DialogDescription>
          New entries appear in the listing immediately and are auto-sorted by locker number.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4 py-2">
        <div>
          <Label>Locker Number *</Label>
          <Input
            value={form.locker_number}
            onChange={(e) => set("locker_number", e.target.value)}
            placeholder={isManualPlant() ? "e.g. 1A, B13, AA1" : "e.g. 1A, M16, LK01"}
            className={`font-mono ${duplicate ? "border-destructive" : ""}`}
            autoFocus
          />
          {duplicate && (
            <p className="text-xs text-destructive mt-1">
              "{trimmedNumber}" already exists in the listing.
            </p>
          )}
        </div>
        <div>
          <Label>Location *</Label>
          <Input
            value={form.location}
            onChange={(e) => set("location", e.target.value)}
            list="spare-loc-list"
            placeholder="e.g. Building A"
          />
          <datalist id="spare-loc-list">
            {existingLocations.map((l) => <option key={l} value={l} />)}
          </datalist>
        </div>
        <div>
          <Label>Spare Key Status</Label>
          <Select value={form.spare_key_status} onValueChange={(v) => set("spare_key_status", v as KeyStatus)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {SPARE_OPTIONS.map((s) => (
                <SelectItem key={s} value={s} className="capitalize">{s.replace(/_/g, " ")}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button onClick={handleSave} disabled={saving || !!duplicate || !trimmedNumber}>
          {saving ? "Adding…" : "Add Locker"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
