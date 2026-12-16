-- Plant chosen by the caller for this request (header x-plant-id), or NULL when none was sent.
-- A malformed value resolves to the nil uuid so it matches no plant instead of widening access.
CREATE FUNCTION public.request_site_id() RETURNS uuid
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE h text;
BEGIN
  h := nullif(current_setting('request.headers', true), '')::json ->> 'x-plant-id';
  IF h IS NULL OR h = '' THEN RETURN NULL; END IF;
  IF h ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN h::uuid; END IF;
  RETURN '00000000-0000-0000-0000-000000000000'::uuid;
END $$;
REVOKE ALL ON FUNCTION public.request_site_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_site_id() TO anon, authenticated, service_role;

-- Every plant the caller is allowed to use, regardless of the plant chosen for this request.
CREATE FUNCTION public.granted_site_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.site_id FROM public.admin_site_access a
   WHERE a.user_id = auth.uid() AND public.has_role(auth.uid(), 'admin'::public.app_role)
  UNION
  SELECT u.site_id FROM public.user_sites u
   WHERE u.user_id = auth.uid() AND NOT public.has_role(auth.uid(), 'admin'::public.app_role)
$$;
REVOKE ALL ON FUNCTION public.granted_site_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.granted_site_ids() TO authenticated, service_role;

-- Allowed plants narrowed to the plant chosen for this request, when one was sent.
CREATE OR REPLACE FUNCTION public.user_site_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT g FROM public.granted_site_ids() g
   WHERE public.request_site_id() IS NULL OR g = public.request_site_id()
$$;

-- Plant a new row is filed under when the caller does not name one.
-- TEMPORARY: the P1 fallback serves the published app until the plant-aware version is live.
CREATE FUNCTION public.current_site_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce(public.request_site_id(), public.default_site_id())
$$;
REVOKE ALL ON FUNCTION public.current_site_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_site_id() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.resolve_site(_site_id uuid DEFAULT NULL::uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid := coalesce(_site_id, public.current_site_id());
BEGIN
  IF coalesce(auth.role(), '') = 'service_role' THEN RETURN v; END IF;
  IF auth.uid() IS NULL OR v NOT IN (SELECT public.user_site_ids()) THEN
    RAISE EXCEPTION 'No access to this site' USING ERRCODE = '42501';
  END IF;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.list_my_sites() RETURNS TABLE(id uuid, code text, name text, sort_order integer, locker_count bigint, occupant_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id, s.code, s.name, s.sort_order,
    CASE WHEN public.can_access_lockers(auth.uid()) THEN (SELECT count(*) FROM public.lockers l WHERE l.site_id = s.id AND l.deleted_at IS NULL) END,
    CASE WHEN public.can_access_lockers(auth.uid()) THEN (SELECT count(*) FROM public.locker_occupancy o WHERE o.site_id = s.id AND o.status ILIKE 'active') END
  FROM public.sites s
  WHERE s.active AND s.id IN (SELECT public.granted_site_ids())
  ORDER BY s.sort_order
$$;

DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
      JOIN information_schema.tables tb ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name AND tb.table_type = 'BASE TABLE'
     WHERE c.table_schema = 'public' AND c.column_name = 'site_id' AND c.column_default IS NOT NULL
  LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN site_id SET DEFAULT public.current_site_id()', t);
  END LOOP;
END $$;