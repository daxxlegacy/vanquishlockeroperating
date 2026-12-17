// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { plantKey } from "@/lib/plant";
import { isManualPlant, plantCategories, plantCategoryLabel, sharedLockersAllowed, spareKeyQtyTracked } from "@/lib/plant-categories";
import { looksLikeNationalId, sharedBadgeLabel } from "@/lib/shared-locker-rules";
import { isOutOfKeys, keysLabel } from "@/lib/spare-key-qty";
import { fetchActiveSharers } from "@/lib/locker-sharers";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/StatusBadge";
import { PageGuard } from "@/components/PageGuard";
import { useEffect, useMemo, useState, memo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { AppHeader } from "@/components/AppHeader";
import { LockerDetail } from "@/components/LockerDetail";


import { useIsMobile } from "@/hooks/use-mobile";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Search, Plus, Download, FilterX } from "lucide-react";
import { toast } from "sonner";
import { getXLSX } from "@/lib/xlsx-lazy";
import { List, type RowComponentProps } from "react-window";
import { parseBatchIntake, formatBatchIntake } from "@/lib/locker-utils";
import { downloadCsv } from "@/lib/csv-export";
import { NationalIdCell } from "@/components/NationalIdCell";
import { maskNationalId, fullyMaskNationalId, confirmNidExport, fetchFullNationalIds, useCanRevealNationalId } from "@/lib/national-id";
import { DeleteLocationDialog } from "@/components/DeleteLocationDialog";
import { DeleteLockerByNumberDialog } from "@/components/DeleteLockerByNumberDialog";
import { LOCKER_STATUSES, STATUS_LABEL, STATUS_SWATCH, type LockerStatus } from "@/lib/locker-status";
import { invalidateLockersCache, patchLockersInCache } from "@/lib/lockers-cache";
import {
  useLockersPage, useLockerFacets, invalidateLockerFacets, fetchAllMatchingLockers,
  PAGE_SIZE, type LockersQuery,
} from "@/lib/lockers-page";
import { TablePagination } from "@/components/TablePagination";
import { useDebounced } from "@/hooks/use-debounced";
import { useBatchIntakeWarningSet } from "@/lib/batch-intake-warnings";
import { AlertTriangle } from "lucide-react";
import { ColumnFilter } from "@/components/ColumnFilter";
import { SortHeader, type SortState } from "@/components/SortHeader";
import {
  encodeFilterState, decodeFilterState, writeFilterParam, readFilterParam,
  colFiltersToObj, objToColFilters, cycleSort,
} from "@/lib/url-filter-state";
import type { Database } from "@/integrations/supabase/types";
import { newLockerPayload, normalizedNewLockerNumber, validNewLockerNumber } from "@/lib/add-locker";

type Locker = Database["public"]["Tables"]["lockers"]["Row"];

const ROW_HEIGHT = 40;
const VIEWPORT_HEIGHT = 640;
const COLS = [
  { key: "num", w: 100 },
  { key: "loc", w: 180 },
  { key: "key_lock", w: 160 },
  { key: "badge", w: 120 },
  { key: "nid", w: 150 },
  { key: "emp", w: 260 },
  { key: "work", w: 150 },
  { key: "status", w: 140 },
  { key: "batch", w: 120 },
];
const GRID_TEMPLATE = COLS.map((c) => `${c.w}px`).join(" ");
const GRID_TOTAL_WIDTH = COLS.reduce((s, c) => s + c.w, 0);
const LOCKERS_FILTER_STORAGE_KEY = "lockerops.lockers.filters";

type LockerFilterState = {
  search: string;
  statusFilter: string;
  locFilter: string;
  keyLockFilter: string;
  missingNidFilter: boolean;
  missingBadgeFilter: boolean;
};

const DEFAULT_LOCKER_FILTERS: LockerFilterState = {
  search: "",
  statusFilter: "all",
  locFilter: "all",
  keyLockFilter: "all",
  missingNidFilter: false,
  missingBadgeFilter: false,
};

function readLockerFilters(): LockerFilterState {
  if (typeof window === "undefined") return DEFAULT_LOCKER_FILTERS;
  try {
    const stored = window.localStorage.getItem(plantKey(LOCKERS_FILTER_STORAGE_KEY));
    if (!stored) return DEFAULT_LOCKER_FILTERS;
    const parsed = JSON.parse(stored) as Partial<LockerFilterState>;
    return { ...DEFAULT_LOCKER_FILTERS, ...parsed };
  } catch {
    return DEFAULT_LOCKER_FILTERS;
  }
}

