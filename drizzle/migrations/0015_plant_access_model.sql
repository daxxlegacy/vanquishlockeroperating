-- Assigned plant for every user (the only plant a non-admin can use).
CREATE TABLE public.user_sites (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES public.sites(id),
  assigned_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX user_sites_site_idx ON public.user_sites (site_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_sites TO authenticated;
GRANT ALL ON public.user_sites TO service_role;
ALTER TABLE public.user_sites ENABLE ROW LEVEL SECURITY;

-- Plants each admin may open.
CREATE TABLE public.admin_site_access (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES public.sites(id) ON DELETE CASCADE,
  granted_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, site_id)
);
CREATE INDEX admin_site_access_site_idx ON public.admin_site_access (site_id);
GRANT SELECT, INSERT, DELETE ON public.admin_site_access TO authenticated;
GRANT ALL ON public.admin_site_access TO service_role;
ALTER TABLE public.admin_site_access ENABLE ROW LEVEL SECURITY;

-- Starting rows: every existing user is assigned P1; admins keep the plants they already had.
INSERT INTO public.user_sites (user_id, site_id)
  SELECT id, 'c0a1e5ce-0000-4000-8000-000000000001' FROM public.profiles;
INSERT INTO public.admin_site_access (user_id, site_id, granted_by)
  SELECT a.user_id, a.site_id, a.granted_by FROM public.user_site_access a
  WHERE EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = a.user_id AND r.role = 'admin');

CREATE POLICY "Assigned plant visible to self or admin" ON public.user_sites FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Admins assign plant" ON public.user_sites FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Admins change assigned plant" ON public.user_sites FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Admins remove assigned plant" ON public.user_sites FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

CREATE POLICY "Admin plant access visible to self or admin" ON public.admin_site_access FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Admins grant admin plant access" ON public.admin_site_access FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Admins revoke admin plant access" ON public.admin_site_access FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

-- The single source of truth for "which plants may the caller use".
CREATE OR REPLACE FUNCTION public.user_site_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.site_id FROM public.admin_site_access a
   WHERE a.user_id = auth.uid() AND public.has_role(auth.uid(), 'admin'::public.app_role)
  UNION
  SELECT u.site_id FROM public.user_sites u
   WHERE u.user_id = auth.uid() AND NOT public.has_role(auth.uid(), 'admin'::public.app_role)
$$;

CREATE OR REPLACE FUNCTION public.has_site_access(_site_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _site_id IN (SELECT public.user_site_ids())
$$;

CREATE OR REPLACE FUNCTION public.resolve_site(_site_id uuid DEFAULT NULL::uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid := coalesce(_site_id, public.default_site_id());
BEGIN
  IF coalesce(auth.role(), '') = 'service_role' THEN RETURN v; END IF;
  IF auth.uid() IS NULL OR v NOT IN (SELECT public.user_site_ids()) THEN
    RAISE EXCEPTION 'No access to this site' USING ERRCODE = '42501';
  END IF;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.can_access_ticket_attachment(_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.support_request_replies r
    WHERE r.attachment_path = _name
      AND r.site_id NOT IN (SELECT public.user_site_ids()))
$$;

CREATE OR REPLACE FUNCTION public.list_my_sites() RETURNS TABLE(id uuid, code text, name text, sort_order integer, locker_count bigint, occupant_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id, s.code, s.name, s.sort_order,
    CASE WHEN public.can_access_lockers(auth.uid()) THEN (SELECT count(*) FROM public.lockers l WHERE l.site_id = s.id AND l.deleted_at IS NULL) END,
    CASE WHEN public.can_access_lockers(auth.uid()) THEN (SELECT count(*) FROM public.locker_occupancy o WHERE o.site_id = s.id AND o.status ILIKE 'active') END
  FROM public.sites s
  WHERE s.active AND s.id IN (SELECT public.user_site_ids())
  ORDER BY s.sort_order
$$;

-- Becoming an admin keeps the plant the user was assigned to.
CREATE FUNCTION public.grant_admin_assigned_site() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.role = 'admin'::public.app_role THEN
    INSERT INTO public.admin_site_access (user_id, site_id, granted_by)
      SELECT u.user_id, u.site_id, auth.uid() FROM public.user_sites u WHERE u.user_id = NEW.user_id
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.grant_admin_assigned_site() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER user_roles_grant_admin_site AFTER INSERT OR UPDATE OF role ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.grant_admin_assigned_site();

-- Retire the earlier many-to-many list: read-only, no longer consulted.
DROP POLICY "Admins grant site access" ON public.user_site_access;
DROP POLICY "Admins revoke site access" ON public.user_site_access;
REVOKE INSERT, DELETE ON public.user_site_access FROM authenticated;
COMMENT ON TABLE public.user_site_access IS 'DEPRECATED: replaced by user_sites (assigned plant) and admin_site_access (plants an admin may open).';