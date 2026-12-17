// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Bulk "set total keys" for plants that count spare keys: pick lockers by location, category,
// key lock and/or a typed list or range, or upload a list (Locker Number, Total Keys).
// Nothing is saved until the preview is confirmed.
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Upload as UploadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLockers } from "@/lib/lockers-cache";
import { isCombinationLock } from "@/lib/combination-lock";
import { compareLockerNumbers } from "@/lib/locker-utils";
import { expandLockerInput, normalizeReclassifyNumber } from "@/lib/manual-reclassify";
import { specialNumberForms } from "@/lib/locker-number-format";
import { isManualPlant, plantCategories } from "@/lib/plant-categories";
import { buildBulkTotalPreview, parseKeyTotal, SPARE_KEY_TOTAL_MAX, type BulkTotalPreview, type BulkTotalRequest } from "@/lib/spare-key-qty";
import { bulkSetSpareKeyTotals } from "@/lib/spare-key-actions";
import { getXLSX } from "@/lib/xlsx-lazy";
import type { Database } from "@/integrations/supabase/types";

type Locker = Database["public"]["Tables"]["lockers"]["Row"];

const SHOWN = 100;
const BLANK_LOCK = "__blank__";
const headerKey = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
const shownTotal = (n: number | null) => (n == null ? "—" : String(n));

export function BulkSpareKeyTotalDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { lockers, loading } = useLockers();
  // Numeric locks have no spare key and are never part of a bulk change.
  const live = useMemo(() => (lockers ?? []).filter((l) => !l.deleted_at), [lockers]);
  const eligible = useMemo(() => live.filter((l) => !isCombinationLock(l.key_lock)), [live]);
  const categories = isManualPlant() ? plantCategories() : [];
  const locations = useMemo(() => [...new Set(eligible.map((l) => l.location))].sort(), [eligible]);
  const keyLocks = useMemo(() => [...new Set(eligible.map((l) => l.key_lock?.trim() || BLANK_LOCK))].sort(), [eligible]);

  const [location, setLocation] = useState("all");
  const [category, setCategory] = useState("all");
  const [keyLock, setKeyLock] = useState("all");
  const [text, setText] = useState("");
  const [totalText, setTotalText] = useState("");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<BulkTotalPreview | null>(null);
  const [source, setSource] = useState("");
  const [applying, setApplying] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const byId = useMemo(() => new Map(live.map((l) => [l.id, l])), [live]);

  if (!open) return null;

  const show = (requests: BulkTotalRequest[], extra: BulkTotalPreview["problems"], from: string) => {
    const p = buildBulkTotalPreview(requests, live);
    p.problems.unshift(...extra);
    p.changes.sort((a, b) => compareLockerNumbers(a.locker.locker_number, b.locker.locker_number));
    setPreview(p);
    setSource(from);
  };

  const previewFilters = () => {
    const total = parseKeyTotal(totalText);
    if (total == null) { toast.error(`Enter the total keys as a whole number from 0 to ${SPARE_KEY_TOTAL_MAX}`); return; }
    const matches = (l: Locker) =>
      (location === "all" || l.location === location)
      && (category === "all" || l.category === category)
      && (keyLock === "all" || (l.key_lock?.trim() || BLANK_LOCK) === keyLock);
    const filtered = location !== "all" || category !== "all" || keyLock !== "all";
    const parts = [
      location !== "all" ? location : null,
      category !== "all" ? categories.find((c) => c.code === category)?.label ?? category : null,
      keyLock !== "all" ? (keyLock === BLANK_LOCK ? "no key lock set" : keyLock) : null,
    ].filter(Boolean);
    if (text.trim()) {
      const { numbers, problems } = expandLockerInput(text, live, specialNumberForms(categories));
      const pool = new Map(live.map((l) => [normalizeReclassifyNumber(l.locker_number), l]));
      // A typed list is narrowed by the chosen filters; numbers outside them are reported.
      const kept: BulkTotalRequest[] = [];
      for (const n of numbers) {
        const l = pool.get(n);
        if (l && filtered && (isCombinationLock(l.key_lock) || !matches(l))) problems.push({ lockerNumber: n, reason: "Not in the chosen location, category or key lock" });
        else kept.push({ lockerNumber: n, total });
      }
      if (kept.length === 0 && problems.length === 0) { toast.error("Enter at least one locker number or range"); return; }
      show(kept, problems, ["typed list", ...parts].join(" · "));
      return;
    }
    const picked = eligible.filter(matches);
    if (picked.length === 0) { toast.error("No lockers match this selection"); return; }
    show(picked.map((l) => ({ lockerNumber: l.locker_number, total })), [], parts.length ? parts.join(" · ") : "all lockers with a spare key");
  };

  const previewFile = async (file: File) => {
    try {
      const XLSX = await getXLSX();
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const first = wb.SheetNames[0];
      const sheet = first ? wb.Sheets[first] : undefined;
      if (!sheet) { toast.error("The file has no sheet to read"); return; }
      const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false });
      let headerAt = -1, numCol = -1, totalCol = -1;
      for (let i = 0; i < Math.min(grid.length, 25); i++) {
        const cells = (grid[i] ?? []).map((c) => headerKey(String(c ?? "")));
        const n = cells.findIndex((c) => ["lockernumber", "lockerno", "locker", "lockers"].includes(c));
        const t = cells.findIndex((c) => ["totalkeys", "totalkey", "total", "keys", "sparekeys", "totalsparekeys"].includes(c));
        if (n >= 0 && t >= 0) { headerAt = i; numCol = n; totalCol = t; break; }
      }
      if (headerAt < 0) { toast.error('The file needs the columns "Locker Number" and "Total Keys"'); return; }
      const requests: BulkTotalRequest[] = [];
      for (const row of grid.slice(headerAt + 1)) {
        const number = normalizeReclassifyNumber(row?.[numCol]);
        if (!number) continue;
        const raw = String(row?.[totalCol] ?? "").trim();
        requests.push({ lockerNumber: number, total: parseKeyTotal(raw), raw });
      }
      if (requests.length === 0) { toast.error("No locker numbers found in the file"); return; }
      show(requests, [], file.name);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not read the file");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const apply = async () => {
    if (!preview || preview.changes.length === 0 || applying) return;
    setApplying(true);
    try {
      const changes = preview.changes.flatMap((c) => { const l = byId.get(c.locker.id); return l ? [{ locker: l, total: c.to }] : []; });
      const res = await bulkSetSpareKeyTotals(changes, note);
      toast.success(`Total keys set on ${res.updated.toLocaleString()} locker${res.updated === 1 ? "" : "s"}${res.skipped.length ? ` · ${res.skipped.length} skipped` : ""}`);
      if (res.skipped.length) toast.warning(res.skipped.slice(0, 5).map((s) => `${s.locker_number ?? "Locker"}: ${s.reason}`).join("; "));
      setPreview(null);
      setText("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The totals could not be saved");
    } finally {
      setApplying(false);
    }
  };

  const list = (values: string[]) => values.slice(0, SHOWN).join(", ") + (values.length > SHOWN ? ` … and ${(values.length - SHOWN).toLocaleString()} more` : "");

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !applying) onClose(); }}>
      <DialogContent className="max-w-3xl w-[calc(100vw-2rem)] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display">Bulk set total keys</DialogTitle>
          <DialogDescription>
            Set how many spare keys exist for many lockers at once. Lockers with a numeric lock are never included. Nothing changes until you confirm the preview.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <Label htmlFor="bulk-key-location">Location</Label>
            <Select value={location} onValueChange={setLocation} disabled={applying}>
              <SelectTrigger id="bulk-key-location"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All locations</SelectItem>
                {locations.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {categories.length > 1 && (
            <div>
              <Label htmlFor="bulk-key-category">Category</Label>
              <Select value={category} onValueChange={setCategory} disabled={applying}>
                <SelectTrigger id="bulk-key-category"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  {categories.map((c) => <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div>
            <Label htmlFor="bulk-key-lock">Key lock</Label>
            <Select value={keyLock} onValueChange={setKeyLock} disabled={applying}>
              <SelectTrigger id="bulk-key-lock"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All key locks</SelectItem>
                {keyLocks.map((k) => <SelectItem key={k} value={k}>{k === BLANK_LOCK ? "(no key lock set)" : k}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div>
          <Label htmlFor="bulk-key-numbers">Locker numbers (optional)</Label>
          <Textarea id="bulk-key-numbers" rows={3} className="font-mono" value={text} onChange={(e) => setText(e.target.value)} placeholder={"100A-110F\n1A, 1B, 1C"} disabled={applying} />
          <p className="text-xs text-muted-foreground mt-1">Leave empty to use every locker matching the choices above. A range such as 100A-110F covers every locker between the two.</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="bulk-key-total">Total keys *</Label>
            <Input id="bulk-key-total" inputMode="numeric" className="font-mono w-28" value={totalText} onChange={(e) => setTotalText(e.target.value)} disabled={applying} />
          </div>
          <div className="flex-1 min-w-[12rem]">
            <Label htmlFor="bulk-key-note">Note (optional)</Label>
            <Input id="bulk-key-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} disabled={applying} />
          </div>
          <Button onClick={previewFilters} disabled={loading || applying}>Preview</Button>
        </div>

        <div className="rounded-md border p-3 flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted-foreground flex-1 min-w-[14rem]">
            Or upload an Excel or CSV file with the columns <span className="font-medium text-foreground">Locker Number</span> and <span className="font-medium text-foreground">Total Keys</span>.
          </p>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" aria-label="Total keys file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void previewFile(f); }} />
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={loading || applying}><UploadIcon className="h-4 w-4 mr-1.5" /> Choose file</Button>
        </div>

        {preview && (
          <div className="space-y-3" data-testid="bulk-key-preview">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold mr-2">Preview · {source}</h3>
              <Badge variant={preview.changes.length > 0 ? "default" : "secondary"}>{preview.changes.length.toLocaleString()} to change</Badge>
              <Badge variant="secondary">{preview.already.length.toLocaleString()} already that total</Badge>
              <Badge variant={preview.notFound.length > 0 ? "destructive" : "secondary"}>{preview.notFound.length.toLocaleString()} not found</Badge>
              {preview.problems.length > 0 && <Badge variant="destructive">{preview.problems.length.toLocaleString()} skipped</Badge>}
            </div>
            {preview.changes.length === 0 ? (
              <Alert><CheckCircle2 className="h-4 w-4" /><AlertTitle>Nothing to change</AlertTitle><AlertDescription>No locker in this selection needs a different total.</AlertDescription></Alert>
            ) : (
              <div className="border rounded-md overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-left"><tr><th className="px-3 py-2 font-medium">Locker</th><th className="px-3 py-2 font-medium">Location</th><th className="px-3 py-2 font-medium">Total now</th><th className="px-3 py-2 font-medium">New total</th></tr></thead>
                  <tbody>
                    {preview.changes.slice(0, SHOWN).map((c) => (
                      <tr key={c.locker.id} className="border-t">
                        <td className="px-3 py-1.5 font-mono">{c.locker.locker_number}</td>
                        <td className="px-3 py-1.5 text-muted-foreground">{c.locker.location}</td>
                        <td className="px-3 py-1.5 font-mono">{shownTotal(c.from)}</td>
                        <td className="px-3 py-1.5 font-mono font-medium">{c.to}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {preview.changes.length > SHOWN && <div className="px-3 py-2 text-xs text-muted-foreground border-t">Showing the first {SHOWN} of {preview.changes.length.toLocaleString()} lockers to change.</div>}
              </div>
            )}
            {preview.notFound.length > 0 && (
              <div className="text-sm"><span className="font-medium text-destructive">Not found in this plant:</span>{" "}<span className="text-muted-foreground font-mono break-words">{list(preview.notFound)}</span></div>
            )}
            {preview.problems.length > 0 && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Skipped entries</AlertTitle>
                <AlertDescription>
                  <ul className="list-disc pl-5">{preview.problems.slice(0, 20).map((p, i) => <li key={`${p.lockerNumber}-${i}`}><span className="font-mono">{p.lockerNumber}</span> — {p.reason}</li>)}</ul>
                  {preview.problems.length > 20 && <div className="mt-1">… and {(preview.problems.length - 20).toLocaleString()} more</div>}
                </AlertDescription>
              </Alert>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={apply} disabled={applying || preview.changes.length === 0}>
                {applying ? "Saving…" : `Confirm – set total on ${preview.changes.length.toLocaleString()} locker${preview.changes.length === 1 ? "" : "s"}`}
              </Button>
              <Button variant="outline" onClick={() => setPreview(null)} disabled={applying}>Cancel</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
