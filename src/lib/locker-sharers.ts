// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Sharers of shared lockers. Reads come back with the national ID already masked and are
// held in memory only (never in browser storage); every change goes through a database
// function that checks the plant, the limit of two people and the caller's permission.
import { supabase } from "@/integrations/supabase/client";
import { patchLockersInCache } from "@/lib/lockers-cache";
import { invalidateOccupancyCache } from "@/lib/occupancy-cache";
import { emitTableChanged } from "@/lib/row-events";
import type { Database } from "@/integrations/supabase/types";

type Locker = Database["public"]["Tables"]["lockers"]["Row"];
export type LockerSharer = Database["public"]["Functions"]["locker_sharers_masked_rows"]["Returns"][number];

type SharerResult = { locker?: Locker | null; sharer?: LockerSharer | null; status?: string };

/** Publish the committed locker to every list and tell Occupancy its rows changed. */
function publish(result: SharerResult) {
  if (result.locker) patchLockersInCache([result.locker]);
  invalidateOccupancyCache();
  emitTableChanged("locker_occupancy");
}

function asResult(data: unknown): SharerResult {
  return data && typeof data === "object" && !Array.isArray(data) ? (data as SharerResult) : {};
}

/** Sharers of one locker, current first, then past. */
export async function fetchLockerSharers(lockerId: string): Promise<LockerSharer[]> {
  const { data, error } = await supabase.rpc("locker_sharers_masked_rows").eq("locker_id", lockerId).order("added_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Every sharer row of one locker number, for its history. */
export async function fetchSharersByLockerNumber(lockerNumber: string): Promise<LockerSharer[]> {
  const { data, error } = await supabase.rpc("locker_sharers_masked_rows").eq("locker_number", lockerNumber).order("added_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** All people currently sharing a locker in the plant in use. */
export async function fetchActiveSharers(): Promise<LockerSharer[]> {
  const out: LockerSharer[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.rpc("locker_sharers_masked_rows").is("ended_at", null).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function setLockerShared(lockerId: string, shared: boolean): Promise<Locker | null> {
  const { data, error } = await supabase.rpc("set_locker_shared", { _locker_id: lockerId, _shared: shared });
  if (error) throw new Error(error.message);
  const result = asResult(data);
  publish(result);
  return result.locker ?? null;
}

export async function addLockerSharer(lockerId: string, person: { name: string; badge: string; nationalId: string; workLocation: string }): Promise<SharerResult> {
  const { data, error } = await supabase.rpc("add_locker_sharer", {
    _locker_id: lockerId,
    _employee_name: person.name.trim(),
    _badge_number: person.badge.trim(),
    ...(person.nationalId.trim() ? { _national_id: person.nationalId.trim() } : {}),
    ...(person.workLocation.trim() ? { _work_location: person.workLocation.trim() } : {}),
  });
  if (error) throw new Error(error.message);
  const result = asResult(data);
  publish(result);
  return result;
}

export type EndSharingDetails = { terminationDate?: string | null; terminationType?: string | null; reasonCode?: string | null; reasonCategory?: string | null };

export async function endLockerSharer(sharerId: string, reason: string, details: EndSharingDetails = {}): Promise<SharerResult> {
  const { data, error } = await supabase.rpc("end_locker_sharer", {
    _sharer_id: sharerId,
    _reason: reason.trim(),
    ...(details.terminationDate ? { _termination_date: details.terminationDate } : {}),
    ...(details.terminationType ? { _termination_type: details.terminationType } : {}),
    ...(details.reasonCode ? { _reason_code: details.reasonCode } : {}),
    ...(details.reasonCategory ? { _reason_category: details.reasonCategory } : {}),
  });
  if (error) throw new Error(error.message);
  const result = asResult(data);
  publish(result);
  return result;
}