function writeLockerFilters(filters: LockerFilterState) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(plantKey(LOCKERS_FILTER_STORAGE_KEY), JSON.stringify(filters));
  } catch {
    // Ignore storage failures so filters still work normally for the current session.
  }
}

export const Route = createFileRoute("/lockers")({
  head: () => ({
    meta: [
      { name: "robots", content: "noindex, nofollow" },
      { title: "Lockers — LockerOps" },
      { property: "og:title", content: "Lockers — LockerOps" },
      { property: "og:description", content: "Search and manage locker inventory and assigned employees." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "description", content: "Searchable, filterable table of every locker and assigned employee." },
    ],
  }),
  component: () => (<PageGuard permission="page_lockers"><LockersPage /></PageGuard>),
});

function LockersPage() {
  const { user, role, loading } = useAuth();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounced(search, 300);
  const [statusFilter, setStatusFilter] = useState("all");
  const [locFilter, setLocFilter] = useState("all");
  const [keyLockFilter, setKeyLockFilter] = useState("all");
  // Plants that store the category on each locker can filter by it.
  const manualCategories = isManualPlant() ? plantCategories() : null;
  const [categoryFilter, setCategoryFilter] = useState("all");
  // Shared lockers exist only in plants that allow them; elsewhere the filter is never shown or sent.
  const allowShared = sharedLockersAllowed();
  const [sharedFilter, setSharedFilter] = useState(false);
  // Where a sharer can be found by national ID, an ID typed into search is never saved or put in the address bar.
  const rememberedSearch = allowShared && looksLikeNationalId(search) ? "" : search;
  const [missingNidFilter, setMissingNidFilter] = useState(false);
  const [missingBadgeFilter, setMissingBadgeFilter] = useState(false);
  const [filtersHydrated, setFiltersHydrated] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [page, setPage] = useState(1);


  const [addOpen, setAddOpen] = useState(false);
  const isMobile = useIsMobile();
  const { set: batchWarnings, store: batchWarningStore } = useBatchIntakeWarningSet();

  useEffect(() => { if (!loading && !user) navigate({ to: "/auth" }); }, [user, loading, navigate]);

  // Excel-style per-column checkbox filters — only for low-cardinality columns
  // whose values come from server-side DISTINCT facets.
  const [colFilters, setColFilters] = useState<Record<string, Set<string>>>({});
  const setColFilter = (k: string) => (next: Set<string>) =>
    setColFilters((cur) => ({ ...cur, [k]: next }));

  // Click-to-sort state (single column at a time, cycles asc → desc → none).
  const [sort, setSort] = useState<SortState>(null);
  const onCycleSort = (col: string) => setSort((cur) => cycleSort(cur, col));

  useEffect(() => {
    // URL takes precedence over localStorage so shared links work.
    const urlState = decodeFilterState(readFilterParam());
    if (urlState) {
      if (urlState.q !== undefined) setSearch(urlState.q);
      const x = urlState.x ?? {};
      setStatusFilter(x.status ?? "all");
      setLocFilter(x.loc ?? "all");
      setKeyLockFilter(x.keyLock ?? "all");
      setMissingNidFilter(x.missingNid === "true");
      setMissingBadgeFilter(x.missingBadge === "true");
      setColFilters(objToColFilters(urlState.cf));
      setSort(urlState.sort ?? null);
    } else {
      const stored = readLockerFilters();
      setSearch(stored.search);
      setStatusFilter(stored.statusFilter);
      setLocFilter(stored.locFilter);
      setKeyLockFilter(stored.keyLockFilter);
      setMissingNidFilter(stored.missingNidFilter);
      setMissingBadgeFilter(stored.missingBadgeFilter);
    }
    setFiltersHydrated(true);
  }, []);

  useEffect(() => {
    if (!filtersHydrated) return;
    writeLockerFilters({ search: rememberedSearch, statusFilter, locFilter, keyLockFilter, missingNidFilter, missingBadgeFilter });
  }, [filtersHydrated, rememberedSearch, statusFilter, locFilter, keyLockFilter, missingNidFilter, missingBadgeFilter]);

  // Server-side DISTINCT lists for the dropdowns (cached, refreshed rarely).
  const facets = useLockerFacets();
  const locations = facets.locations;
  const keyLocks = facets.keyLocks;
  const customStatuses = facets.customStatuses;

  const statusIn = useMemo(() => Array.from(colFilters.status ?? []), [colFilters.status]);
  const locationIn = useMemo(() => Array.from(colFilters.loc ?? []), [colFilters.loc]);

  const query: LockersQuery = useMemo(() => ({
    page,
    search: debouncedSearch,
    statusFilter,
    locFilter,
    keyLockFilter,
    ...(manualCategories ? { categoryFilter } : {}),
    ...(allowShared && sharedFilter ? { sharedOnly: true } : {}),
    missingNid: missingNidFilter,
    missingBadge: missingBadgeFilter,
    statusIn,
    locationIn,
    sortCol: sort?.col ?? "num",
    sortDir: sort?.dir ?? "asc",
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [page, debouncedSearch, statusFilter, locFilter, keyLockFilter, categoryFilter, allowShared, sharedFilter, missingNidFilter, missingBadgeFilter, statusIn, locationIn, sort]);

  const {
    rows: pageRows, total, missingNid: missingNidCount, missingBadge: missingBadgeCount,
    loading: rowsLoading, refreshing, stale, refresh,
  } = useLockersPage(query, PAGE_SIZE);

  const filtered = pageRows ?? [];

  // Reset to the first page whenever the result set changes shape.
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, locFilter, keyLockFilter, categoryFilter, sharedFilter, missingNidFilter, missingBadgeFilter, statusIn, locationIn, sort]);

  // Mirror current filter/sort state into the URL ?f= param for sharing.
  useEffect(() => {
    if (!filtersHydrated) return;
    const x: Record<string, string> = { status: statusFilter, loc: locFilter, keyLock: keyLockFilter };
    if (missingNidFilter) x.missingNid = "true";
    if (missingBadgeFilter) x.missingBadge = "true";
    const encoded = encodeFilterState({
      cf: colFiltersToObj(colFilters),
      q: rememberedSearch,
      sort,
      x,
    });
    writeFilterParam(encoded);
  }, [filtersHydrated, colFilters, rememberedSearch, sort, statusFilter, locFilter, keyLockFilter, missingNidFilter, missingBadgeFilter]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement &&
        !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  const hasAnyFilter =
    !!search ||
    statusFilter !== "all" ||
    locFilter !== "all" ||
    keyLockFilter !== "all" ||
    categoryFilter !== "all" ||
    sharedFilter ||
    missingNidFilter ||
    missingBadgeFilter ||
    sort !== null ||
    Object.values(colFilters).some((s) => s.size > 0);

  const clearAllFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setLocFilter("all");
    setKeyLockFilter("all");
    setCategoryFilter("all");
    setSharedFilter(false);
    setMissingNidFilter(false);
    setMissingBadgeFilter(false);
    setColFilters({});
    setSort(null);
  };



  const canRevealNid = useCanRevealNationalId();

  const buildExportRows = async () => {
    // Exports must cover every matching row, not just the current page — stream
    // them from the server in chunks and discard afterwards.
    const all = await fetchAllMatchingLockers(query);
    const nidMap = canRevealNid ? await fetchFullNationalIds("lockers", all.map((l) => l.id)) : new Map<string, string>();
    // Plants with shared lockers get a "Shared" column and one row per person: the sharer's
    // row follows the locker's own row. A sharer's national ID is always masked in the file.
    const sharersByLocker = new Map<string, Awaited<ReturnType<typeof fetchActiveSharers>>>();
    if (allowShared && all.some((l) => l.is_shared && l.sharer_count > 0)) {
      for (const s of await fetchActiveSharers()) {
        const list = sharersByLocker.get(s.locker_id);
        if (list) list.push(s); else sharersByLocker.set(s.locker_id, [s]);
      }
    }
    return all.flatMap((l) => {
      const status = (l.custom_status ?? "").trim() || (STATUS_LABEL[l.status as LockerStatus] ?? l.status);
      const own = {
        "Locker Number": l.locker_number,
        "Location": l.location,
        ...(manualCategories ? { "Category": plantCategoryLabel(l.category) } : {}),
        ...(allowShared ? { "Shared": l.is_shared ? (sharedBadgeLabel(l) ?? "Shared") + " · main occupant" : "" } : {}),
        "Key Lock": l.key_lock ?? "",
        "Badge Number": l.badge_number ?? "",
        "National ID": canRevealNid ? (nidMap.get(l.id) ?? maskNationalId(l.national_id)) : fullyMaskNationalId(l.national_id),
        "Employee Name": l.employee_name ?? "",
        "Work Location": l.work_location ?? "",
        "Status": status,
        "Custom Status": l.custom_status ?? "",
        "Batch Intake": formatBatchIntake(l.batch_intake),
        "Remark": l.remark ?? "",
      };
      const sharerRows = (sharersByLocker.get(l.id) ?? []).map((s) => ({
        ...own,
        "Shared": (sharedBadgeLabel(l) ?? "Shared") + " · sharer",
        "Badge Number": s.badge_number,
        "National ID": canRevealNid ? maskNationalId(s.national_id) : fullyMaskNationalId(s.national_id),
        "Employee Name": s.employee_name,
        "Work Location": s.work_location ?? "",
        "Batch Intake": formatBatchIntake(s.added_at.slice(0, 10)),
        "Remark": "",
      }));
      return [own, ...sharerRows];
    });
  };


  const filterTag = () => {
    const parts: string[] = [];
    if (statusFilter !== "all") parts.push(statusFilter);
    if (locFilter !== "all") parts.push(locFilter.replace(/\s+/g, "_"));
    if (keyLockFilter !== "all") parts.push((keyLockFilter === "__none__" ? "no-key-lock" : keyLockFilter).replace(/\s+/g, "_"));
    return parts.length ? `_${parts.join("-")}` : "";
  };

  const exportCsv = async () => {
    if (total === 0) { toast.error("Nothing to export with the current filters"); return; }
    if (!confirmNidExport()) return;
    const rows = await buildExportRows();
    downloadCsv(`lockers${filterTag()}_${new Date().toISOString().slice(0, 10)}.csv`, rows);
    toast.success(`Exported ${rows.length.toLocaleString()} rows`);
  };

  const exportXlsx = async () => {
    if (total === 0) { toast.error("Nothing to export with the current filters"); return; }
    if (!confirmNidExport()) return;
    const rows = await buildExportRows();
    const XLSX = await getXLSX();
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Lockers");

    // Auto-width columns
    const headers = Object.keys(rows[0] ?? {});
    ws["!cols"] = headers.map((h) => {
      const maxLen = Math.max(
        h.length,
        ...rows.map((r) => String(r[h as keyof typeof rows[0]] ?? "").length)
      );
      return { wch: maxLen + 2 };
    });

    // Bold header with dark background and white text
    const range = XLSX.utils.decode_range(ws["!ref"] ?? "A1");
    const headerColor = "1E293B";
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r: 0, c });
      const cell = ws[addr];
      if (cell) {
        cell.s = {
          font: { bold: true, color: { rgb: "FFFFFF" } },
          fill: { fgColor: { rgb: headerColor } },
        };
      }
    }

    XLSX.writeFile(wb, `LockerOps_lockers${filterTag()}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    toast.success(`Exported ${rows.length.toLocaleString()} rows`);
  };

  if (loading || !user) return <div className="min-h-screen" />;

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 py-8">
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <h1 className="font-display text-3xl font-bold">Lockers</h1>
            <p className="text-muted-foreground text-sm mt-1">
              {facets.total.toLocaleString()} total · {total.toLocaleString()} match
            </p>
          </div>
          {role === "admin" && (
            <div className="flex gap-2 flex-wrap">
              <Dialog open={addOpen} onOpenChange={setAddOpen}>
                <DialogTrigger asChild>
                  <Button><Plus className="h-4 w-4 mr-1" /> Add Locker</Button>
                </DialogTrigger>
                <AddLockerDialog
                  open={addOpen}
                  onClose={() => setAddOpen(false)}
                  onCreated={() => { setAddOpen(false); invalidateLockersCache(); invalidateLockerFacets(); }}
                  existingLocations={locations}
                  existingKeyLocks={keyLocks}
                />
              </Dialog>
              <DeleteLockerByNumberDialog onDeleted={() => { invalidateLockersCache(); invalidateLockerFacets(); }} />
              <DeleteLocationDialog
                locations={locations}
                onDeleted={() => { invalidateLockersCache(); invalidateLockerFacets(); }}
              />
            </div>
          )}
        </div>

        <Card className="p-4 mt-6 flex gap-3 flex-wrap">
          <div className="relative flex-1 min-w-0 sm:min-w-[240px] w-full sm:w-auto">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input ref={searchInputRef} placeholder={allowShared ? "Search locker, employee, badge, key lock, sharer…" : "Search locker, employee, badge, key lock…"} value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
            {!search && (
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none hidden sm:inline">
                Press / to search
              </span>
            )}
          </div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-full sm:w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {LOCKER_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>
              ))}
              {customStatuses.length > 0 && (
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Custom</div>
              )}
              {customStatuses.map((c) => (
                <SelectItem key={`custom:${c}`} value={`custom:${c}`}>{c}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={locFilter} onValueChange={setLocFilter}>
            <SelectTrigger className="w-full sm:w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All locations</SelectItem>
              {locations.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={keyLockFilter} onValueChange={setKeyLockFilter}>
            <SelectTrigger className="w-full sm:w-48"><SelectValue placeholder="Key lock" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All key locks</SelectItem>
              <SelectItem value="__none__">No key lock</SelectItem>
              {keyLocks.map((k) => <SelectItem key={k} value={k}>{k}</SelectItem>)}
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

          {allowShared && (
            <Button variant={sharedFilter ? "default" : "outline"} aria-pressed={sharedFilter} onClick={() => setSharedFilter((v) => !v)}>
              Shared lockers
            </Button>
          )}
          <Button
            variant={missingNidFilter ? "default" : "outline"}
            onClick={() => setMissingNidFilter((v) => !v)}
          >
            Missing NID ({missingNidCount})
          </Button>
          <Button
            variant={missingBadgeFilter ? "default" : "outline"}
            onClick={() => setMissingBadgeFilter((v) => !v)}
          >
            Missing Badge ({missingBadgeCount})
          </Button>
          {role === "admin" && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" disabled={total === 0}>
                  <Download className="h-4 w-4 mr-1.5" /> Export
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={exportXlsx}>Excel (.xlsx)</DropdownMenuItem>
                <DropdownMenuItem onClick={exportCsv}>CSV (.csv)</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            variant="outline"
            onClick={clearAllFilters}
            disabled={!hasAnyFilter}
            title="Clear all filters, search, and sorting"
          >
            <FilterX className="h-4 w-4 mr-1.5" /> Clear filters
          </Button>
        </Card>

        {batchWarnings.size > 0 && (
          <div className="mt-4 rounded-md border border-warning/50 bg-warning/10 px-4 py-3 text-sm flex items-start gap-3">
            <AlertTriangle className="h-4 w-4 text-warning mt-0.5 shrink-0" />
            <div className="flex-1">
              <div className="font-medium">
                {batchWarnings.size.toLocaleString()} locker{batchWarnings.size === 1 ? "" : "s"} are missing a batch intake date
              </div>
              <div className="text-xs text-muted-foreground">
                From the most recent upload{batchWarningStore?.filename ? ` (${batchWarningStore.filename})` : ""} — affected rows are highlighted in amber.
              </div>
            </div>
          </div>
        )}

        {stale && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-4 py-2 text-sm">
            <span>New updates are available for other pages of this list.</span>
            <Button size="sm" variant="outline" onClick={refresh}>Refresh</Button>
          </div>
        )}

        <Card className="mt-4 overflow-hidden">
          {rowsLoading ? (
            <div className="p-6 space-y-2">{[...Array(8)].map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
          ) : isMobile ? (
            <>
              <MobileLockerList rows={filtered} onPick={setSelected} warnings={batchWarnings} />
              <TablePagination page={page} pageSize={PAGE_SIZE} total={total} loading={refreshing} onPageChange={setPage} label="lockers" />
            </>
          ) : (
            <div className="overflow-x-auto">
              <div style={{ minWidth: GRID_TOTAL_WIDTH }}>
                <div className="bg-muted/50 grid text-left text-xs uppercase font-semibold tracking-wide text-muted-foreground" style={{ gridTemplateColumns: GRID_TEMPLATE }}>
                  <Th><SortHeader label="Locker #" col="num" sort={sort} onCycle={onCycleSort} /></Th>
                  <Th><SortHeader label="Location" col="loc" sort={sort} onCycle={onCycleSort} /> <ColumnFilter label="Location" values={locations} selected={colFilters.loc ?? new Set()} onChange={setColFilter("loc")} /></Th>
                  <Th><SortHeader label="Key Lock" col="key_lock" sort={sort} onCycle={onCycleSort} /></Th>
                  <Th><SortHeader label="Badge" col="badge" sort={sort} onCycle={onCycleSort} /></Th>
                  <Th><SortHeader label="National ID" col="nid" sort={sort} onCycle={onCycleSort} /></Th>
                  <Th><SortHeader label="Employee" col="emp" sort={sort} onCycle={onCycleSort} /></Th>
                  <Th><SortHeader label="Work Location" col="work" sort={sort} onCycle={onCycleSort} /></Th>
                  <Th><SortHeader label="Status" col="status" sort={sort} onCycle={onCycleSort} /> <ColumnFilter label="Status" values={LOCKER_STATUSES as unknown as string[]} selected={colFilters.status ?? new Set()} onChange={setColFilter("status")} /></Th>
                  <Th><SortHeader label="Batch" col="batch" sort={sort} onCycle={onCycleSort} /></Th>
                </div>
                {filtered.length === 0 ? (
                  <div className="px-3 py-12 text-center text-muted-foreground text-sm">No lockers match these filters.</div>
                ) : (
                  <List
                    rowComponent={LockerRow as any}
                    rowCount={filtered.length}
                    rowHeight={ROW_HEIGHT}
                    rowProps={{ rows: filtered, onPick: setSelected, warnings: batchWarnings, trackKeys: spareKeyQtyTracked() }}
                    style={{ height: Math.min(VIEWPORT_HEIGHT, filtered.length * ROW_HEIGHT + 4) }}
                  />
                )}
              </div>
              <TablePagination page={page} pageSize={PAGE_SIZE} total={total} loading={refreshing} onPageChange={setPage} label="lockers" />
            </div>
          )}
        </Card>

      </main>
      <LockerDetail lockerId={selected} open={!!selected} onClose={() => setSelected(null)} onUpdated={() => invalidateLockersCache()} />
    </div>
  );
}

// ---------- Mobile card list ----------
function MobileLockerList({
  rows,
  onPick,
  warnings,
}: {
  rows: Locker[];
  onPick: (id: string) => void;
  warnings: Set<string>;
}) {
  const canRevealNid = useCanRevealNationalId();
  const trackKeys = spareKeyQtyTracked();
  if (rows.length === 0) {
    return <div className="p-8 text-center text-muted-foreground text-sm">No lockers match these filters.</div>;
  }
  const CAP = 200;
  const shown = rows.slice(0, CAP);
  return (
    <div className="divide-y">
      {shown.map((l) => {
        const flagged = warnings.has(l.locker_number.trim().toUpperCase());
        return (
          <button
            type="button"
            key={l.id}
            onClick={() => onPick(l.id)}
            className={`w-full text-left px-4 py-3 active:bg-muted/60 hover:bg-muted/40 transition-colors ${flagged ? "bg-warning/10" : ""}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {flagged && <AlertTriangle className="h-3.5 w-3.5 text-warning shrink-0" aria-hidden />}
                  <span className="font-semibold text-base truncate">{l.locker_number}</span>
                  {l.is_shared && <Badge variant="secondary" className="shrink-0 text-[10px] px-1.5 py-0">{sharedBadgeLabel(l)}</Badge>}
                </div>
                <div className="text-xs text-muted-foreground truncate">{l.location}</div>
              </div>
              <StatusBadge status={l.status} customStatus={l.custom_status} />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <MobileField label="Employee" value={l.employee_name} wide />
              <MobileField label="Badge" value={l.badge_number} />
              <MobileField label="National ID" value={(canRevealNid ? maskNationalId(l.national_id) : fullyMaskNationalId(l.national_id)) || undefined} />
              <MobileField label="Key Lock" value={l.key_lock} />
              {trackKeys && keysLabel(l) && <MobileField label="Keys" value={keysLabel(l)?.replace(/^Keys: /, "")} />}
              <MobileField label="Work" value={l.work_location} />
              <MobileField label="Batch" value={formatBatchIntake(l.batch_intake)} />
            </div>
          </button>
        );
      })}
      {rows.length > CAP && (
        <div className="p-3 text-center text-xs text-muted-foreground">
          Showing first {CAP} of {rows.length.toLocaleString()}. Narrow the filters to see more.
        </div>
      )}
    </div>
  );
}

