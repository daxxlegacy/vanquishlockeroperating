// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { OWNER_PROTECTED_MESSAGE } from "@/lib/owner-protection";

const CreateUserSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().max(120).optional(),
  role: z.enum(["admin", "viewer"]).default("viewer"),
  /** Plant the new account is assigned to; admins also get access to it. */
  siteId: z.string().uuid().optional(),
});

const DeleteUserSchema = z.object({
  userId: z.string().uuid(),
});

async function assertAdmin(client: { rpc: Function }, userId: string) {
  const { data: isAdmin, error } = await client.rpc("has_role", {
    _user_id: userId,
    _role: "admin",
  });
  if (error) throw new Error(error.message);
  if (!isAdmin) throw new Response("Forbidden", { status: 403 });
}

export const createUserAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => CreateUserSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Ownership of the pre-approved mailbox must be verified through its own signup,
    // not a password chosen by another administrator.
    if (data.email.toLowerCase() === "faridasnawi10@gmail.com") {
      throw new Error("This owner must sign up and verify their own email address");
    }

    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: data.fullName ? { full_name: data.fullName } : undefined,
    });
    if (error) throw new Error(error.message);

    const newUserId = created.user?.id;
    if (!newUserId) throw new Error("User created but no id returned");

    await supabaseAdmin.from("profiles").upsert(
      { id: newUserId, email: data.email, full_name: data.fullName ?? null },
      { onConflict: "id" }
    );

    // The plant goes in before the role: becoming an admin copies the assigned plant into admin access.
    if (data.siteId) {
      const { error: plantErr } = await supabaseAdmin.from("user_sites").upsert(
        { user_id: newUserId, site_id: data.siteId, assigned_by: context.userId },
        { onConflict: "user_id" },
      );
      if (plantErr) throw new Error(plantErr.message);
    }

    await supabaseAdmin.from("user_roles").delete().eq("user_id", newUserId);
    const { error: insertErr } = await supabaseAdmin
      .from("user_roles")
      .insert({ user_id: newUserId, role: data.role });
    if (insertErr) throw new Error(insertErr.message);

    return { ok: true, userId: newUserId };
  });

export const deleteUserAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => DeleteUserSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    if (data.userId === context.userId) {
      throw new Error("You cannot delete your own account");
    }

    // Never allow deleting a protected owner account — log the attempt and refuse.
    const { data: targetProfile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("id, email, is_owner")
      .eq("id", data.userId)
      .maybeSingle();

    if (profileError) throw new Error(profileError.message);

    if (targetProfile?.is_owner) {
      const { data: actorUser } = await supabaseAdmin.auth.admin.getUserById(context.userId);
      await supabaseAdmin.from("owner_audit_log").insert({
        event_type: "blocked_attempt",
        actor_id: context.userId,
        actor_email: actorUser?.user?.email ?? null,
        target_user_id: data.userId,
        target_email: targetProfile.email ?? null,
        action: "delete_user",
        detail: "Tried to delete a protected owner account",
      });
      throw new Error(OWNER_PROTECTED_MESSAGE);
    }

    // Clean up related rows first (no FK cascade to auth.users in this schema)
    await supabaseAdmin.from("user_permissions").delete().eq("user_id", data.userId);
    await supabaseAdmin.from("user_roles").delete().eq("user_id", data.userId);
    await supabaseAdmin.from("profiles").delete().eq("id", data.userId);

    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.userId);
    if (error) throw new Error(error.message);

    return { ok: true };
  });
