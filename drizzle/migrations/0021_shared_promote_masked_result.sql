-- Promotion keeps full national IDs in the database only: what it sends back to the browser is masked.
CREATE FUNCTION public.terminate_shared_locker_promote_masked(_result jsonb) RETURNS jsonb
 LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT _result || jsonb_build_object(
    'locker', (_result -> 'locker') || jsonb_build_object('national_id', public.mask_national_id(_result -> 'locker' ->> 'national_id')),
    'occupancy_rows', coalesce((
      SELECT jsonb_agg(x || jsonb_build_object('national_id', public.mask_national_id(x ->> 'national_id')) ORDER BY ord)
      FROM jsonb_array_elements(_result -> 'occupancy_rows') WITH ORDINALITY AS t(x, ord)), '[]'::jsonb))
$function$;
REVOKE ALL ON FUNCTION public.terminate_shared_locker_promote_masked(jsonb) FROM PUBLIC, anon, authenticated;

ALTER FUNCTION public.terminate_shared_locker_promote(uuid, uuid, date, text, text, text, text, text) RENAME TO terminate_shared_locker_promote_raw;
REVOKE ALL ON FUNCTION public.terminate_shared_locker_promote_raw(uuid, uuid, date, text, text, text, text, text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.terminate_shared_locker_promote(_locker_id uuid, _sharer_id uuid, _termination_date date, _reason text,
                                                       _termination_type text DEFAULT NULL::text, _reason_code text DEFAULT NULL::text,
                                                       _reason_category text DEFAULT NULL::text, _reason_detail text DEFAULT NULL::text) RETURNS jsonb
 LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.terminate_shared_locker_promote_masked(
    public.terminate_shared_locker_promote_raw(_locker_id, _sharer_id, _termination_date, _reason,
                                               _termination_type, _reason_code, _reason_category, _reason_detail))
$function$;
REVOKE ALL ON FUNCTION public.terminate_shared_locker_promote(uuid, uuid, date, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.terminate_shared_locker_promote(uuid, uuid, date, text, text, text, text, text) TO authenticated, service_role;