function MobileField({ label, value, wide }: { label: string; value: string | null | undefined; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : ""}>
      <span className="text-muted-foreground">{label}: </span>
      <span className="font-medium break-words">{value && value.trim() !== "" ? value : "—"}</span>
    </div>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return <div className="px-3 py-2.5">{children}</div>;
}


type LockerRowProps = { rows: Locker[]; onPick: (id: string) => void; warnings: Set<string>; trackKeys: boolean };
const LockerRow = memo(function LockerRow({ index, style, rows, onPick, warnings, trackKeys }: RowComponentProps<LockerRowProps>) {
  const l = rows[index];
  const flagged = warnings.has(l.locker_number.trim().toUpperCase());
  return (
    <div
      style={{ ...style, gridTemplateColumns: GRID_TEMPLATE }}
      onClick={() => onPick(l.id)}
      className={`grid items-center border-t hover:bg-muted/40 cursor-pointer text-sm ${flagged ? "bg-warning/10 hover:bg-warning/15" : ""}`}
      title={flagged ? "Batch intake date could not be parsed in the most recent upload" : undefined}
    >
      <div className="px-3 truncate font-medium flex items-center gap-1.5">
        {flagged && <AlertTriangle className="h-3.5 w-3.5 text-warning shrink-0" aria-hidden />}
        <span className="truncate">{l.locker_number}</span>
        {l.is_shared && <Badge variant="secondary" className="shrink-0 text-[10px] px-1.5 py-0">{sharedBadgeLabel(l)}</Badge>}
      </div>
      <div className="px-3 truncate" title={l.location}>{l.location}</div>
      {trackKeys && keysLabel(l) ? (
        <div className="px-3 text-xs text-muted-foreground leading-tight min-w-0" title={`${l.key_lock ?? ""} · ${keysLabel(l)}`}>
          <div className="truncate">{l.key_lock ?? "—"}</div>
          <div className={`truncate ${isOutOfKeys(l) ? "text-destructive font-medium" : "text-foreground"}`}>{keysLabel(l)}</div>
        </div>
      ) : (
      <div className="px-3 truncate text-xs text-muted-foreground" title={l.key_lock ?? ""}>{l.key_lock ?? "—"}</div>
      )}
      <div className="px-3 truncate text-muted-foreground" title={l.badge_number ?? ""}>{l.badge_number ?? "—"}</div>
      <div className="px-3 truncate text-xs text-muted-foreground" onClick={(e) => e.stopPropagation()}><NationalIdCell value={l.national_id} recordId={l.id} table="lockers" /></div>
      <div className="px-3 truncate text-muted-foreground" title={l.employee_name ?? ""}>{l.employee_name ?? <span className="text-muted-foreground italic">{STATUS_LABEL[l.status as LockerStatus] ?? "—"}</span>}</div>
      <div className="px-3 truncate text-muted-foreground" title={l.work_location ?? ""}>{l.work_location ?? "—"}</div>
      <div className="px-3"><StatusBadge status={l.status} customStatus={l.custom_status} /></div>
      <div className={`px-3 truncate text-xs ${flagged ? "text-warning font-medium" : "text-muted-foreground"}`}>
        {formatBatchIntake(l.batch_intake) || (flagged ? "missing" : "")}
      </div>
    </div>
  );
});

