-- Shared lockers: one main occupant plus one sharer, only in plants that allow it.
-- The original plant keeps allow_shared_lockers = false, so none of this runs for it.

-- 1. Plant setting
ALTER TABLE public.sites ADD COLUMN allow_shared_lockers boolean NOT NULL DEFAULT false;
UPDATE public.sites SET allow_shared_lockers = true WHERE code IN ('P2', 'P3');

CREATE FUNCTION public.site_allows_shared(_site_id uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT coalesce((SELECT s.allow_shared_lockers FROM public.sites s WHERE s.id = _site_id), false)
$function$;
REVOKE ALL ON FUNCTION public.site_allows_shared(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.site_allows_shared(uuid) TO authenticated, service_role;

-- 2. Locker flags. max_sharers is the total number of people (main occupant included) and is fixed at 2.
ALTER TABLE public.lockers
  ADD COLUMN is_shared boolean NOT NULL DEFAULT false,
  ADD COLUMN max_sharers integer NOT NULL DEFAULT 2,
  ADD COLUMN sharer_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.lockers ADD CONSTRAINT lockers_max_sharers_fixed CHECK (max_sharers = 2);
ALTER TABLE public.lockers ADD CONSTRAINT lockers_sharers_need_shared CHECK (sharer_count = 0 OR is_shared);
CREATE INDEX lockers_site_shared_idx ON public.lockers (site_id) WHERE is_shared;

-- 3. Sharers
CREATE TABLE public.locker_sharers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES public.sites(id),
  locker_id uuid NOT NULL REFERENCES public.lockers(id) ON DELETE CASCADE,
  locker_number text NOT NULL,
  employee_name text NOT NULL,
  badge_number text NOT NULL,
  national_id text,
  work_location text,
  added_at timestamptz NOT NULL DEFAULT now(),
  added_by uuid,
  added_by_email text,
  ended_at timestamptz,
  ended_by uuid,
  ended_by_email text,
  ended_reason text,
  ended_kind text,
  termination_date date,
  termination_type text,
  reason_code text,
  reason_category text,
  CONSTRAINT locker_sharers_end_consistent CHECK (
    (ended_at IS NULL AND ended_kind IS NULL)
    OR (ended_at IS NOT NULL AND ended_kind IN ('ended', 'promoted')))
);
-- No direct access for signed-in users: the table holds full national IDs. Reads go through
-- locker_sharers_masked_rows() and writes through the sharer functions below.
GRANT ALL ON public.locker_sharers TO service_role;
ALTER TABLE public.locker_sharers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Site access required" ON public.locker_sharers AS RESTRICTIVE FOR ALL
  USING (site_id IN (SELECT public.user_site_ids()))
  WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE UNIQUE INDEX locker_sharers_active_badge_unique ON public.locker_sharers (locker_id, lower(btrim(badge_number))) WHERE ended_at IS NULL;
CREATE INDEX locker_sharers_locker_idx ON public.locker_sharers (locker_id);
CREATE INDEX locker_sharers_site_active_idx ON public.locker_sharers (site_id) WHERE ended_at IS NULL;
CREATE INDEX locker_sharers_name_trgm ON public.locker_sharers USING gin (employee_name public.gin_trgm_ops);
CREATE INDEX locker_sharers_badge_trgm ON public.locker_sharers USING gin (badge_number public.gin_trgm_ops);
CREATE INDEX locker_sharers_nid_trgm ON public.locker_sharers USING gin (national_id public.gin_trgm_ops);

-- 4. Rules on the sharer row: plant allows it, locker is shared and has a main occupant,
--    the same person is never on the locker twice, and the people limit holds.
CREATE FUNCTION public.locker_sharers_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE l public.lockers; v_others integer; v_nid text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.locker_id IS DISTINCT FROM OLD.locker_id OR NEW.site_id IS DISTINCT FROM OLD.site_id THEN
      RAISE EXCEPTION 'A sharer cannot be moved to another locker' USING ERRCODE = '23514';
    END IF;
    IF OLD.ended_at IS NOT NULL AND NEW.ended_at IS NULL THEN
      RAISE EXCEPTION 'Sharing that has ended cannot be reopened. Add the person again.' USING ERRCODE = '23514';
    END IF;
    IF NEW.ended_at IS NOT NULL THEN RETURN NEW; END IF;
  END IF;

  SELECT * INTO l FROM public.lockers WHERE id = NEW.locker_id FOR UPDATE;
  IF NOT FOUND OR l.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Locker not found' USING ERRCODE = 'P0002'; END IF;
  NEW.site_id := l.site_id;
  NEW.locker_number := l.locker_number;
  IF NOT public.site_allows_shared(l.site_id) THEN
    RAISE EXCEPTION 'Shared lockers are not available in this plant' USING ERRCODE = '42501';
  END IF;
  IF NOT l.is_shared THEN
    RAISE EXCEPTION 'Locker % is not marked as a shared locker', l.locker_number USING ERRCODE = '23514';
  END IF;
  IF l.status::text <> 'active' OR (coalesce(btrim(l.employee_name), '') = '' AND coalesce(btrim(l.badge_number), '') = '') THEN
    RAISE EXCEPTION 'Locker % has no main occupant. Assign the main occupant first.', l.locker_number USING ERRCODE = '23514';
  END IF;

  NEW.employee_name := btrim(coalesce(NEW.employee_name, ''));
  NEW.badge_number := btrim(coalesce(NEW.badge_number, ''));
  NEW.national_id := nullif(btrim(coalesce(NEW.national_id, '')), '');
  NEW.work_location := nullif(btrim(coalesce(NEW.work_location, '')), '');
  IF NEW.employee_name = '' OR NEW.badge_number = '' THEN
    RAISE EXCEPTION 'Name and badge number are required' USING ERRCODE = '23514';
  END IF;
  v_nid := nullif(regexp_replace(upper(coalesce(NEW.national_id, '')), '[^0-9A-Z]', '', 'g'), '');

  IF lower(btrim(coalesce(l.badge_number, ''))) = lower(NEW.badge_number) THEN
    RAISE EXCEPTION 'Badge % is already the main occupant of locker %', NEW.badge_number, l.locker_number USING ERRCODE = '23505';
  END IF;
  IF v_nid IS NOT NULL AND regexp_replace(upper(coalesce(l.national_id, '')), '[^0-9A-Z]', '', 'g') = v_nid THEN
    RAISE EXCEPTION 'This national ID already belongs to the main occupant of locker %', l.locker_number USING ERRCODE = '23505';
  END IF;
  IF EXISTS (SELECT 1 FROM public.locker_sharers s
             WHERE s.locker_id = NEW.locker_id AND s.ended_at IS NULL AND s.id <> NEW.id
               AND (lower(btrim(s.badge_number)) = lower(NEW.badge_number)
                 OR (v_nid IS NOT NULL AND regexp_replace(upper(coalesce(s.national_id, '')), '[^0-9A-Z]', '', 'g') = v_nid))) THEN
    RAISE EXCEPTION 'This person is already sharing locker %', l.locker_number USING ERRCODE = '23505';
  END IF;

  SELECT count(*) INTO v_others FROM public.locker_sharers s
   WHERE s.locker_id = NEW.locker_id AND s.ended_at IS NULL AND s.id <> NEW.id;
  IF 1 + v_others + 1 > l.max_sharers THEN
    RAISE EXCEPTION 'Locker % already has % people, which is the limit for a shared locker', l.locker_number, 1 + v_others USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.locker_sharers_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER locker_sharers_guard BEFORE INSERT OR UPDATE ON public.locker_sharers
  FOR EACH ROW EXECUTE FUNCTION public.locker_sharers_guard();

-- Keeps the locker's sharer count in step (the locker guard below recounts on every such update).
CREATE FUNCTION public.locker_sharers_touch_locker() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_id uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.locker_id ELSE NEW.locker_id END;
BEGIN
  UPDATE public.lockers l
     SET sharer_count = (SELECT count(*) FROM public.locker_sharers s WHERE s.locker_id = v_id AND s.ended_at IS NULL)
   WHERE l.id = v_id;
  RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION public.locker_sharers_touch_locker() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER locker_sharers_touch_locker AFTER INSERT OR UPDATE OR DELETE ON public.locker_sharers
  FOR EACH ROW EXECUTE FUNCTION public.locker_sharers_touch_locker();

-- 5. Rules on the locker. The triggers only fire for lockers marked shared, so lockers in
--    plants without shared lockers never run this function.
CREATE FUNCTION public.lockers_shared_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_active integer; v_names text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.locker_sharers s WHERE s.locker_id = OLD.id AND s.ended_at IS NULL) THEN
      RAISE EXCEPTION 'Locker % is shared. End sharing before deleting it.', OLD.locker_number USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.is_shared AND NOT public.site_allows_shared(NEW.site_id) THEN
    RAISE EXCEPTION 'Shared lockers are not available in this plant' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN NEW.sharer_count := 0; RETURN NEW; END IF;

  SELECT count(*), string_agg(s.employee_name, ', ') INTO v_active, v_names
    FROM public.locker_sharers s WHERE s.locker_id = NEW.id AND s.ended_at IS NULL;
  NEW.sharer_count := v_active;
  IF v_active > 0 THEN
    IF NOT NEW.is_shared THEN
      RAISE EXCEPTION 'Locker % is still shared with %. End sharing first.', NEW.locker_number, v_names USING ERRCODE = '23514';
    END IF;
    IF NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'Locker % is shared with %. End sharing before deleting it.', NEW.locker_number, v_names USING ERRCODE = '23514';
    END IF;
    IF NEW.status::text <> 'active' OR (coalesce(btrim(NEW.employee_name), '') = '' AND coalesce(btrim(NEW.badge_number), '') = '') THEN
      RAISE EXCEPTION 'Locker % is shared with %. Promote them to main occupant or end sharing first.', NEW.locker_number, v_names USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM public.locker_sharers s
               WHERE s.locker_id = NEW.id AND s.ended_at IS NULL
                 AND (lower(btrim(s.badge_number)) = lower(btrim(coalesce(NEW.badge_number, '')))
                   OR (nullif(regexp_replace(upper(coalesce(NEW.national_id, '')), '[^0-9A-Z]', '', 'g'), '') IS NOT NULL
                       AND regexp_replace(upper(coalesce(s.national_id, '')), '[^0-9A-Z]', '', 'g') = regexp_replace(upper(NEW.national_id), '[^0-9A-Z]', '', 'g')))) THEN
      RAISE EXCEPTION 'The main occupant of locker % cannot be the same person as its sharer', NEW.locker_number USING ERRCODE = '23505';
    END IF;
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.lockers_shared_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER lockers_shared_guard_insert BEFORE INSERT ON public.lockers
  FOR EACH ROW WHEN (NEW.is_shared) EXECUTE FUNCTION public.lockers_shared_guard();
