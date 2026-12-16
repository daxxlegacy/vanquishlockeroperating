
-- Plant-specific locker categories. P1 keeps deriving Full/Staff/Shoe/HR from the number;
-- P2 and P3 store Full Locker (main) / IDL Locker (idl) on each locker.

-- 1. Withdraw the "single-letter Z = Shoe" change: restore the original rule.
CREATE OR REPLACE FUNCTION public.derive_occ_category(_raw text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  n text := upper(regexp_replace(coalesce(_raw, ''), '\s', '', 'g'));
  m text[];
BEGIN
  IF n = '' THEN RETURN NULL; END IF;

  m := regexp_match(n, '^LK([0-9]{2})$');
  IF m IS NOT NULL THEN
    IF m[1]::int BETWEEN 1 AND 40 THEN RETURN 'hr'; ELSE RETURN NULL; END IF;
  END IF;

  IF n ~ '^[0-9]+[A-Z]+$' THEN RETURN 'main'; END IF;

  m := regexp_match(n, '^([A-Z]+)([0-9]+)$');
  IF m IS NOT NULL THEN
    IF length(m[1]) = 1 THEN
      IF m[1] = 'Z' THEN RETURN NULL; ELSE RETURN 'shoe'; END IF;
    ELSIF length(m[1]) BETWEEN 2 AND 3 THEN
      RETURN 'staff';
    END IF;
    RETURN NULL;
  END IF;

  RETURN NULL;
END;
$function$;

-- 2. Per-plant category setup.
ALTER TABLE public.sites ADD COLUMN category_scheme text NOT NULL DEFAULT 'standard';
ALTER TABLE public.sites ADD CONSTRAINT sites_category_scheme_check CHECK (category_scheme IN ('standard', 'manual'));
UPDATE public.sites SET category_scheme = 'manual' WHERE code IN ('P2', 'P3');

CREATE TABLE public.site_categories (
  site_id uuid NOT NULL REFERENCES public.sites(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code IN ('main', 'staff', 'shoe', 'hr', 'idl')),
  label text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  units_per_cabinet integer CHECK (units_per_cabinet IS NULL OR units_per_cabinet > 0),
  PRIMARY KEY (site_id, code)
);
GRANT SELECT ON public.site_categories TO authenticated;
GRANT ALL ON public.site_categories TO service_role;
ALTER TABLE public.site_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Plant categories visible to members and admins" ON public.site_categories
  FOR SELECT TO authenticated
  USING ((site_id IN (SELECT public.user_site_ids())) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

INSERT INTO public.site_categories (site_id, code, label, sort_order, units_per_cabinet)
SELECT s.id, v.code, v.label, v.sort_order, v.units
FROM public.sites s
JOIN (VALUES
  ('standard', 'main', 'Full Locker', 1, 18),
  ('standard', 'staff', 'Staff Locker', 2, 18),
  ('standard', 'shoe', 'Shoe Locker', 3, 40),
  ('standard', 'hr', 'HR Locker', 4, 40),
  ('manual', 'main', 'Full Locker', 1, 18),
  ('manual', 'idl', 'IDL Locker', 2, NULL)
) v(scheme, code, label, sort_order, units) ON v.scheme = s.category_scheme;

-- 3. Stored category on lockers (NULL in plants that derive it from the number).
ALTER TABLE public.lockers ADD COLUMN category text;
UPDATE public.lockers l SET category = 'main'
FROM public.sites s WHERE s.id = l.site_id AND s.category_scheme = 'manual';
ALTER TABLE public.lockers ADD CONSTRAINT lockers_category_check
  CHECK (category IS NULL OR category IN ('main', 'staff', 'shoe', 'hr', 'idl'));
CREATE INDEX lockers_site_category_idx ON public.lockers (site_id, category) WHERE category IS NOT NULL;

ALTER TABLE public.locker_occupancy DROP CONSTRAINT locker_occupancy_category_check;
ALTER TABLE public.locker_occupancy ADD CONSTRAINT locker_occupancy_category_check
  CHECK (category = ANY (ARRAY['main'::text, 'staff'::text, 'shoe'::text, 'hr'::text, 'idl'::text]));

CREATE OR REPLACE VIEW public.lockers_masked WITH (security_invoker = true) AS
 SELECT id,
    locker_number,
    unit_type,
    key_lock,
    location,
    row_label,
    badge_number,
    employee_name,
    status,
    physical_key_status,
    spare_key_status,
    remark,
    batch_intake,
    created_at,
    updated_at,
    deleted_at,
    deletion_reason,
    deleted_by,
    work_location,
        CASE
            WHEN ( SELECT can_view_national_id(auth.uid()) AS can_view_national_id) THEN national_id
            ELSE mask_national_id(national_id)
        END AS national_id,
    custom_status,
    map_location,
    site_id,
    category
   FROM public.lockers l;

-- 4. In manual plants a locker always has one of the plant's categories (default Full Locker).
CREATE FUNCTION public.lockers_manual_category() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.sites WHERE id = NEW.site_id AND category_scheme = 'manual') THEN
    RETURN NEW;
  END IF;
  IF NEW.category IS NULL THEN NEW.category := 'main'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.site_categories WHERE site_id = NEW.site_id AND code = NEW.category) THEN
    RAISE EXCEPTION 'Category % is not used in this plant', NEW.category USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.lockers_manual_category() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER lockers_manual_category BEFORE INSERT OR UPDATE OF category ON public.lockers
  FOR EACH ROW EXECUTE FUNCTION public.lockers_manual_category();

