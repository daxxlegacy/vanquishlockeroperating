-- Spare key quantity tracking: plants with sites.track_spare_key_qty only (P2, P2A, P3). P1 stays off.

ALTER TABLE public.sites ADD COLUMN track_spare_key_qty boolean NOT NULL DEFAULT false;
UPDATE public.sites SET track_spare_key_qty = true WHERE code IN ('P2', 'P2A', 'P3');

CREATE FUNCTION public.site_tracks_spare_keys(_site_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT coalesce((SELECT s.track_spare_key_qty FROM public.sites s WHERE s.id = _site_id), false)
$$;
REVOKE ALL ON FUNCTION public.site_tracks_spare_keys(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.site_tracks_spare_keys(uuid) TO authenticated, service_role;

ALTER TABLE public.lockers
  ADD COLUMN spare_key_total integer,
  ADD COLUMN spare_key_taken integer NOT NULL DEFAULT 0;
ALTER TABLE public.lockers
  ADD CONSTRAINT lockers_spare_key_total_check CHECK (spare_key_total IS NULL OR (spare_key_total >= 0 AND spare_key_total <= 99)),
  ADD CONSTRAINT lockers_spare_key_taken_check CHECK (spare_key_taken >= 0 AND spare_key_taken <= coalesce(spare_key_total, 0));

-- Log of every take / return / set total / adjustment. No national ID is stored here.
CREATE TABLE public.spare_key_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES public.sites(id),
  locker_id uuid,
  locker_number text NOT NULL,
  action text NOT NULL CHECK (action IN ('take', 'return', 'set_total', 'adjust')),
  quantity integer NOT NULL DEFAULT 0,
  taken_by_name text,
  taken_by_badge text,
  note text,
  changed_by uuid,
  changed_by_email text,
  changed_at timestamptz NOT NULL DEFAULT now(),
  total_before integer,
  total_after integer,
  taken_before integer NOT NULL DEFAULT 0,
  taken_after integer NOT NULL DEFAULT 0
);
CREATE INDEX spare_key_log_site_time_idx ON public.spare_key_log (site_id, changed_at DESC);
CREATE INDEX spare_key_log_locker_time_idx ON public.spare_key_log (locker_id, changed_at DESC);
GRANT SELECT ON public.spare_key_log TO authenticated;
GRANT ALL ON public.spare_key_log TO service_role;
ALTER TABLE public.spare_key_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read spare key log" ON public.spare_key_log FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Site access required" ON public.spare_key_log AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids()))
  WITH CHECK (site_id IN (SELECT public.user_site_ids()));

-- Counts change only through the functions below (or service-role restore), only in a
-- plant that tracks them, and never on a numeric lock.
CREATE FUNCTION public.lockers_spare_key_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'Spare key counts change only through Take key, Return key or Set total' USING ERRCODE = '42501';
  END IF;
  IF NEW.spare_key_total IS NOT NULL OR NEW.spare_key_taken <> 0 THEN
    IF NOT public.site_tracks_spare_keys(NEW.site_id) THEN
      RAISE EXCEPTION 'Spare key quantities are not tracked in this plant';
    END IF;
    IF coalesce(NEW.key_lock, '') ~* 'numeric' THEN
      RAISE EXCEPTION 'A numeric lock has no spare key';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.lockers_spare_key_guard() FROM PUBLIC, anon;

CREATE TRIGGER lockers_spare_key_guard_insert BEFORE INSERT ON public.lockers
  FOR EACH ROW WHEN (NEW.spare_key_total IS NOT NULL OR NEW.spare_key_taken <> 0)
  EXECUTE FUNCTION public.lockers_spare_key_guard();
CREATE TRIGGER lockers_spare_key_guard_update BEFORE UPDATE ON public.lockers
  FOR EACH ROW WHEN (OLD.spare_key_total IS DISTINCT FROM NEW.spare_key_total OR OLD.spare_key_taken IS DISTINCT FROM NEW.spare_key_taken)
  EXECUTE FUNCTION public.lockers_spare_key_guard();

