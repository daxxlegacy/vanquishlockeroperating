// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Which plants have public QR pages: every active plant in the plant list.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export async function activePlantExists(code: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin.from("sites").select("id").eq("code", code).eq("active", true).maybeSingle();
  if (error) throw new Error(error.message);
  return data !== null;
}

/** Only the public code is exposed; inactive plants have no public title. */
export async function activePlantCode(code: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.from("sites").select("code").eq("code", code).eq("active", true).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.code ?? null;
}
