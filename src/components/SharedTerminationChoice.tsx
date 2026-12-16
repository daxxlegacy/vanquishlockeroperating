// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Shown in the termination forms when the locker's main occupant has a sharer: the sharer
// must be promoted, because a locker never keeps a sharer without a main occupant.
import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { fetchLockerSharers, type LockerSharer } from "@/lib/locker-sharers";
import { sharedLockersAllowed } from "@/lib/plant-categories";

type LockerRef = { id: string; is_shared?: boolean | null } | null | undefined;

/** Active sharers of a shared locker; an empty list everywhere else (and always in the original plant). */
export function useActiveSharers(locker: LockerRef, enabled = true): { sharers: LockerSharer[]; loading: boolean } {
  const [state, setState] = useState<{ sharers: LockerSharer[]; loading: boolean }>({ sharers: [], loading: false });
  const id = locker?.id;
  const shared = !!locker?.is_shared;
  useEffect(() => {
    if (!enabled || !id || !shared || !sharedLockersAllowed()) { setState({ sharers: [], loading: false }); return; }
    let live = true;
    setState({ sharers: [], loading: true });
    fetchLockerSharers(id)
      .then((rows) => { if (live) setState({ sharers: rows.filter((s) => !s.ended_at), loading: false }); })
      .catch(() => { if (live) setState({ sharers: [], loading: false }); });
    return () => { live = false; };
  }, [enabled, id, shared]);
  return state;
}

export function SharedTerminationChoice({ sharer, lockerNumber }: { sharer: LockerSharer; lockerNumber: string }) {
  return (
    <div className="rounded-md border border-primary/40 bg-primary/5 p-3 text-sm space-y-2" data-testid="shared-termination-choice">
      <div className="flex items-center gap-2 font-medium"><Users className="h-4 w-4" /> Locker {lockerNumber} is shared</div>
      <label className="flex items-start gap-2">
        <input type="radio" checked readOnly className="mt-1" />
        <span>
          Promote <span className="font-semibold">{sharer.employee_name}</span> (badge {sharer.badge_number}) to main occupant.
          <span className="block text-xs text-muted-foreground">Their details move into the locker and it stays active.</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-muted-foreground">
        <input type="radio" disabled className="mt-1" />
        <span>
          Keep locker empty
          <span className="block text-xs">Only possible when no one is sharing. End sharing for {sharer.employee_name} first if the locker should be emptied.</span>
        </span>
      </label>
    </div>
  );
}