-- A counted locker whose key lock becomes a numeric lock loses its counts, with a log entry.
CREATE FUNCTION public.lockers_spare_key_numeric_clear() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF coalesce(NEW.key_lock, '') ~* 'numeric' AND coalesce(OLD.key_lock, '') !~* 'numeric'
     AND NEW.spare_key_total IS NOT DISTINCT FROM OLD.spare_key_total AND NEW.spare_key_taken = OLD.spare_key_taken THEN
    INSERT INTO public.spare_key_log (site_id, locker_id, locker_number, action, quantity, note, changed_by, changed_by_email,
                                      total_before, total_after, taken_before, taken_after)
    VALUES (NEW.site_id, NEW.id, NEW.locker_number, 'adjust', 0, 'Key lock changed to a numeric lock; spare key counts cleared',
            auth.uid(), auth.jwt() ->> 'email', OLD.spare_key_total, NULL, OLD.spare_key_taken, 0);
    NEW.spare_key_total := NULL;
    NEW.spare_key_taken := 0;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.lockers_spare_key_numeric_clear() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER lockers_spare_key_numeric_clear BEFORE UPDATE OF key_lock ON public.lockers
  FOR EACH ROW WHEN (OLD.spare_key_total IS NOT NULL AND NEW.key_lock IS DISTINCT FROM OLD.key_lock)
  EXECUTE FUNCTION public.lockers_spare_key_numeric_clear();

-- The existing spare key status that goes with the counts. Manual statuses are never overwritten.
CREATE FUNCTION public.spare_key_status_for(_current public.key_status, _total integer, _taken integer) RETURNS public.key_status
LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $$
  SELECT CASE
    WHEN _current IN ('missing', 'damaged', 'taken_for_cleaning') THEN _current
    WHEN coalesce(_taken, 0) > 0 THEN 'taken'::public.key_status
    WHEN coalesce(_total, 0) > 0 THEN 'available'::public.key_status
    WHEN _current IN ('available', 'taken', 'with_employee') THEN NULL
    ELSE _current
  END