// ---------- Add Locker Dialog (manual entry) ----------
function AddLockerDialog({
  open, onClose, onCreated, existingLocations, existingKeyLocks,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  existingLocations: string[];
  existingKeyLocks: string[];
}) {
  const [number, setNumber] = useState("");
  const [location, setLocation] = useState("");
  const [keyLock, setKeyLock] = useState("none");
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // Plants that store the category ask for it here; the first one (Full Locker) is the default.
  const manualCategories = isManualPlant() ? plantCategories() : null;
  const defaultCategory = manualCategories?.[0]?.code ?? "main";
  const [category, setCategory] = useState<string>(defaultCategory);
  // Every new locker starts as the default category, whatever was picked for the previous one.
  useEffect(() => { if (open) setCategory(defaultCategory); }, [open, defaultCategory]);
  // A plant with no lockers yet has no locations to pick from, so its first one is typed in.
  const firstLocation = existingLocations.filter(Boolean).length === 0;

  const handleSave = async () => {
    if (saving) return;
    const normalized = normalizedNewLockerNumber(number);
    const rentedLabel = plantCategoryLabel("rented");
    if (manualCategories && (category === "nationgate" || normalized.includes("-")) && !(category === "nationgate" && validNewLockerNumber(normalized, category))) {
      const label = plantCategoryLabel("nationgate");
      setErrorMessage(category === "nationgate" ? `A ${label} number is P7- followed by 4 digits, for example P7-0749` : manualCategories.some((c) => c.code === "nationgate") ? `A number with a hyphen is for ${label} only` : "Enter a valid locker number, for example 12A or AA01");
      return;
    }
    if (!validNewLockerNumber(normalized, manualCategories ? category : undefined)) {
      setErrorMessage(manualCategories && /^[0-9]+$/.test(normalized)
        ? (category === "rented" ? `A ${rentedLabel} number has exactly 3 digits, for example 001` : `A number made of digits only is for ${rentedLabel}; add a letter, for example 12A`)
        : category === "rented" && manualCategories ? `A ${rentedLabel} number has exactly 3 digits, for example 001` : "Enter a valid locker number, for example 12A or AA01");
      return;
    }
    if (firstLocation ? !location.trim() : !existingLocations.includes(location)) {
      setErrorMessage("Location is required");
      return;
    }
    if (keyLock !== "none" && !existingKeyLocks.includes(keyLock)) return;
    setSaving(true);
    setErrorMessage(null);
    try {
      const { data: existing, error: lookupError } = await supabase.from("lockers")
        .select("id").ilike("locker_number", normalized).limit(1);
      if (lookupError) throw lookupError;
      if (existing?.length) {
        setErrorMessage(`Locker ${normalized} already exists`);
        return;
      }
      const { data: inserted, error } = await supabase.from("lockers")
        .insert(newLockerPayload(normalized, location.trim(), keyLock === "none" ? null : keyLock, manualCategories ? category : undefined))
        .select("*").single();
      if (error) {
        if (error.code === "23505") {
          setErrorMessage(`Locker ${normalized} already exists`);
          return;
        }
        throw error;
      }
      if (!inserted) throw new Error("Locker could not be added");
      patchLockersInCache([inserted]);
      toast.success(`Locker ${normalized} added to ${location}`);
      onCreated();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Locker could not be added");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent className="max-w-md">
      <DialogHeader><DialogTitle className="font-display">Add new locker</DialogTitle></DialogHeader>
      <form onSubmit={(e) => { e.preventDefault(); void handleSave(); }} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="add-locker-number">Locker Number *</Label>
          <Input id="add-locker-number" value={number} onChange={(e) => { setNumber(e.target.value); setErrorMessage(null); }} placeholder={manualCategories ? (category === "rented" ? "e.g. 001" : category === "nationgate" ? "e.g. P7-0749" : "e.g. 12A, B13, AA1") : "e.g. 12A, A01, LK01, AA01"} required disabled={saving} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="add-locker-location">Location *</Label>
          {firstLocation ? (
            <Input id="add-locker-location" value={location} onChange={(e) => { setLocation(e.target.value); setErrorMessage(null); }} placeholder="Name this plant's first location" maxLength={120} required disabled={saving} />
          ) : (
          <Select value={location} onValueChange={setLocation} disabled={saving}>
            <SelectTrigger id="add-locker-location"><SelectValue placeholder="Select location" /></SelectTrigger>
            <SelectContent>{existingLocations.filter(Boolean).map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent>
          </Select>
          )}
        </div>
        {manualCategories && (
          <div className="space-y-2">
            <Label htmlFor="add-locker-category">Category</Label>
            <Select value={category} onValueChange={setCategory} disabled={saving}>
              <SelectTrigger id="add-locker-category"><SelectValue /></SelectTrigger>
              <SelectContent>{manualCategories.map((c) => <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="add-locker-key">Key Lock</Label>
          <Select value={keyLock} onValueChange={setKeyLock} disabled={saving}>
            <SelectTrigger id="add-locker-key"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">None</SelectItem>
              {existingKeyLocks.filter(Boolean).map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {errorMessage && <p role="alert" className="text-sm text-destructive">{errorMessage}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Add Locker"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