-- 5. In manual plants an occupancy row always carries its locker's stored category.
CREATE FUNCTION public.occupancy_manual_category() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.sites WHERE id = NEW.site_id AND category_scheme = 'manual') THEN
    RETURN NEW;
  END IF;
  SELECT l.category INTO v FROM public.lockers l
  WHERE l.site_id = NEW.site_id AND l.locker_number IN (NEW.locker_number, upper(btrim(NEW.locker_number)))
  ORDER BY (l.deleted_at IS NULL) DESC LIMIT 1;
  NEW.category := coalesce(
    v,
    (SELECT c.code FROM public.site_categories c WHERE c.site_id = NEW.site_id AND c.code = NEW.category),
    'main');
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.occupancy_manual_category() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_occupancy_manual_category BEFORE INSERT OR UPDATE ON public.locker_occupancy
  FOR EACH ROW EXECUTE FUNCTION public.occupancy_manual_category();

-- 6. The category setup of the plant in use.
CREATE FUNCTION public.plant_categories(_site_id uuid DEFAULT NULL::uuid) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'site_id', s.id,
    'scheme', s.category_scheme,
    'categories', coalesce((
      SELECT jsonb_agg(jsonb_build_object('code', c.code, 'label', c.label, 'sort_order', c.sort_order,
                                          'units_per_cabinet', c.units_per_cabinet) ORDER BY c.sort_order, c.code)
      FROM public.site_categories c WHERE c.site_id = s.id), '[]'::jsonb))
  FROM public.sites s
  WHERE s.id = (SELECT public.resolve_site(_site_id))
