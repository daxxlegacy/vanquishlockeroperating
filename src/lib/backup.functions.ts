// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Full backup + restore server functions (admin-only).
// "Data" = operational locker tables. "System" = users/roles/permissions.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { filterBackupRowsForOwners } from "@/lib/owner-protection";

const DATA_TABLES = [
  "lockers",
  "locker_occupancy",
  "terminations",
  "automation_runs",
  "automation_run_items",
  "deletion_audit",
  "upload_history",
] as const;

const SYSTEM_TABLES = ["profiles", "user_roles", "user_permissions"] as const;

type BackupKind = "data" | "system" | "full";

async function assertAdmin(client: { rpc: Function }, userId: string) {
  const { data: isAdmin, error } = await client.rpc("has_role", {
    _user_id: userId,
    _role: "admin",
  });
  if (error) throw new Error(error.message);
  if (!isAdmin) throw new Response("Forbidden", { status: 403 });
}

const isDataTable = (t: string) => (DATA_TABLES as readonly string[]).includes(t);

/** Operational data is backed up and restored one plant at a time; the caller must be allowed to open it. */
async function assertPlant(userClient: { rpc: (fn: "has_site_access", args: { _site_id: string }) => PromiseLike<{ data: boolean | null; error: { message: string } | null }> }, siteId: string | undefined): Promise<string> {
  if (!siteId) throw new Error("Choose a plant first");
  const { data: allowed, error } = await userClient.rpc("has_site_access", { _site_id: siteId });
  if (error) throw new Error(error.message);
  if (!allowed) throw new Response("Forbidden", { status: 403 });
  return siteId;
}

async function dumpTables(tables: readonly string[], siteId: string | null): Promise<Record<string, any[]>> {
  const out: Record<string, unknown[]> = {};
  for (const t of tables) {
    const rows: unknown[] = [];
    let from = 0;
    const PAGE = 1000;
    // paginate to avoid 1000-row default cap
    // eslint-disable-next-line no-constant-condition
    while (true) {
      let query = (supabaseAdmin as any).from(t).select("*");
      if (siteId && isDataTable(t)) query = query.eq("site_id", siteId);
      const { data, error } = await query.order("id").range(from, from + PAGE - 1);
      if (error) throw new Error(`${t}: ${error.message}`);
      if (!data || data.length === 0) break;
      rows.push(...data);
      if (data.length < PAGE) break;
      from += PAGE;
    }
    out[t] = rows;
  }
  return out;
}

export const createBackup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ kind: z.enum(["data", "system", "full"]), siteId: z.string().uuid().optional() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const kind = data.kind as BackupKind;
    const tables =
      kind === "data" ? DATA_TABLES : kind === "system" ? SYSTEM_TABLES : [...SYSTEM_TABLES, ...DATA_TABLES];
    const siteId = kind === "system" ? null : await assertPlant(context.supabase, data.siteId);
    const payload = await dumpTables(tables, siteId);
    return {
      kind,
      siteId,
      version: 1,
      generatedAt: new Date().toISOString(),
      tables: payload,
    };
  });

async function restoreTables(
  payload: Record<string, unknown[]>,
  tables: readonly string[],
  siteId: string | null,
  ownerIds: ReadonlySet<string>,
) {
  const report: Record<string, number> = {};
  const skippedOwnerRows: Record<string, number> = {};
  // Restore in given order so FK-like dependencies (profiles before roles) work.
  for (const t of tables) {
    const rows = payload[t];
    if (!Array.isArray(rows) || rows.length === 0) {
      report[t] = 0;
      continue;
    }
    const filtered = filterBackupRowsForOwners(t, rows, ownerIds);
    if (filtered.skipped > 0) skippedOwnerRows[t] = filtered.skipped;
    const safeRows = filtered.kept;
    if (safeRows.length === 0) {
      report[t] = 0;
      continue;
    }
    const BATCH = 500;
    let inserted = 0;
    for (let i = 0; i < safeRows.length; i += BATCH) {
      let slice = safeRows.slice(i, i + BATCH);
      if (siteId && isDataTable(t)) {
        // Rows carry their plant; a backup of another plant is refused rather than moved.
        slice = slice.map((row) => {
          const rowSite = (row as { site_id?: unknown }).site_id;
          if (rowSite != null && rowSite !== siteId) throw new Error("This backup belongs to another plant");
          return { ...(row as object), site_id: siteId };
        });
      }
      const { error } = await (supabaseAdmin as any).from(t).upsert(slice, { onConflict: "id" });
      if (error) throw new Error(`${t}: ${error.message}`);
      inserted += slice.length;
    }
    report[t] = inserted;
  }
  return { report, skippedOwnerRows };
}

export const restoreBackup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        kind: z.enum(["data", "system", "full"]),
        tables: z.record(z.string(), z.array(z.any())),
        siteId: z.string().uuid().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const kind = data.kind as BackupKind;
    const order =
      kind === "data" ? DATA_TABLES : kind === "system" ? SYSTEM_TABLES : [...SYSTEM_TABLES, ...DATA_TABLES];
    const siteId = kind === "system" ? null : await assertPlant(context.supabase, data.siteId);
    if (siteId) {
      // Backups made before plants existed hold the original plant's data only.
      // Check every row before anything is written, so a refused backup changes nothing.
      const rowSites = DATA_TABLES.flatMap((t) => (data.tables[t] ?? []).map((row) => (row as { site_id?: unknown } | null)?.site_id));
      if (rowSites.some((s) => s != null && s !== siteId)) throw new Error("This backup belongs to another plant");
      const legacy = rowSites.some((s) => s == null);
      if (legacy) {
        const { data: site } = await supabaseAdmin.from("sites").select("code").eq("id", siteId).maybeSingle();
        if (site?.code !== "P1") throw new Error("This backup was made before plants existed and can only be restored into Coherent Malaysia P1");
      }
    }
    let ownerIds = new Set<string>();
    if (kind === "system" || kind === "full") {
      const { data: owners, error: ownerErr } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("is_owner", true);
      if (ownerErr) throw new Error(ownerErr.message);
      ownerIds = new Set((owners ?? []).map((o) => o.id));
    }

    const { report, skippedOwnerRows } = await restoreTables(
      data.tables as Record<string, unknown[]>,
      order,
      siteId,
      ownerIds,
    );
    const skippedOwnerTotal = Object.values(skippedOwnerRows).reduce((s, n) => s + n, 0);

    if (skippedOwnerTotal > 0) {
      const { data: actorUser } = await supabaseAdmin.auth.admin.getUserById(context.userId);
      const summary = Object.entries(skippedOwnerRows)
        .map(([tbl, count]) => `${tbl}: ${count}`)
        .join(", ");
      await supabaseAdmin.from("owner_audit_log").insert({
        event_type: "restore_skipped",
        actor_id: context.userId,
        actor_email: actorUser?.user?.email ?? null,
        action: kind === "full" ? "restore_full" : "restore_system",
        detail: `Skipped ${skippedOwnerTotal} owner row(s) during Restore ${kind} (${summary})`,
      });
    }

    return { ok: true, kind, report, skippedOwnerRows, skippedOwnerTotal };
  });
