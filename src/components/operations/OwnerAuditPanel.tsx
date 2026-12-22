// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format-date";

type OwnerAuditRow = {
  id: string;
  created_at: string;
  event_type: string;
  actor_email: string | null;
  target_email: string | null;
  action: string;
  detail: string | null;
};

const EVENT_LABELS: Record<string, { label: string; variant: "destructive" | "secondary" | "outline" }> = {
  blocked_attempt: { label: "Blocked attempt", variant: "destructive" },
  restore_skipped: { label: "Restore skipped", variant: "secondary" },
  owner_granted: { label: "Owner granted", variant: "outline" },
  owner_removed: { label: "Owner removed", variant: "outline" },
};

export function OwnerAuditPanel() {
  const [rows, setRows] = useState<OwnerAuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from("owner_audit_log")
      .select("id, created_at, event_type, actor_email, target_email, action, detail")
      .order("created_at", { ascending: false })
      .limit(25);
    if (err) {
      setError(err.message);
    } else {
      setRows((data ?? []) as OwnerAuditRow[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <section className="min-w-0 space-y-2 pt-3 border-t" aria-label="Owner protection log">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold">Owner protection log</h3>
        </div>
        <Button
          size="icon" variant="ghost" aria-label="Refresh owner protection log"
          title="Refresh owner protection log" disabled={loading} onClick={load}
        >
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-xs">Could not load owner protection log.</p>
      ) : loading ? (
        <p className="text-muted-foreground text-xs py-2">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground text-xs py-2">No owner protection events recorded.</p>
      ) : (
        <div className="max-h-72 overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="whitespace-nowrap">When</TableHead>
                <TableHead className="whitespace-nowrap">Event</TableHead>
                <TableHead className="whitespace-nowrap">Who</TableHead>
                <TableHead className="whitespace-nowrap">Target</TableHead>
                <TableHead>What</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const meta = EVENT_LABELS[r.event_type] ?? { label: r.event_type, variant: "outline" as const };
                return (
                  <TableRow key={r.id}>
                    <TableCell className="text-xs whitespace-nowrap">{formatDateTime(r.created_at)}</TableCell>
                    <TableCell><Badge variant={meta.variant} className="text-[11px]">{meta.label}</Badge></TableCell>
                    <TableCell className="text-xs break-all">{r.actor_email ?? "System"}</TableCell>
                    <TableCell className="text-xs break-all">{r.target_email ?? "—"}</TableCell>
                    <TableCell className="text-xs">{r.detail ?? r.action}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}