CREATE TRIGGER lockers_shared_guard_update BEFORE UPDATE ON public.lockers
  FOR EACH ROW WHEN (OLD.is_shared OR NEW.is_shared OR NEW.sharer_count <> 0) EXECUTE FUNCTION public.lockers_shared_guard();
CREATE TRIGGER lockers_shared_guard_delete BEFORE DELETE ON public.lockers
  FOR EACH ROW WHEN (OLD.is_shared) EXECUTE FUNCTION public.lockers_shared_guard();

-- 6. Masked locker view: three new columns at the end.
CREATE OR REPLACE VIEW public.lockers_masked WITH (security_invoker = true) AS
 SELECT id, locker_number, unit_type, key_lock, location, row_label, badge_number, employee_name, status,
    physical_key_status, spare_key_status, remark, batch_intake, created_at, updated_at, deleted_at,
    deletion_reason, deleted_by, work_location,
        CASE
            WHEN ( SELECT public.can_view_national_id(auth.uid()) AS can_view_national_id) THEN national_id
            ELSE public.mask_national_id(national_id)
        END AS national_id,
    custom_status, map_location, site_id, category, is_shared, max_sharers, sharer_count
   FROM public.lockers l;

-- 7. Masked read of sharers for people who may see lockers in the plant. National IDs are always masked here.
CREATE FUNCTION public.locker_sharers_masked_rows(_site_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, site_id uuid, locker_id uuid, locker_number text, employee_name text, badge_number text,
               national_id text, work_location text, added_at timestamptz, added_by_email text, ended_at timestamptz,
               ended_by_email text, ended_reason text, ended_kind text, termination_date date, termination_type text,
               reason_code text, reason_category text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT s.id, s.site_id, s.locker_id, l.locker_number, s.employee_name, s.badge_number,
         public.mask_national_id(s.national_id), s.work_location, s.added_at, s.added_by_email, s.ended_at,
         s.ended_by_email, s.ended_reason, s.ended_kind, s.termination_date, s.termination_type,
         s.reason_code, s.reason_category
  FROM public.locker_sharers s
  JOIN public.lockers l ON l.id = s.locker_id AND l.deleted_at IS NULL
  WHERE s.site_id = (SELECT public.resolve_site(_site_id))
    AND (SELECT public.can_access_lockers(auth.uid()))
$function$;
REVOKE ALL ON FUNCTION public.locker_sharers_masked_rows(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.locker_sharers_masked_rows(uuid) TO authenticated, service_role;

-- Lockers whose active sharer matches a search (name, badge, or national ID for people allowed to see IDs).
CREATE FUNCTION public.sharer_locker_ids(_site_id uuid, _search text) RETURNS SETOF uuid
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT s.locker_id
  FROM public.locker_sharers s
  WHERE coalesce(_search, '') <> ''
    AND s.site_id = (SELECT public.resolve_site(_site_id))
    AND s.ended_at IS NULL
    AND (SELECT public.can_access_lockers(auth.uid()))
    AND (s.employee_name ILIKE '%' || _search || '%'
      OR s.badge_number ILIKE '%' || _search || '%'
      OR ((SELECT public.can_view_national_id(auth.uid())) AND s.national_id ILIKE '%' || _search || '%'))
$function$;
REVOKE ALL ON FUNCTION public.sharer_locker_ids(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sharer_locker_ids(uuid, text) TO authenticated, service_role;

-- 8. Plant setup now also says whether shared lockers are allowed.
CREATE OR REPLACE FUNCTION public.plant_categories(_site_id uuid DEFAULT NULL::uuid) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'site_id', s.id,
    'scheme', s.category_scheme,
    'allow_shared_lockers', s.allow_shared_lockers,
    'categories', coalesce((
      SELECT jsonb_agg(jsonb_build_object('code', c.code, 'label', c.label, 'sort_order', c.sort_order,
                                          'units_per_cabinet', c.units_per_cabinet) ORDER BY c.sort_order, c.code)
      FROM public.site_categories c WHERE c.site_id = s.id), '[]'::jsonb))
  FROM public.sites s
  WHERE s.id = (SELECT public.resolve_site(_site_id))
$function$;

-- 9. Sharer actions
CREATE FUNCTION public.set_locker_shared(_locker_id uuid, _shared boolean) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE l public.lockers; v_email text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF _shared IS NULL THEN RAISE EXCEPTION 'Choose shared or not shared' USING ERRCODE = '22023'; END IF;
  SELECT * INTO l FROM public.lockers WHERE id = _locker_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.has_site_access(l.site_id) THEN RAISE EXCEPTION 'Locker not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.site_allows_shared(l.site_id) THEN
    RAISE EXCEPTION 'Shared lockers are not available in this plant' USING ERRCODE = '42501';
  END IF;
  IF l.is_shared IS DISTINCT FROM _shared THEN
    v_email := coalesce(auth.jwt() ->> 'email', (SELECT p.email FROM public.profiles p WHERE p.id = auth.uid()));
    PERFORM set_config('app.change_source', 'shared-locker', true);
    UPDATE public.lockers SET is_shared = _shared WHERE id = l.id;
    INSERT INTO public.locker_change_log (site_id, locker_id, locker_number, changed_by, changed_by_email, field, old_value, new_value, source, action)
    VALUES (l.site_id, l.id, l.locker_number, auth.uid(), v_email, 'shared',
            CASE WHEN l.is_shared THEN 'Yes' ELSE 'No' END, CASE WHEN _shared THEN 'Yes' ELSE 'No' END, 'shared-locker', 'update');
  END IF;
  RETURN jsonb_build_object('locker', (SELECT to_jsonb(m) FROM public.lockers_masked m WHERE m.id = l.id));
END $function$;
REVOKE ALL ON FUNCTION public.set_locker_shared(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_locker_shared(uuid, boolean) TO authenticated, service_role;

CREATE FUNCTION public.add_locker_sharer(_locker_id uuid, _employee_name text, _badge_number text,
                                         _national_id text DEFAULT NULL::text, _work_location text DEFAULT NULL::text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE l public.lockers; v_email text; v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission(auth.uid(), 'locker_management'::public.app_permission) THEN
    RAISE EXCEPTION 'You are not allowed to edit lockers' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO l FROM public.lockers WHERE id = _locker_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.has_site_access(l.site_id) THEN RAISE EXCEPTION 'Locker not found' USING ERRCODE = 'P0002'; END IF;
  v_email := coalesce(auth.jwt() ->> 'email', (SELECT p.email FROM public.profiles p WHERE p.id = auth.uid()));
  PERFORM set_config('app.change_source', 'shared-locker', true);
  INSERT INTO public.locker_sharers (site_id, locker_id, locker_number, employee_name, badge_number, national_id, work_location, added_by, added_by_email)
  VALUES (l.site_id, l.id, l.locker_number, _employee_name, _badge_number, _national_id, _work_location, auth.uid(), v_email)
  RETURNING id INTO v_id;
  INSERT INTO public.locker_change_log (site_id, locker_id, locker_number, changed_by, changed_by_email, field, old_value, new_value, source, action)
  SELECT l.site_id, l.id, l.locker_number, auth.uid(), v_email, 'sharer', NULL,
         'Added: ' || s.employee_name || ' (' || s.badge_number || ')', 'shared-locker', 'update'
  FROM public.locker_sharers s WHERE s.id = v_id;
  RETURN jsonb_build_object(
    'locker', (SELECT to_jsonb(m) FROM public.lockers_masked m WHERE m.id = l.id),
    'sharer', (SELECT to_jsonb(r) FROM public.locker_sharers_masked_rows(l.site_id) r WHERE r.id = v_id));
END $function$;
REVOKE ALL ON FUNCTION public.add_locker_sharer(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_locker_sharer(uuid, text, text, text, text) TO authenticated, service_role;

CREATE FUNCTION public.end_locker_sharer(_sharer_id uuid, _reason text, _termination_date date DEFAULT NULL::date,
                                         _termination_type text DEFAULT NULL::text, _reason_code text DEFAULT NULL::text,
                                         _reason_category text DEFAULT NULL::text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.locker_sharers; v_locker uuid; v_email text; v_reason text := nullif(btrim(coalesce(_reason, '')), '');
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission(auth.uid(), 'locker_management'::public.app_permission) THEN
    RAISE EXCEPTION 'You are not allowed to edit lockers' USING ERRCODE = '42501';
  END IF;
  IF v_reason IS NULL THEN RAISE EXCEPTION 'A reason is required to end sharing' USING ERRCODE = '22023'; END IF;
  IF _termination_type IS NOT NULL AND _termination_type NOT IN ('Voluntary', 'Involuntary') THEN RAISE EXCEPTION 'Invalid termination type' USING ERRCODE = '22023'; END IF;
  IF _reason_code IS NOT NULL AND _reason_code NOT IN ('RESIGN', 'AWOL', 'RTV', 'OTHER') THEN RAISE EXCEPTION 'Invalid reason code' USING ERRCODE = '22023'; END IF;

  SELECT locker_id INTO v_locker FROM public.locker_sharers WHERE id = _sharer_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sharer not found' USING ERRCODE = 'P0002'; END IF;
  -- Same lock order as every other sharer action: locker first, then the sharer.
  PERFORM 1 FROM public.lockers WHERE id = v_locker FOR UPDATE;
  SELECT * INTO s FROM public.locker_sharers WHERE id = _sharer_id FOR UPDATE;
  IF NOT FOUND OR NOT public.has_site_access(s.site_id) THEN RAISE EXCEPTION 'Sharer not found' USING ERRCODE = 'P0002'; END IF;

  IF s.ended_at IS NULL THEN
    v_email := coalesce(auth.jwt() ->> 'email', (SELECT p.email FROM public.profiles p WHERE p.id = auth.uid()));
    PERFORM set_config('app.change_source', 'shared-locker', true);
    UPDATE public.locker_sharers
       SET ended_at = now(), ended_by = auth.uid(), ended_by_email = v_email, ended_reason = v_reason, ended_kind = 'ended',
           termination_date = coalesce(_termination_date, (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date),
           termination_type = _termination_type, reason_code = _reason_code, reason_category = _reason_category
     WHERE id = s.id;
    INSERT INTO public.locker_change_log (site_id, locker_id, locker_number, changed_by, changed_by_email, field, old_value, new_value, source, action)
    VALUES (s.site_id, s.locker_id, s.locker_number, auth.uid(), v_email, 'sharer',
            s.employee_name || ' (' || s.badge_number || ')', 'Sharing ended: ' || v_reason, 'shared-locker', 'update');
  END IF;
  RETURN jsonb_build_object(
    'status', CASE WHEN s.ended_at IS NULL THEN 'ended' ELSE 'noop' END,
    'locker', (SELECT to_jsonb(m) FROM public.lockers_masked m WHERE m.id = s.locker_id),
    'sharer', (SELECT to_jsonb(r) FROM public.locker_sharers_masked_rows(s.site_id) r WHERE r.id = s.id));
END $function$;
REVOKE ALL ON FUNCTION public.end_locker_sharer(uuid, text, date, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.end_locker_sharer(uuid, text, date, text, text, text) TO authenticated, service_role;

-- Terminates the main occupant through the existing atomic termination and moves the sharer
-- into the main occupant fields, all in one transaction. terminate_locker_atomic itself is unchanged.
CREATE FUNCTION public.terminate_shared_locker_promote(_locker_id uuid, _sharer_id uuid, _termination_date date, _reason text,
                                                       _termination_type text DEFAULT NULL::text, _reason_code text DEFAULT NULL::text,
                                                       _reason_category text DEFAULT NULL::text, _reason_detail text DEFAULT NULL::text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE l public.lockers; s public.locker_sharers; v_email text; v_result jsonb; v_old text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only an administrator can terminate a locker' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO l FROM public.lockers WHERE id = _locker_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.has_site_access(l.site_id) THEN RAISE EXCEPTION 'Locker not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO s FROM public.locker_sharers WHERE id = _sharer_id AND locker_id = l.id AND ended_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This person is no longer sharing locker %', l.locker_number USING ERRCODE = 'P0002'; END IF;
  IF coalesce(btrim(l.employee_name), '') = '' AND coalesce(btrim(l.badge_number), '') = '' THEN
    RAISE EXCEPTION 'Locker % has no main occupant to terminate', l.locker_number USING ERRCODE = '23514';
  END IF;
  v_email := coalesce(auth.jwt() ->> 'email', (SELECT p.email FROM public.profiles p WHERE p.id = auth.uid()));
  v_old := coalesce(l.employee_name, '') || ' (' || coalesce(l.badge_number, '') || ')';

  UPDATE public.locker_sharers
     SET ended_at = now(), ended_by = auth.uid(), ended_by_email = v_email,
         ended_reason = 'Promoted to main occupant', ended_kind = 'promoted'
   WHERE id = s.id;

  v_result := public.terminate_locker_atomic(l.id, _termination_date, _reason, 'empty'::public.locker_status,
                                             _termination_type, _reason_code, _reason_category, _reason_detail);
  IF v_result ->> 'status' <> 'terminated' THEN
    RAISE EXCEPTION 'Locker % could not be terminated', l.locker_number USING ERRCODE = '23514';
  END IF;

  PERFORM set_config('app.change_source', 'shared-promote', true);
  UPDATE public.lockers
     SET employee_name = s.employee_name, badge_number = s.badge_number, national_id = s.national_id,
         work_location = s.work_location, status = 'active'::public.locker_status,
         batch_intake = to_char((s.added_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date, 'YYYY-MM-DD')
   WHERE id = l.id
   RETURNING * INTO l;

  INSERT INTO public.locker_occupancy (site_id, category, locker_number, locker_row, locker_location_by_row, key_lock_type,
                                       badge_number, employee_name, national_id, work_location, status, batch_intake_date,
                                       remarks, source_filename)
  VALUES (l.site_id, coalesce(l.category, public.derive_occ_category(l.locker_number), 'main'), l.locker_number, l.row_label,
          l.location, l.key_lock, l.badge_number, l.employee_name, l.national_id, l.work_location, 'Active',
          (s.added_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date, 'Promoted from sharer', 'shared-promotion');

  INSERT INTO public.locker_change_log (site_id, locker_id, locker_number, changed_by, changed_by_email, field, old_value, new_value, source, action)
  VALUES (l.site_id, l.id, l.locker_number, auth.uid(), v_email, 'sharer', v_old,
          'Promoted to main occupant: ' || s.employee_name || ' (' || s.badge_number || ')', 'shared-promote', 'update');

  RETURN v_result || jsonb_build_object(
    'locker', to_jsonb(l),
    'promoted_sharer_id', s.id,
    'occupancy_rows', coalesce((SELECT jsonb_agg(x ORDER BY x.created_at, x.id) FROM public.locker_occupancy x
                                 WHERE x.site_id = l.site_id AND lower(btrim(x.locker_number)) = lower(btrim(l.locker_number))), '[]'::jsonb));
END $function$;
REVOKE ALL ON FUNCTION public.terminate_shared_locker_promote(uuid, uuid, date, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.terminate_shared_locker_promote(uuid, uuid, date, text, text, text, text, text) TO authenticated, service_role;

-- 10. Reveal a sharer's national ID through the existing audited reveal.
CREATE OR REPLACE FUNCTION public.reveal_national_id(_record_id uuid, _table_name text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  uid  uuid := auth.uid();
  recent_count int;
  nid text;
  sid uuid;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF NOT public.can_view_national_id(uid) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;

  -- Best-effort rate limit: 20 reveals per 5 minutes per user.
  SELECT count(*) INTO recent_count
  FROM public.national_id_access_log
  WHERE user_id = uid
    AND accessed_at > now() - interval '5 minutes';

  IF recent_count >= 20 THEN
    RAISE EXCEPTION 'rate limit exceeded: too many National ID reveals in the last 5 minutes'
      USING ERRCODE = '42901';
  END IF;

  IF _table_name = 'lockers' THEN
    SELECT national_id, site_id INTO nid, sid FROM public.lockers WHERE id = _record_id AND site_id IN (SELECT public.user_site_ids());
  ELSIF _table_name = 'locker_occupancy' THEN
    SELECT national_id, site_id INTO nid, sid FROM public.locker_occupancy WHERE id = _record_id AND site_id IN (SELECT public.user_site_ids());
  ELSIF _table_name = 'locker_sharers' THEN
    SELECT national_id, site_id INTO nid, sid FROM public.locker_sharers WHERE id = _record_id AND site_id IN (SELECT public.user_site_ids());
  ELSE
    RAISE EXCEPTION 'unsupported table: %', _table_name;
  END IF;

  IF sid IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.national_id_access_log (site_id, user_id, record_id, table_name)
  VALUES (sid, uid, _record_id, _table_name);

  RETURN nid;
END;
$function$;

-- 11. Occupancy: every active sharer is their own Active row (only in plants that allow shared lockers).
CREATE OR REPLACE FUNCTION public.search_occupancy(_search text DEFAULT ''::text, _status text DEFAULT 'all'::text, _category text DEFAULT 'all'::text, _location text DEFAULT 'all'::text, _sort_col text DEFAULT 'locker'::text, _sort_dir text DEFAULT 'asc'::text, _limit integer DEFAULT 100, _offset integer DEFAULT 0, _reason text DEFAULT 'all'::text, _site_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_sort text;
  v_dir text;
  v_sql text;
  v_res jsonb;
  v_site uuid;
  v_shared boolean;
BEGIN
  v_site := public.resolve_site(_site_id);
  v_shared := public.site_allows_shared(v_site);
  _limit := least(greatest(coalesce(_limit, 100), 1), 1000);
  _offset := greatest(coalesce(_offset, 0), 0);

  v_sort := CASE _sort_col
    WHEN 'status' THEN 'max(coalesce(status, ''''))'
    WHEN 'badge' THEN 'max(coalesce(badge_number, ''''))'
    WHEN 'emp' THEN 'max(coalesce(employee_name, ''''))'
    WHEN 'nid' THEN 'max(coalesce(national_id, ''''))'
    WHEN 'intake' THEN 'max(coalesce(batch_intake_date::text, ''''))'
    WHEN 'term' THEN 'max(coalesce(termination_date::text, ''''))'
    WHEN 'work' THEN 'max(coalesce(work_location, ''''))'
    WHEN 'cat' THEN 'max(coalesce(category, ''''))'
    ELSE 'max(public.locker_sort_text(locker_number))'
  END;
  v_dir := CASE WHEN lower(coalesce(_sort_dir, 'asc')) = 'desc' THEN ' DESC' ELSE ' ASC' END;

  v_sql :=
  $q$
  WITH occ AS (
    SELECT o.id::text AS id, o.category, o.locker_number, o.locker_row, o.locker_unit,
           o.locker_location_by_row, o.key_lock_type, o.badge_number, o.employee_name,
           o.national_id, o.work_location, o.contact, o.status, o.batch_intake_date,
           o.termination_date, o.gradeset, o.department, o.remarks, o.source_filename, o.termination_type,o.reason_code,o.reason_category,
           false AS __synthetic%SH_COL%
    FROM public.locker_occupancy_masked o
    WHERE o.site_id = $6
  ), synth AS (
    SELECT 'synthetic-' || l.id::text AS id,
           coalesce(l.category, public.derive_occ_category(l.locker_number), 'main') AS category,
           l.locker_number, l.row_label AS locker_row, NULL::text AS locker_unit,
           l.location AS locker_location_by_row, l.key_lock AS key_lock_type,
           CASE WHEN l.status::text = 'active' THEN l.badge_number END AS badge_number,
           CASE WHEN l.status::text = 'active' THEN l.employee_name END AS employee_name,
           CASE WHEN l.status::text = 'active' THEN l.national_id END AS national_id,
           CASE WHEN l.status::text = 'active' THEN l.work_location END AS work_location,
           NULL::text AS contact,
           CASE WHEN l.status::text = 'active' THEN 'Active' ELSE coalesce(l.status::text, 'vacant') END AS status,
           NULL::date AS batch_intake_date, NULL::date AS termination_date,
           NULL::text AS gradeset, NULL::text AS department, l.remark AS remarks,
           NULL::text AS source_filename,NULL::text AS termination_type,NULL::text AS reason_code,NULL::text AS reason_category, true AS __synthetic%SH_COL%
    FROM public.lockers_masked l
    WHERE l.site_id = $6 AND l.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.locker_occupancy o2 WHERE o2.site_id = $6 AND o2.locker_number = l.locker_number)
  ), all_rows AS (
    SELECT * FROM occ UNION ALL SELECT * FROM synth%SH_UNION%
  ), base AS (
    SELECT * FROM all_rows
    WHERE ($2 = 'all'
           OR ($2 = 'active' AND lower(coalesce(status, '')) = 'active')
           OR ($2 = 'terminate' AND lower(coalesce(status, '')) IN ('terminate', 'terminated'))
           OR ($2 = 'vacant' AND lower(coalesce(status, '')) IN ('', 'vacant', 'empty')))
      AND ($5 = 'all' OR (lower(coalesce(status,'')) IN ('terminate','terminated') AND reason_code=$5)) AND ($3 = 'all' OR category = $3)
      AND ($4 = 'all' OR coalesce(locker_location_by_row, '') = $4)
      AND (coalesce($1, '') = ''
           OR locker_number ILIKE '%' || $1 || '%'
           OR coalesce(employee_name, '') ILIKE '%' || $1 || '%'
           OR coalesce(badge_number, '') ILIKE '%' || $1 || '%'
           OR coalesce(national_id, '') ILIKE '%' || $1 || '%'
           OR coalesce(work_location, '') ILIKE '%' || $1 || '%'
           OR coalesce(locker_row, '') ILIKE '%' || $1 || '%'
           OR coalesce(locker_location_by_row, '') ILIKE '%' || $1 || '%')
  ), kinds AS (
    SELECT b.*,
           CASE WHEN lower(coalesce(status, '')) = 'active' THEN 1
                WHEN lower(coalesce(status, '')) IN ('terminate', 'terminated') THEN 2
                ELSE 3 END AS kind
    FROM base b
  ), ranked AS (
    SELECT k.*, row_number() OVER (
      PARTITION BY locker_number, kind%SH_PART%
      ORDER BY termination_date DESC NULLS LAST, id
    ) AS rn
    FROM kinds k
  ), picked AS (
    SELECT r.* FROM ranked r
    WHERE r.rn = 1
      AND (r.kind <= 2
           OR NOT EXISTS (SELECT 1 FROM ranked r2
                          WHERE r2.locker_number = r.locker_number AND r2.kind <= 2))
  ), pages AS (
    SELECT locker_number, %SORT% AS sk
    FROM picked GROUP BY locker_number
    ORDER BY sk %DIR%
    LIMIT %LIMIT% OFFSET %OFFSET%
  ), page_rows AS (
    SELECT p.*, g.sk FROM picked p JOIN pages g USING (locker_number)
  )
  SELECT jsonb_build_object(
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(x) - 'sk' - 'kind' - 'rn'
                                       ORDER BY x.sk %DIR%, x.kind, x.termination_date DESC NULLS LAST)
                      FROM page_rows x), '[]'::jsonb),
    'total', (SELECT count(DISTINCT locker_number) FROM picked),
    'stats', (SELECT jsonb_build_object(
        'total', count(*),
        'unique_lockers', count(DISTINCT locker_number),
        'active', count(*) FILTER (WHERE lower(coalesce(status, '')) = 'active'),
        'terminated', count(*) FILTER (WHERE lower(coalesce(status, '')) IN ('terminate', 'terminated'))
      ) FROM picked)
  )
  $q$;

  -- Plants without shared lockers run exactly the query they always ran.
  IF v_shared THEN
    v_sql := replace(v_sql, '%SH_COL%', ', false AS __shared');
    v_sql := replace(v_sql, '%SH_PART%', ', CASE WHEN __shared AND kind = 1 THEN id END');
    v_sql := replace(v_sql, '%SH_UNION%', $s$
    UNION ALL
    SELECT 'sharer-' || s.id::text, coalesce(l.category, public.derive_occ_category(l.locker_number), 'main'),
           l.locker_number, l.row_label, NULL::text, l.location, l.key_lock,
           s.badge_number, s.employee_name, s.national_id, s.work_location, NULL::text,
           CASE WHEN s.ended_at IS NULL THEN 'Active' ELSE 'Terminate' END,
           (s.added_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date, s.termination_date,
           NULL::text, NULL::text, s.ended_reason, 'shared-locker'::text,
           s.termination_type, s.reason_code, s.reason_category, false, true
    FROM public.locker_sharers_masked_rows($6) s
    JOIN public.lockers_masked l ON l.id = s.locker_id AND l.deleted_at IS NULL
    WHERE s.ended_kind IS DISTINCT FROM 'promoted'$s$);
  ELSE
    v_sql := replace(v_sql, '%SH_COL%', '');
    v_sql := replace(v_sql, '%SH_PART%', '');
    v_sql := replace(v_sql, '%SH_UNION%', '');
  END IF;
  v_sql := replace(v_sql, '%SORT%', v_sort);
  v_sql := replace(v_sql, '%DIR%', v_dir);
  v_sql := replace(v_sql, '%LIMIT%', _limit::text);
  v_sql := replace(v_sql, '%OFFSET%', _offset::text);

  EXECUTE v_sql
    INTO v_res
    USING coalesce(_search, ''), coalesce(_status, 'all'), coalesce(_category, 'all'), coalesce(_location, 'all'),coalesce(_reason,'all'), v_site;

  RETURN v_res;
END;
$function$;

-- 12. Lockers search: also finds a locker through its sharer, plus a Shared filter.
DROP FUNCTION public.search_lockers(text, text, text, text, boolean, boolean, text[], text[], text, text, integer, integer, uuid, text);
CREATE OR REPLACE FUNCTION public.search_lockers(_search text DEFAULT ''::text, _status text DEFAULT 'all'::text, _location text DEFAULT 'all'::text, _key_lock text DEFAULT 'all'::text, _missing_nid boolean DEFAULT false, _missing_badge boolean DEFAULT false, _status_in text[] DEFAULT NULL::text[], _location_in text[] DEFAULT NULL::text[], _sort_col text DEFAULT 'num'::text, _sort_dir text DEFAULT 'asc'::text, _limit integer DEFAULT 100, _offset integer DEFAULT 0, _site_id uuid DEFAULT NULL::uuid, _category text DEFAULT 'all'::text, _shared boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_order text;
  v_where text;
  v_where_noflags text;
  v_sql text;
  v_res jsonb;
  v_site uuid;
  v_shared boolean;
BEGIN
  v_site := public.resolve_site(_site_id);
  v_shared := public.site_allows_shared(v_site);
  _limit := least(greatest(coalesce(_limit, 100), 1), 1000);
  _offset := greatest(coalesce(_offset, 0), 0);

  v_order := CASE _sort_col
    WHEN 'loc' THEN 'location'
    WHEN 'key_lock' THEN 'key_lock'
    WHEN 'badge' THEN 'badge_number'
    WHEN 'nid' THEN 'national_id'
    WHEN 'emp' THEN 'employee_name'
    WHEN 'work' THEN 'work_location'
    WHEN 'status' THEN 'status::text'
    WHEN 'batch' THEN 'batch_intake'
    WHEN 'row' THEN 'row_label'
    ELSE 'public.locker_sort_text(locker_number)'
  END;
  v_order := v_order || CASE WHEN lower(coalesce(_sort_dir, 'asc')) = 'desc'
    THEN ' DESC NULLS LAST' ELSE ' ASC NULLS LAST' END;

  v_where := $w$
    site_id = $9
    AND deleted_at IS NULL
    AND (coalesce($1, '') = ''
         OR locker_number ILIKE '%' || $1 || '%'
         OR coalesce(employee_name, '') ILIKE '%' || $1 || '%'
         OR coalesce(badge_number, '') ILIKE '%' || $1 || '%'
         OR coalesce(key_lock, '') ILIKE '%' || $1 || '%'%SH_SEARCH%)
    AND ($2 = 'all'
         OR ($2 LIKE 'custom:%' AND coalesce(btrim(custom_status), '') = substr($2, 8))
         OR ($2 NOT LIKE 'custom:%' AND status::text = $2 AND coalesce(btrim(custom_status), '') = ''))
    AND ($3 = 'all' OR location = $3)
    AND ($4 = 'all'
         OR ($4 = '__none__' AND coalesce(btrim(key_lock), '') = '')
         OR ($4 <> '__none__' AND btrim(coalesce(key_lock, '')) = $4))
    AND (NOT $5 OR (status::text = 'active' AND coalesce(btrim(national_id), '') = ''))
    AND (NOT $6 OR (status::text = 'active' AND coalesce(btrim(badge_number), '') = ''))
    AND ($7 IS NULL OR status::text = ANY($7))
    AND ($8 IS NULL OR location = ANY($8))
    AND ($10 = 'all' OR category = $10)%SH_FILTER%
  $w$;

  -- Plants without shared lockers keep exactly the filter they always had.
  IF v_shared THEN
    v_where := replace(v_where, '%SH_SEARCH%', $s$
         OR id IN (SELECT public.sharer_locker_ids($9, $1))$s$);
    v_where := replace(v_where, '%SH_FILTER%', $s$
    AND (NOT $11 OR is_shared)$s$);
  ELSE
    v_where := replace(v_where, '%SH_SEARCH%', '');
    v_where := replace(v_where, '%SH_FILTER%', $s$
    AND NOT $11$s$);
  END IF;

  v_where_noflags := replace(replace(v_where, 'NOT $5', 'NOT false'), 'NOT $6', 'NOT false');

  v_sql :=
    'WITH base AS (SELECT * FROM public.lockers_masked WHERE ' || v_where || '), '
    || 'base_all AS (SELECT * FROM public.lockers_masked WHERE ' || v_where_noflags || '), '
    || 'page AS (SELECT b.*, row_number() OVER (ORDER BY ' || v_order || ') AS __rn '
    || '         FROM base b ORDER BY ' || v_order || ' LIMIT ' || _limit || ' OFFSET ' || _offset || ') '
    || 'SELECT jsonb_build_object('
    || '  ''rows'', coalesce((SELECT jsonb_agg(to_jsonb(p) - ''__rn'' ORDER BY p.__rn) FROM page p), ''[]''::jsonb),'
    || '  ''total'', (SELECT count(*) FROM base),'
    || '  ''missing_nid'', (SELECT count(*) FROM base_all WHERE status::text = ''active'' AND coalesce(btrim(national_id), '''') = ''''),'
    || '  ''missing_badge'', (SELECT count(*) FROM base_all WHERE status::text = ''active'' AND coalesce(btrim(badge_number), '''') = '''')'
    || ')';

  EXECUTE v_sql
    INTO v_res
    USING coalesce(_search, ''), coalesce(_status, 'all'), coalesce(_location, 'all'),
          coalesce(_key_lock, 'all'), coalesce(_missing_nid, false), coalesce(_missing_badge, false),
          _status_in, _location_in, v_site, coalesce(_category, 'all'), coalesce(_shared, false);

  RETURN v_res;
END;
$function$;
REVOKE ALL ON FUNCTION public.search_lockers(text, text, text, text, boolean, boolean, text[], text[], text, text, integer, integer, uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_lockers(text, text, text, text, boolean, boolean, text[], text[], text, text, integer, integer, uuid, text, boolean) TO authenticated, service_role;