$$;
REVOKE ALL ON FUNCTION public.spare_key_status_for(public.key_status, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spare_key_status_for(public.key_status, integer, integer) TO authenticated, service_role;

-- One locked step for take / return / set total. Not callable directly.
CREATE FUNCTION public.spare_key_apply(_locker_id uuid, _action text, _qty integer, _total integer, _name text, _badge text, _note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE l public.lockers%ROWTYPE; v_email text; v_total integer; v_taken integer; v_qty integer := 0; v_log uuid;
        v_name text := nullif(left(btrim(coalesce(_name, '')), 120), '');
        v_badge text := nullif(left(btrim(coalesce(_badge, '')), 40), '');
        v_note text := nullif(left(btrim(coalesce(_note, '')), 500), '');
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO l FROM public.lockers
   WHERE id = _locker_id AND deleted_at IS NULL AND site_id IN (SELECT public.user_site_ids())
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Locker not found in this plant'; END IF;
  IF NOT public.site_tracks_spare_keys(l.site_id) THEN
    RAISE EXCEPTION 'Spare key quantities are not tracked in this plant';
  END IF;
  IF coalesce(l.key_lock, '') ~* 'numeric' THEN
    RAISE EXCEPTION 'Locker % has a numeric lock, so it has no spare key', l.locker_number;
  END IF;
  v_total := l.spare_key_total;
  v_taken := l.spare_key_taken;

  IF _action = 'take' THEN
    v_qty := coalesce(_qty, 1);
    IF v_qty < 1 THEN RAISE EXCEPTION 'Quantity must be at least 1'; END IF;
    IF v_name IS NULL OR v_badge IS NULL THEN RAISE EXCEPTION 'Enter the name and badge of the person taking the key'; END IF;
    IF v_total IS NULL THEN RAISE EXCEPTION 'Set the total number of spare keys for locker % first', l.locker_number; END IF;
    IF v_total - v_taken <= 0 THEN RAISE EXCEPTION 'No spare key is available for locker %', l.locker_number; END IF;
    IF v_total - v_taken < v_qty THEN RAISE EXCEPTION 'Only % spare key(s) available for locker %', v_total - v_taken, l.locker_number; END IF;
    v_taken := v_taken + v_qty;
  ELSIF _action = 'return' THEN
    v_qty := coalesce(_qty, 1);
    IF v_qty < 1 THEN RAISE EXCEPTION 'Quantity must be at least 1'; END IF;
    IF v_taken <= 0 THEN RAISE EXCEPTION 'No spare key of locker % is taken', l.locker_number; END IF;
    IF v_taken < v_qty THEN RAISE EXCEPTION 'Only % spare key(s) of locker % are taken', v_taken, l.locker_number; END IF;
    v_taken := v_taken - v_qty;
  ELSIF _action = 'set_total' THEN
    IF _total IS NOT NULL AND (_total < 0 OR _total > 99) THEN RAISE EXCEPTION 'Total keys must be between 0 and 99'; END IF;
    IF coalesce(_total, 0) < v_taken THEN
      RAISE EXCEPTION '% spare key(s) of locker % are still taken; return them first or set the total to at least %', v_taken, l.locker_number, v_taken;
    END IF;
    IF _total IS NOT DISTINCT FROM v_total THEN
      RETURN jsonb_build_object('changed', false, 'locker', (SELECT to_jsonb(m) FROM public.lockers_masked m WHERE m.id = l.id));
    END IF;
    v_total := _total;
  ELSE
    RAISE EXCEPTION 'Unknown spare key action';
  END IF;

  SELECT p.email INTO v_email FROM public.profiles p WHERE p.id = auth.uid();
  PERFORM set_config('app.change_source', 'spare_key', true);
  UPDATE public.lockers
     SET spare_key_total = v_total, spare_key_taken = v_taken,
         spare_key_status = public.spare_key_status_for(l.spare_key_status, v_total, v_taken)
   WHERE id = l.id;
  INSERT INTO public.spare_key_log (site_id, locker_id, locker_number, action, quantity, taken_by_name, taken_by_badge, note,
                                    changed_by, changed_by_email, total_before, total_after, taken_before, taken_after)
  VALUES (l.site_id, l.id, l.locker_number, _action, v_qty,
          CASE WHEN _action = 'take' THEN v_name END, CASE WHEN _action = 'take' THEN v_badge END, v_note,
          auth.uid(), v_email, l.spare_key_total, v_total, l.spare_key_taken, v_taken)
  RETURNING id INTO v_log;
  RETURN jsonb_build_object('changed', true, 'log_id', v_log,
                            'locker', (SELECT to_jsonb(m) FROM public.lockers_masked m WHERE m.id = l.id));
END $$;
REVOKE ALL ON FUNCTION public.spare_key_apply(uuid, text, integer, integer, text, text, text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.spare_key_take(_locker_id uuid, _qty integer DEFAULT 1, _name text DEFAULT NULL, _badge text DEFAULT NULL, _note text DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT public.spare_key_apply(_locker_id, 'take', _qty, NULL, _name, _badge, _note)
$$;
CREATE FUNCTION public.spare_key_return(_locker_id uuid, _qty integer DEFAULT 1, _note text DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT public.spare_key_apply(_locker_id, 'return', _qty, NULL, NULL, NULL, _note)
$$;
CREATE FUNCTION public.spare_key_set_total(_locker_id uuid, _total integer, _note text DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT public.spare_key_apply(_locker_id, 'set_total', NULL, _total, NULL, NULL, _note)
$$;
REVOKE ALL ON FUNCTION public.spare_key_take(uuid, integer, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.spare_key_return(uuid, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.spare_key_set_total(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spare_key_take(uuid, integer, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.spare_key_return(uuid, integer, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.spare_key_set_total(uuid, integer, text) TO authenticated, service_role;

-- Bulk set total: [{ "id": uuid, "total": int }], at most 2000 per call. Lockers that cannot
-- take the total are skipped with a reason; everything else is saved and logged together.
CREATE FUNCTION public.spare_key_bulk_set_total(_changes jsonb, _note text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE item jsonb; l public.lockers%ROWTYPE; v_site uuid; v_email text; v_total integer; v_ids uuid[] := '{}';
        v_skipped jsonb := '[]'::jsonb; v_note text := nullif(left(btrim(coalesce(_note, '')), 500), '');
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(_changes) IS DISTINCT FROM 'array' OR jsonb_array_length(_changes) > 2000 THEN
    RAISE EXCEPTION 'Expected at most 2000 lockers';
  END IF;
  v_site := public.resolve_site(NULL);
  IF v_site IS NULL OR NOT public.has_site_access(v_site) THEN
    RAISE EXCEPTION 'Plant access required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.site_tracks_spare_keys(v_site) THEN
    RAISE EXCEPTION 'Spare key quantities are not tracked in this plant';
  END IF;
  SELECT p.email INTO v_email FROM public.profiles p WHERE p.id = auth.uid();
  PERFORM set_config('app.change_source', 'spare_key_bulk', true);

  FOR item IN SELECT value FROM jsonb_array_elements(_changes) ORDER BY value ->> 'id' LOOP
    IF coalesce(item ->> 'id', '') !~ '^[0-9a-fA-F-]{36}$' OR coalesce(item ->> 'total', '') !~ '^[0-9]{1,2}$' THEN
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', item ->> 'id', 'reason', 'Total keys must be a whole number from 0 to 99'));
      CONTINUE;
    END IF;
    v_total := (item ->> 'total')::integer;
    SELECT * INTO l FROM public.lockers WHERE id = (item ->> 'id')::uuid AND site_id = v_site AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', item ->> 'id', 'reason', 'Locker not found in this plant'));
      CONTINUE;
    END IF;
    IF coalesce(l.key_lock, '') ~* 'numeric' THEN
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', l.id, 'locker_number', l.locker_number, 'reason', 'Numeric lock (no spare key)'));
      CONTINUE;
    END IF;
    IF v_total < l.spare_key_taken THEN
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', l.id, 'locker_number', l.locker_number, 'reason', l.spare_key_taken || ' key(s) still taken'));
      CONTINUE;
    END IF;
    IF l.spare_key_total IS NOT DISTINCT FROM v_total THEN CONTINUE; END IF;
    UPDATE public.lockers
       SET spare_key_total = v_total,
           spare_key_status = public.spare_key_status_for(l.spare_key_status, v_total, l.spare_key_taken)
     WHERE id = l.id;
    INSERT INTO public.spare_key_log (site_id, locker_id, locker_number, action, quantity, note, changed_by, changed_by_email,
                                      total_before, total_after, taken_before, taken_after)
    VALUES (l.site_id, l.id, l.locker_number, 'set_total', 0, coalesce(v_note, 'Bulk set total'), auth.uid(), v_email,
            l.spare_key_total, v_total, l.spare_key_taken, l.spare_key_taken);
    v_ids := v_ids || l.id;
  END LOOP;

  RETURN jsonb_build_object(
    'updated', coalesce(array_length(v_ids, 1), 0),
    'skipped', v_skipped,
    'lockers', coalesce((SELECT jsonb_agg(to_jsonb(m)) FROM public.lockers_masked m WHERE m.id = ANY(v_ids)), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.spare_key_bulk_set_total(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spare_key_bulk_set_total(jsonb, text) TO authenticated, service_role;

-- The masked locker view carries the two counts (appended; existing columns unchanged).
CREATE OR REPLACE VIEW public.lockers_masked WITH (security_invoker = true) AS
 SELECT id, locker_number, unit_type, key_lock, location, row_label, badge_number, employee_name, status,
    physical_key_status, spare_key_status, remark, batch_intake, created_at, updated_at, deleted_at,
    deletion_reason, deleted_by, work_location,
        CASE
            WHEN ( SELECT can_view_national_id(auth.uid()) AS can_view_national_id) THEN national_id
            ELSE mask_national_id(national_id)
        END AS national_id,
    custom_status, map_location, site_id, category, is_shared, max_sharers, sharer_count,
    spare_key_total, spare_key_taken
   FROM public.lockers l;

-- The plant setup tells the app whether this plant counts spare keys.
CREATE OR REPLACE FUNCTION public.plant_categories(_site_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'site_id', s.id,
    'scheme', s.category_scheme,
    'allow_shared_lockers', s.allow_shared_lockers,
    'track_spare_key_qty', s.track_spare_key_qty,
    'categories', coalesce((
      SELECT jsonb_agg(jsonb_build_object('code', c.code, 'label', c.label, 'sort_order', c.sort_order,
                                          'units_per_cabinet', c.units_per_cabinet) ORDER BY c.sort_order, c.code)
      FROM public.site_categories c WHERE c.site_id = s.id), '[]'::jsonb))
  FROM public.sites s
  WHERE s.id = (SELECT public.resolve_site(_site_id))
$function$;

-- Spare Keys list: optional "out of keys" filter and key totals, only in plants that count keys.
DROP FUNCTION public.search_spare_keys(text, text, text, integer, integer, uuid, text);
CREATE FUNCTION public.search_spare_keys(_search text DEFAULT ''::text, _spare text DEFAULT 'all'::text, _location text DEFAULT 'all'::text, _limit integer DEFAULT 100, _offset integer DEFAULT 0, _site_id uuid DEFAULT NULL::uuid, _category text DEFAULT 'all'::text, _out_of_keys boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH site AS (
    SELECT (SELECT public.resolve_site(_site_id)) AS id
  ), eligible AS (
    SELECT * FROM public.lockers_masked
    WHERE site_id = (SELECT id FROM site)
      AND deleted_at IS NULL
      AND coalesce(key_lock, '') !~* 'numeric'
  ), base AS (
    SELECT * FROM eligible
    WHERE (coalesce(_search, '') = ''
           OR locker_number ILIKE '%' || _search || '%'
           OR location ILIKE '%' || _search || '%')
      AND (coalesce(_spare, 'all') = 'all'
           OR coalesce(spare_key_status::text, 'unknown') = _spare)
      AND (coalesce(_location, 'all') = 'all' OR location = _location)
      AND (coalesce(_category, 'all') = 'all' OR category = _category)
      AND (NOT coalesce(_out_of_keys, false)
           OR (spare_key_total IS NOT NULL AND spare_key_total - spare_key_taken <= 0))
  ), page AS (
    SELECT b.*, row_number() OVER (ORDER BY public.locker_sort_text(locker_number)) AS __rn
    FROM base b
    ORDER BY public.locker_sort_text(locker_number)
    LIMIT least(greatest(coalesce(_limit, 100), 1), 1000)
    OFFSET greatest(coalesce(_offset, 0), 0)
  )
  SELECT jsonb_build_object(
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(p) - '__rn' ORDER BY p.__rn) FROM page p), '[]'::jsonb),
    'total', (SELECT count(*) FROM base),
    'eligible_total', (SELECT count(*) FROM eligible),
    'counts', coalesce((SELECT jsonb_object_agg(k, c) FROM (
        SELECT coalesce(spare_key_status::text, 'unknown') AS k, count(*) AS c
        FROM eligible GROUP BY 1
      ) s), '{}'::jsonb),
    'locations', coalesce((SELECT jsonb_agg(v ORDER BY v) FROM (
        SELECT DISTINCT location AS v FROM eligible WHERE location IS NOT NULL
      ) s), '[]'::jsonb)
  ) || CASE WHEN (SELECT public.site_tracks_spare_keys((SELECT id FROM site))) THEN jsonb_build_object('keys', (
      SELECT jsonb_build_object(
        'total', coalesce(sum(spare_key_total), 0),
        'taken', coalesce(sum(spare_key_taken), 0),
        'available', coalesce(sum(spare_key_total - spare_key_taken), 0),
        'out_of_keys', count(*) FILTER (WHERE spare_key_total IS NOT NULL AND spare_key_total - spare_key_taken <= 0),
        'unknown_total', count(*) FILTER (WHERE spare_key_total IS NULL))
      FROM eligible)) ELSE '{}'::jsonb END;
$function$;
REVOKE ALL ON FUNCTION public.search_spare_keys(text, text, text, integer, integer, uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_spare_keys(text, text, text, integer, integer, uuid, text, boolean) TO authenticated, service_role;