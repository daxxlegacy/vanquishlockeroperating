// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Reclassify tab for plants that store each locker's category (Full Locker / IDL Locker):
// move lockers between the plant's categories from an uploaded list or a typed range / list,
// with a preview and a confirm step. Lockers and occupancy change together on the server.
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useLockers, patchLockersInCache } from "@/lib/lockers-cache";
import type { Database } from "@/integrations/supabase/types";
import { invalidateOccupancyCache } from "@/lib/occupancy-cache";
import { plantCategories, plantCategoryLabel } from "@/lib/plant-categories";
import {
  buildReclassifyPreview, expandLockerInput, matchReclassifyCategory, normalizeReclassifyNumber,
  type ReclassifyPreview, type ReclassifyRequest,
} from "@/lib/manual-reclassify";
import { specialNumberForms } from "@/lib/locker-number-format";
import { compareLockerNumbers } from "@/lib/locker-utils";
import { getXLSX } from "@/lib/xlsx-lazy";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tags, AlertTriangle, CheckCircle2, Upload as UploadIcon, ListChecks } from "lucide-react";

type Locker = Database["public"]["Tables"]["lockers"]["Row"];

const SHOWN = 100;
const CHUNK = 1000;

function headerKey(v: string) {
  return v.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function ManualReclassifyTab() {
  const categories = plantCategories();
  const { lockers, loading } = useLockers();
  const live = useMemo(() => (lockers ?? []).filter((l) => !l.deleted_at), [lockers]);
  const [text, setText] = useState("");
  const [target, setTarget] = useState<string>(categories[1]?.code ?? categories[0]?.code ?? "main");
  const [preview, setPreview] = useState<ReclassifyPreview | null>(null);
  const [source, setSource] = useState("");
  const [applying, setApplying] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of live) m.set(l.category ?? "", (m.get(l.category ?? "") ?? 0) + 1);
    return m;
  }, [live]);

  const show = (requests: ReclassifyRequest[], extraProblems: ReclassifyPreview["problems"], from: string) => {
    const p = buildReclassifyPreview(requests, live, categories);
    p.problems.unshift(...extraProblems);
    p.moves.sort((a, b) => compareLockerNumbers(a.locker.locker_number, b.locker.locker_number));
    setPreview(p);
    setSource(from);
  };

  const previewTyped = () => {
    const { numbers, problems } = expandLockerInput(text, live, specialNumberForms(categories));
    if (numbers.length === 0 && problems.length === 0) { toast.error("Enter at least one locker number or range"); return; }
    show(numbers.map((n) => ({ lockerNumber: n, category: target })), problems, "typed list");
  };

  const previewFile = async (file: File) => {
    try {
      const XLSX = await getXLSX();
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const first = wb.SheetNames[0];
      const sheet = first ? wb.Sheets[first] : undefined;
      if (!sheet) { toast.error("The file has no sheet to read"); return; }
      const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false });
      // The header row is the first one that names both columns; title rows above it are skipped.
      let headerAt = -1, numCol = -1, catCol = -1;
      for (let i = 0; i < Math.min(grid.length, 25); i++) {
        const cells = (grid[i] ?? []).map((c) => headerKey(String(c ?? "")));
        const n = cells.findIndex((c) => ["lockernumber", "lockerno", "locker", "lockers"].includes(c));
        const c = cells.findIndex((x) => ["category", "lockercategory", "targetcategory"].includes(x));
        if (n >= 0 && c >= 0) { headerAt = i; numCol = n; catCol = c; break; }
      }
      if (headerAt < 0) { toast.error('The file needs the columns "Locker Number" and "Category"'); return; }
      const requests: ReclassifyRequest[] = [];
      for (const row of grid.slice(headerAt + 1)) {
        const number = normalizeReclassifyNumber(row?.[numCol]);
        if (!number) continue;
        const raw = String(row?.[catCol] ?? "").trim();
        requests.push({ lockerNumber: number, category: matchReclassifyCategory(raw, categories), rawCategory: raw });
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
    if (!preview || preview.moves.length === 0 || applying) return;
    setApplying(true);
    try {
      const byTarget = new Map<string, string[]>();
      for (const m of preview.moves) byTarget.set(m.to, [...(byTarget.get(m.to) ?? []), m.locker.id]);
      let moved = 0;
      for (const [category, ids] of byTarget) {
        for (let i = 0; i < ids.length; i += CHUNK) {
          const { data, error } = await supabase.rpc("reclassify_lockers", { _locker_ids: ids.slice(i, i + CHUNK), _category: category });
          if (error) throw new Error(error.message);
          const res = (data ?? {}) as { updated?: number; lockers?: Locker[] };
          moved += res.updated ?? 0;
          if (res.lockers?.length) patchLockersInCache(res.lockers);
        }
      }
      invalidateOccupancyCache();
      const skipped = preview.moves.length - moved;
      toast.success(`Moved ${moved.toLocaleString()} locker${moved === 1 ? "" : "s"}${skipped > 0 ? ` · ${skipped} already changed by someone else` : ""}`);
      setPreview(null);
      setText("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The lockers could not be moved");
    } finally {
      setApplying(false);
    }
  };

  const list = (values: string[]) => values.slice(0, SHOWN).join(", ") + (values.length > SHOWN ? ` … and ${(values.length - SHOWN).toLocaleString()} more` : "");

  if (categories.length < 2) {
    return (
      <Card className="p-5 text-sm text-muted-foreground" data-testid="reclassify-single">
        This plant has only one category ({categories[0]?.label ?? "Full Locker"}), so there is nothing to move.
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Tags className="h-5 w-5 text-primary" />
        <h2 className="font-display text-xl font-bold">Reclassify Categories</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Move lockers between {categories.map((c) => c.label).join(" and ")}. In this plant the category is
        saved on each locker and is never worked out from the locker number. Nothing changes until you confirm.
      </p>
      <div className="flex flex-wrap gap-2">
        {categories.map((c) => (
          <Badge key={c.code} variant="outline">{c.label}: {loading ? "…" : (counts.get(c.code) ?? 0).toLocaleString()}</Badge>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5 space-y-3">
          <h3 className="font-semibold flex items-center gap-2"><ListChecks className="h-4 w-4" /> Enter a range or a list</h3>
          <div className="space-y-2">
            <Label htmlFor="reclassify-numbers">Locker numbers</Label>
            <Textarea
              id="reclassify-numbers" rows={5} className="font-mono" value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={"94A-138F\n1A, 1B, 1C"}
              disabled={applying}
            />
            <p className="text-xs text-muted-foreground">A range such as 94A-138F covers every locker between the two. Separate single numbers with commas, spaces or new lines.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="reclassify-target">Move to</Label>
            <Select value={target} onValueChange={setTarget} disabled={applying}>
              <SelectTrigger id="reclassify-target" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
              <SelectContent>{categories.map((c) => <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <Button onClick={previewTyped} disabled={loading || applying || !text.trim()}>Preview</Button>
        </Card>

        <Card className="p-5 space-y-3">
          <h3 className="font-semibold flex items-center gap-2"><UploadIcon className="h-4 w-4" /> Upload a list</h3>
          <p className="text-sm text-muted-foreground">
            Excel or CSV with the columns <span className="font-medium text-foreground">Locker Number</span> and{" "}
            <span className="font-medium text-foreground">Category</span> ({categories.map((c) => c.label).join(" or ")}).
          </p>
          <input
            ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" aria-label="Category list file"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void previewFile(f); }}
          />
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={loading || applying}>
            <UploadIcon className="h-4 w-4 mr-1.5" /> Choose file
          </Button>
        </Card>
      </div>

      {preview && (
        <Card className="p-5 space-y-4" data-testid="reclassify-preview">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold mr-2">Preview · {source}</h3>
            <Badge variant={preview.moves.length > 0 ? "default" : "secondary"}>{preview.moves.length.toLocaleString()} to move</Badge>
            <Badge variant="secondary">{preview.already.length.toLocaleString()} already in that category</Badge>
            <Badge variant={preview.notFound.length > 0 ? "destructive" : "secondary"}>{preview.notFound.length.toLocaleString()} not found</Badge>
            {preview.problems.length > 0 && <Badge variant="destructive">{preview.problems.length.toLocaleString()} problem{preview.problems.length === 1 ? "" : "s"}</Badge>}
          </div>

          {preview.moves.length === 0 && (
            <Alert>
              <CheckCircle2 className="h-4 w-4" />
              <AlertTitle>Nothing to move</AlertTitle>
              <AlertDescription>No locker in this list needs a different category.</AlertDescription>
            </Alert>
          )}

          {preview.moves.length > 0 && (
            <div className="border rounded-md overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-left">
                  <tr><th className="px-3 py-2 font-medium">Locker</th><th className="px-3 py-2 font-medium">Location</th><th className="px-3 py-2 font-medium">From</th><th className="px-3 py-2 font-medium">To</th></tr>
                </thead>
                <tbody>
                  {preview.moves.slice(0, SHOWN).map((m) => (
                    <tr key={m.locker.id} className="border-t">
                      <td className="px-3 py-1.5 font-mono">{m.locker.locker_number}</td>
                      <td className="px-3 py-1.5 text-muted-foreground">{m.locker.location}</td>
                      <td className="px-3 py-1.5">{plantCategoryLabel(m.from)}</td>
                      <td className="px-3 py-1.5 font-medium">{plantCategoryLabel(m.to)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.moves.length > SHOWN && (
                <div className="px-3 py-2 text-xs text-muted-foreground border-t">Showing the first {SHOWN} of {preview.moves.length.toLocaleString()} lockers to move.</div>
              )}
            </div>
          )}

          {preview.already.length > 0 && (
            <div className="text-sm"><span className="font-medium">Already in that category:</span>{" "}
              <span className="text-muted-foreground font-mono break-words">{list(preview.already.map((l) => l.locker_number))}</span></div>
          )}
          {preview.notFound.length > 0 && (
            <div className="text-sm"><span className="font-medium text-destructive">Not found in this plant:</span>{" "}
              <span className="text-muted-foreground font-mono break-words">{list(preview.notFound)}</span></div>
          )}
          {preview.problems.length > 0 && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Skipped entries</AlertTitle>
              <AlertDescription>
                <ul className="list-disc pl-5">
                  {preview.problems.slice(0, 20).map((p, i) => <li key={`${p.lockerNumber}-${i}`}><span className="font-mono">{p.lockerNumber}</span> — {p.reason}</li>)}
                </ul>
                {preview.problems.length > 20 && <div className="mt-1">… and {(preview.problems.length - 20).toLocaleString()} more</div>}
              </AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap gap-2">
            <Button onClick={apply} disabled={applying || preview.moves.length === 0}>
              {applying ? "Moving…" : `Confirm – move ${preview.moves.length.toLocaleString()} locker${preview.moves.length === 1 ? "" : "s"}`}
            </Button>
            <Button variant="outline" onClick={() => setPreview(null)} disabled={applying}>Cancel</Button>
          </div>
        </Card>
      )}
    </div>
  );
}