$function$;
REVOKE ALL ON FUNCTION public.plant_categories(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plant_categories(uuid) TO authenticated, service_role;

-- 7. Move lockers between a manual plant's categories; lockers and occupancy change together.
CREATE FUNCTION public.reclassify_lockers(_locker_ids uuid[], _category text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_site uuid; v_email text; v_new_label text; v_ids uuid[]; v_occ integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF _locker_ids IS NULL OR coalesce(array_length(_locker_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('updated', 0, 'occupancy_rows', 0, 'lockers', '[]'::jsonb);
  END IF;
  IF array_length(_locker_ids, 1) > 5000 THEN RAISE EXCEPTION 'Expected at most 5000 lockers'; END IF;

  v_site := public.resolve_site(NULL);
  IF v_site IS NULL OR NOT public.has_site_access(v_site) THEN
    RAISE EXCEPTION 'Plant access required' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sites WHERE id = v_site AND category_scheme = 'manual') THEN
    RAISE EXCEPTION 'Categories in this plant come from the locker number and cannot be moved';
  END IF;
  SELECT label INTO v_new_label FROM public.site_categories WHERE site_id = v_site AND code = _category;
  IF NOT FOUND THEN RAISE EXCEPTION 'Category % is not used in this plant', _category; END IF;

  SELECT p.email INTO v_email FROM public.profiles p WHERE p.id = auth.uid();
  PERFORM set_config('app.change_source', 'reclassify', true);

  WITH target AS (
    SELECT l.id, l.category AS old_category
    FROM public.lockers l
    WHERE l.id = ANY(_locker_ids) AND l.site_id = v_site AND l.deleted_at IS NULL
      AND l.category IS DISTINCT FROM _category
    ORDER BY l.id
    FOR UPDATE
  ), upd AS (
    UPDATE public.lockers l SET category = _category
    FROM target t WHERE l.id = t.id
    RETURNING l.id, l.locker_number, t.old_category
  ), logged AS (
    INSERT INTO public.locker_change_log (site_id, locker_id, locker_number, changed_by, changed_by_email, field, old_value, new_value, source, action)
    SELECT v_site, u.id, u.locker_number, auth.uid(), v_email, 'category',
           coalesce((SELECT c.label FROM public.site_categories c WHERE c.site_id = v_site AND c.code = u.old_category), u.old_category),
           v_new_label, 'reclassify', 'update'
    FROM upd u
    RETURNING 1
  )
  SELECT array_agg(u.id) INTO v_ids FROM upd u, (SELECT count(*) FROM logged) n;

  IF v_ids IS NULL THEN
    RETURN jsonb_build_object('updated', 0, 'occupancy_rows', 0, 'lockers', '[]'::jsonb);
  END IF;

  UPDATE public.locker_occupancy o SET category = _category
  WHERE o.site_id = v_site AND o.category IS DISTINCT FROM _category
    AND o.locker_number IN (SELECT l.locker_number FROM public.lockers l WHERE l.id = ANY(v_ids));
  GET DIAGNOSTICS v_occ = ROW_COUNT;

  RETURN jsonb_build_object(
    'updated', coalesce(array_length(v_ids, 1), 0),
    'occupancy_rows', v_occ,
    'lockers', coalesce((SELECT jsonb_agg(to_jsonb(m)) FROM public.lockers_masked m WHERE m.id = ANY(v_ids)), '[]'::jsonb));
END $function$;
REVOKE ALL ON FUNCTION public.reclassify_lockers(uuid[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reclassify_lockers(uuid[], text) TO authenticated, service_role;

-- 8. Occupancy stand-in rows use the stored category when a locker has one (NULL in P1, so P1 is unchanged).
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
BEGIN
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
           false AS __synthetic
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
           NULL::text AS source_filename,NULL::text AS termination_type,NULL::text AS reason_code,NULL::text AS reason_category, true AS __synthetic
    FROM public.lockers_masked l
    WHERE l.site_id = $6 AND l.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.locker_occupancy o2 WHERE o2.site_id = $6 AND o2.locker_number = l.locker_number)
  ), all_rows AS (
    SELECT * FROM occ UNION ALL SELECT * FROM synth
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
      PARTITION BY locker_number, kind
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

  v_sql := replace(v_sql, '%SORT%', v_sort);
  v_sql := replace(v_sql, '%DIR%', v_dir);
  v_sql := replace(v_sql, '%LIMIT%', _limit::text);
  v_sql := replace(v_sql, '%OFFSET%', _offset::text);

  EXECUTE v_sql
    INTO v_res
    USING coalesce(_search, ''), coalesce(_status, 'all'), coalesce(_category, 'all'), coalesce(_location, 'all'),coalesce(_reason,'all'), public.resolve_site(_site_id);

  RETURN v_res;
END;
$function$;

-- 9. Optional category filter on the Lockers and Spare Keys searches (default: all).
DROP FUNCTION public.search_lockers(text, text, text, text, boolean, boolean, text[], text[], text, text, integer, integer, uuid);
CREATE FUNCTION public.search_lockers(_search text DEFAULT ''::text, _status text DEFAULT 'all'::text, _location text DEFAULT 'all'::text, _key_lock text DEFAULT 'all'::text, _missing_nid boolean DEFAULT false, _missing_badge boolean DEFAULT false, _status_in text[] DEFAULT NULL::text[], _location_in text[] DEFAULT NULL::text[], _sort_col text DEFAULT 'num'::text, _sort_dir text DEFAULT 'asc'::text, _limit integer DEFAULT 100, _offset integer DEFAULT 0, _site_id uuid DEFAULT NULL::uuid, _category text DEFAULT 'all'::text)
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
BEGIN
  v_site := public.resolve_site(_site_id);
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
         OR coalesce(key_lock, '') ILIKE '%' || $1 || '%')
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
    AND ($10 = 'all' OR category = $10)
  $w$;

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
          _status_in, _location_in, v_site, coalesce(_category, 'all');

  RETURN v_res;
END;
$function$;
REVOKE ALL ON FUNCTION public.search_lockers(text, text, text, text, boolean, boolean, text[], text[], text, text, integer, integer, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_lockers(text, text, text, text, boolean, boolean, text[], text[], text, text, integer, integer, uuid, text) TO authenticated, service_role;

DROP FUNCTION public.search_spare_keys(text, text, text, integer, integer, uuid);
CREATE FUNCTION public.search_spare_keys(_search text DEFAULT ''::text, _spare text DEFAULT 'all'::text, _location text DEFAULT 'all'::text, _limit integer DEFAULT 100, _offset integer DEFAULT 0, _site_id uuid DEFAULT NULL::uuid, _category text DEFAULT 'all'::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH eligible AS (
    SELECT * FROM public.lockers_masked
    WHERE site_id = (SELECT public.resolve_site(_site_id))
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
  );
$function$;
REVOKE ALL ON FUNCTION public.search_spare_keys(text, text, text, integer, integer, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_spare_keys(text, text, text, integer, integer, uuid, text) TO authenticated, service_role;
