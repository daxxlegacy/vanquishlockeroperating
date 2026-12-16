-- ============ 1. Sites and site access ============
CREATE TABLE public.sites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code IN ('P1','P2','P3')),
  name text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.sites TO authenticated;
GRANT ALL ON public.sites TO service_role;
ALTER TABLE public.sites ENABLE ROW LEVEL SECURITY;
INSERT INTO public.sites (id, code, name, sort_order) VALUES
  ('c0a1e5ce-0000-4000-8000-000000000001','P1','Coherent Malaysia P1',1),
  ('c0a1e5ce-0000-4000-8000-000000000002','P2','Coherent Malaysia P2',2),
  ('c0a1e5ce-0000-4000-8000-000000000003','P3','Coherent Malaysia P3',3);

CREATE TABLE public.user_site_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES public.sites(id) ON DELETE CASCADE,
  granted_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, site_id)
);
CREATE INDEX user_site_access_site_idx ON public.user_site_access (site_id);
GRANT SELECT, INSERT, DELETE ON public.user_site_access TO authenticated;
GRANT ALL ON public.user_site_access TO service_role;
ALTER TABLE public.user_site_access ENABLE ROW LEVEL SECURITY;

-- Every existing user keeps P1 (same as today); the first admin also gets P2 and P3.
INSERT INTO public.user_site_access (user_id, site_id) SELECT id, 'c0a1e5ce-0000-4000-8000-000000000001' FROM public.profiles;
INSERT INTO public.user_site_access (user_id, site_id, granted_by) VALUES
  ('79cdd08d-489c-403a-bfa8-452e6fb7ca25','c0a1e5ce-0000-4000-8000-000000000002','79cdd08d-489c-403a-bfa8-452e6fb7ca25'), ('79cdd08d-489c-403a-bfa8-452e6fb7ca25','c0a1e5ce-0000-4000-8000-000000000003','79cdd08d-489c-403a-bfa8-452e6fb7ca25');

CREATE FUNCTION public.user_site_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT site_id FROM public.user_site_access WHERE user_id = auth.uid()
$$;
REVOKE ALL ON FUNCTION public.user_site_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_site_ids() TO anon, authenticated, service_role;

CREATE FUNCTION public.has_site_access(_site_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_site_access WHERE user_id = auth.uid() AND site_id = _site_id)
$$;
REVOKE ALL ON FUNCTION public.has_site_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_site_access(uuid) TO authenticated, service_role;

CREATE FUNCTION public.default_site_id() RETURNS uuid
LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT 'c0a1e5ce-0000-4000-8000-000000000001'::uuid $$;
COMMENT ON FUNCTION public.default_site_id() IS 'TEMPORARY (multi-site Phase 2): P1 fallback so the published app keeps working until Phase 3 always sends a site.';

CREATE FUNCTION public.resolve_site(_site_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid := coalesce(_site_id, public.default_site_id());
BEGIN
  IF coalesce(auth.role(), '') = 'service_role' THEN RETURN v; END IF;
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_site_access a WHERE a.user_id = auth.uid() AND a.site_id = v) THEN
    RAISE EXCEPTION 'No access to this site' USING ERRCODE = '42501';
  END IF;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.resolve_site(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_site(uuid) TO authenticated, service_role;

CREATE FUNCTION public.site_id_from_code(_code text) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid;
BEGIN
  SELECT id INTO v FROM public.sites WHERE code = upper(coalesce(nullif(btrim(_code), ''), 'P1')) AND active;
  IF v IS NULL THEN RAISE EXCEPTION 'unknown site' USING ERRCODE = '22023'; END IF;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.site_id_from_code(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.site_id_from_code(text) TO service_role;

CREATE POLICY "Sites visible to members and admins" ON public.sites FOR SELECT TO authenticated
  USING (id IN (SELECT public.user_site_ids()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Site access visible to self or admin" ON public.user_site_access FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Admins grant site access" ON public.user_site_access FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Admins revoke site access" ON public.user_site_access FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

-- ============ 2. site_id on every site table (existing rows become P1) ============

ALTER TABLE public.lockers ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.lockers SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.lockers ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.lockers ADD CONSTRAINT lockers_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.lockers.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.locker_occupancy ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.locker_occupancy SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.locker_occupancy ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.locker_occupancy ADD CONSTRAINT locker_occupancy_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.locker_occupancy.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.terminations ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.terminations SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.terminations ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.terminations ADD CONSTRAINT terminations_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.terminations.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.transfer_swap_history ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.transfer_swap_history SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.transfer_swap_history ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.transfer_swap_history ADD CONSTRAINT transfer_swap_history_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.transfer_swap_history.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.transfer_swap_history_clears ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.transfer_swap_history_clears SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.transfer_swap_history_clears ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.transfer_swap_history_clears ADD CONSTRAINT transfer_swap_history_clears_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.transfer_swap_history_clears.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.status_change_log ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.status_change_log SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.status_change_log ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.status_change_log ADD CONSTRAINT status_change_log_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.status_change_log.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.locker_change_log ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.locker_change_log SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.locker_change_log ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.locker_change_log ADD CONSTRAINT locker_change_log_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.locker_change_log.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.support_requests ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.support_requests SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.support_requests ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.support_requests ADD CONSTRAINT support_requests_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.support_requests.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.support_request_replies ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.support_request_replies SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.support_request_replies ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.support_request_replies ADD CONSTRAINT support_request_replies_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.support_request_replies.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.support_bulk_actions ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.support_bulk_actions SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.support_bulk_actions ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.support_bulk_actions ADD CONSTRAINT support_bulk_actions_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.support_bulk_actions.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.locker_identity_claims ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.locker_identity_claims SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.locker_identity_claims ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.locker_identity_claims ADD CONSTRAINT locker_identity_claims_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.locker_identity_claims.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.duplicate_resolution_requests ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.duplicate_resolution_requests SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.duplicate_resolution_requests ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.duplicate_resolution_requests ADD CONSTRAINT duplicate_resolution_requests_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.duplicate_resolution_requests.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.map_layouts ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.map_layouts SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.map_layouts ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.map_layouts ADD CONSTRAINT map_layouts_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.map_layouts.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.upload_history ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.upload_history SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.upload_history ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.upload_history ADD CONSTRAINT upload_history_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.upload_history.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.locker_lookup_attempts ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.locker_lookup_attempts SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.locker_lookup_attempts ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.locker_lookup_attempts ADD CONSTRAINT locker_lookup_attempts_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.locker_lookup_attempts.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.faq_assistant_log ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.faq_assistant_log SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.faq_assistant_log ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.faq_assistant_log ADD CONSTRAINT faq_assistant_log_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.faq_assistant_log.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.deletion_audit ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.deletion_audit SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.deletion_audit ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.deletion_audit ADD CONSTRAINT deletion_audit_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.deletion_audit.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.automation_runs ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.automation_runs SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.automation_runs ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.automation_runs ADD CONSTRAINT automation_runs_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.automation_runs.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.automation_run_items ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.automation_run_items SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.automation_run_items ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.automation_run_items ADD CONSTRAINT automation_run_items_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.automation_run_items.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.locker_number_rename_audit ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.locker_number_rename_audit SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.locker_number_rename_audit ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.locker_number_rename_audit ADD CONSTRAINT locker_number_rename_audit_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.locker_number_rename_audit.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.locker_location_relocation_batches ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.locker_location_relocation_batches SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.locker_location_relocation_batches ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.locker_location_relocation_batches ADD CONSTRAINT locker_location_relocation_batches_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.locker_location_relocation_batches.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.locker_location_relocation_audit ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.locker_location_relocation_audit SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.locker_location_relocation_audit ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.locker_location_relocation_audit ADD CONSTRAINT locker_location_relocation_audit_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.locker_location_relocation_audit.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

ALTER TABLE public.national_id_access_log ADD COLUMN site_id uuid DEFAULT 'c0a1e5ce-0000-4000-8000-000000000001';
UPDATE public.national_id_access_log SET site_id = 'c0a1e5ce-0000-4000-8000-000000000001' WHERE site_id IS NULL;
ALTER TABLE public.national_id_access_log ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE public.national_id_access_log ADD CONSTRAINT national_id_access_log_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
COMMENT ON COLUMN public.national_id_access_log.site_id IS 'Site this row belongs to. The P1 default is TEMPORARY until multi-site Phase 3 is published.';

-- ============ 3. Per-site uniqueness and site-leading indexes ============
ALTER TABLE public.lockers DROP CONSTRAINT lockers_locker_number_key;
ALTER TABLE public.lockers ADD CONSTRAINT lockers_site_locker_number_key UNIQUE (site_id, locker_number);
CREATE INDEX idx_lockers_site_sort ON public.lockers (site_id, public.locker_sort_text(locker_number));
CREATE INDEX idx_lockers_site_location ON public.lockers (site_id, location);
CREATE INDEX idx_lockers_site_status ON public.lockers (site_id, status);

DROP INDEX public.locker_occupancy_active_locker_unique;
CREATE UNIQUE INDEX locker_occupancy_active_locker_unique ON public.locker_occupancy (site_id, locker_number) WHERE (status ~~* 'active'::text);
DROP INDEX public.locker_occupancy_terminate_unique;
CREATE UNIQUE INDEX locker_occupancy_terminate_unique ON public.locker_occupancy (site_id, locker_number, COALESCE(lower(TRIM(BOTH FROM badge_number)), ''::text), COALESCE(lower(TRIM(BOTH FROM employee_name)), ''::text), termination_date) WHERE (lower(status) = ANY (ARRAY['terminate'::text, 'terminated'::text]));
CREATE INDEX idx_occ_site_cat_num ON public.locker_occupancy (site_id, category, locker_number);
CREATE INDEX idx_occ_site_number ON public.locker_occupancy (site_id, locker_number);
CREATE INDEX idx_occ_site_status ON public.locker_occupancy (site_id, status);

DROP INDEX public.terminations_active_identity_unique;
CREATE UNIQUE INDEX terminations_active_identity_unique ON public.terminations (site_id, locker_number, COALESCE(lower(TRIM(BOTH FROM badge_number)), ''::text), termination_date) WHERE (undone_at IS NULL);
CREATE INDEX idx_terminations_site_number ON public.terminations (site_id, locker_number);
CREATE INDEX idx_terminations_site_date ON public.terminations (site_id, termination_date DESC);

CREATE INDEX idx_status_change_log_site_time ON public.status_change_log (site_id, created_at DESC);
CREATE INDEX idx_status_change_log_site_number ON public.status_change_log (site_id, locker_number);
CREATE INDEX locker_changes_site_time ON public.locker_change_log (site_id, changed_at DESC);
CREATE INDEX locker_changes_site_number_time ON public.locker_change_log (site_id, locker_number, changed_at DESC);
CREATE INDEX idx_deletion_audit_site_time ON public.deletion_audit (site_id, created_at DESC);
CREATE INDEX transfer_swap_history_site_date_idx ON public.transfer_swap_history (site_id, occurred_on DESC);
CREATE INDEX support_requests_site_status_idx ON public.support_requests (site_id, status, created_at DESC);
CREATE INDEX idx_locker_identity_claims_site_status ON public.locker_identity_claims (site_id, status, created_at DESC);
CREATE INDEX idx_locker_lookup_attempts_site_time ON public.locker_lookup_attempts (site_id, attempted_at DESC);
ALTER TABLE public.map_layouts ADD CONSTRAINT map_layouts_site_id_key UNIQUE (site_id);

CREATE INDEX transfer_swap_history_clears_site_idx ON public.transfer_swap_history_clears (site_id);

CREATE INDEX support_request_replies_site_idx ON public.support_request_replies (site_id);

CREATE INDEX support_bulk_actions_site_idx ON public.support_bulk_actions (site_id);

CREATE INDEX duplicate_resolution_requests_site_idx ON public.duplicate_resolution_requests (site_id);

CREATE INDEX upload_history_site_idx ON public.upload_history (site_id);

CREATE INDEX faq_assistant_log_site_idx ON public.faq_assistant_log (site_id);

CREATE INDEX automation_runs_site_idx ON public.automation_runs (site_id);

CREATE INDEX automation_run_items_site_idx ON public.automation_run_items (site_id);

CREATE INDEX locker_number_rename_audit_site_idx ON public.locker_number_rename_audit (site_id);

CREATE INDEX locker_location_relocation_batches_site_idx ON public.locker_location_relocation_batches (site_id);

CREATE INDEX locker_location_relocation_audit_site_idx ON public.locker_location_relocation_audit (site_id);

CREATE INDEX national_id_access_log_site_idx ON public.national_id_access_log (site_id);

-- ============ 4. Masked views expose the site ============
CREATE OR REPLACE VIEW public.lockers_masked WITH (security_invoker = true) AS
 SELECT id, locker_number, unit_type, key_lock, location, row_label, badge_number, employee_name, status,
    physical_key_status, spare_key_status, remark, batch_intake, created_at, updated_at, deleted_at,
    deletion_reason, deleted_by, work_location,
    CASE WHEN ( SELECT public.can_view_national_id(auth.uid()) AS can_view_national_id) THEN national_id
         ELSE public.mask_national_id(national_id) END AS national_id,
    custom_status, map_location, site_id
   FROM public.lockers l;
CREATE OR REPLACE VIEW public.locker_occupancy_masked WITH (security_invoker = true) AS
 SELECT id, category, locker_number, locker_row, locker_unit, locker_location_by_row, key_lock_type,
    badge_number, employee_name, contact, status, batch_intake_date, termination_date, gradeset, department,
    remarks, source_filename, created_at, updated_at,
    CASE WHEN ( SELECT public.can_view_national_id(auth.uid()) AS can_view_national_id) THEN national_id
         ELSE public.mask_national_id(national_id) END AS national_id,
    work_location, termination_type, reason_code, reason_category, site_id
   FROM public.locker_occupancy;

-- ============ 5. Functions scoped to a site ============

DROP FUNCTION public.search_lockers(_search text, _status text, _location text, _key_lock text, _missing_nid boolean, _missing_badge boolean, _status_in text[], _location_in text[], _sort_col text, _sort_dir text, _limit integer, _offset integer);

CREATE OR REPLACE FUNCTION public.search_lockers(_search text DEFAULT ''::text, _status text DEFAULT 'all'::text, _location text DEFAULT 'all'::text, _key_lock text DEFAULT 'all'::text, _missing_nid boolean DEFAULT false, _missing_badge boolean DEFAULT false, _status_in text[] DEFAULT NULL::text[], _location_in text[] DEFAULT NULL::text[], _sort_col text DEFAULT 'num'::text, _sort_dir text DEFAULT 'asc'::text, _limit integer DEFAULT 100, _offset integer DEFAULT 0, _site_id uuid DEFAULT NULL::uuid)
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
          _status_in, _location_in, v_site;

  RETURN v_res;
END;
$function$;

REVOKE ALL ON FUNCTION public.search_lockers(text,text,text,text,boolean,boolean,text[],text[],text,text,integer,integer,uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.search_lockers(text,text,text,text,boolean,boolean,text[],text[],text,text,integer,integer,uuid) TO authenticated, service_role;

DROP FUNCTION public.locker_facets();

CREATE OR REPLACE FUNCTION public.locker_facets(_site_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'locations', coalesce((SELECT jsonb_agg(v ORDER BY v) FROM (
        SELECT DISTINCT location AS v FROM public.lockers WHERE site_id = (SELECT public.resolve_site(_site_id)) AND deleted_at IS NULL AND location IS NOT NULL
      ) s), '[]'::jsonb),
    'key_locks', coalesce((SELECT jsonb_agg(v ORDER BY v) FROM (
        SELECT DISTINCT btrim(key_lock) AS v FROM public.lockers
        WHERE site_id = (SELECT public.resolve_site(_site_id)) AND deleted_at IS NULL AND coalesce(btrim(key_lock), '') <> ''
      ) s), '[]'::jsonb),
    'custom_statuses', coalesce((SELECT jsonb_agg(v ORDER BY v) FROM (
        SELECT DISTINCT btrim(custom_status) AS v FROM public.lockers
        WHERE site_id = (SELECT public.resolve_site(_site_id)) AND deleted_at IS NULL AND coalesce(btrim(custom_status), '') <> ''
      ) s), '[]'::jsonb),
    'total', (SELECT count(*) FROM public.lockers WHERE site_id = (SELECT public.resolve_site(_site_id)) AND deleted_at IS NULL)
  );
$function$;

REVOKE ALL ON FUNCTION public.locker_facets(uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.locker_facets(uuid) TO authenticated, service_role;

DROP FUNCTION public.search_spare_keys(_search text, _spare text, _location text, _limit integer, _offset integer);

CREATE OR REPLACE FUNCTION public.search_spare_keys(_search text DEFAULT ''::text, _spare text DEFAULT 'all'::text, _location text DEFAULT 'all'::text, _limit integer DEFAULT 100, _offset integer DEFAULT 0, _site_id uuid DEFAULT NULL::uuid)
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

REVOKE ALL ON FUNCTION public.search_spare_keys(text,text,text,integer,integer,uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.search_spare_keys(text,text,text,integer,integer,uuid) TO authenticated, service_role;

DROP FUNCTION public.occupancy_facets();

CREATE OR REPLACE FUNCTION public.occupancy_facets(_site_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT jsonb_build_object('locations', coalesce((SELECT jsonb_agg(v ORDER BY v) FROM (SELECT DISTINCT location AS v FROM public.lockers WHERE site_id = (SELECT public.resolve_site(_site_id)) AND deleted_at IS NULL AND coalesce(btrim(location),'') <> '') s), '[]'::jsonb)); $function$;

REVOKE ALL ON FUNCTION public.occupancy_facets(uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.occupancy_facets(uuid) TO authenticated, service_role;

DROP FUNCTION public.search_occupancy(_search text, _status text, _category text, _location text, _sort_col text, _sort_dir text, _limit integer, _offset integer, _reason text);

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
           coalesce(public.derive_occ_category(l.locker_number), 'main') AS category,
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

REVOKE ALL ON FUNCTION public.search_occupancy(text,text,text,text,text,text,integer,integer,text,uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.search_occupancy(text,text,text,text,text,text,integer,integer,text,uuid) TO authenticated, service_role;

DROP FUNCTION public.count_occupancy_drift();

CREATE OR REPLACE FUNCTION public.count_occupancy_drift(_site_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  terminate_needed int := 0;
  activate_needed int := 0;
  duplicates int := 0;
  v_site uuid;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::app_role) OR public.can_access_lockers(auth.uid())) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;
  v_site := public.resolve_site(_site_id);

  -- Duplicates: extra active occupancy rows per locker_number beyond the first
  SELECT COALESCE(SUM(cnt - 1), 0) INTO duplicates
  FROM (
    SELECT locker_number, COUNT(*) AS cnt
    FROM public.locker_occupancy
    WHERE site_id = v_site AND status ILIKE 'active'
    GROUP BY locker_number
    HAVING COUNT(*) > 1
  ) d;

  -- Terminate-needed: active occupancy rows where the lockers page says
  -- otherwise. We only count ONE per (locker_number) — the duplicates are
  -- counted separately above.
  SELECT COUNT(*) INTO terminate_needed
  FROM (
    SELECT DISTINCT ON (o.locker_number) o.locker_number, o.employee_name, o.badge_number
    FROM public.locker_occupancy o
    WHERE o.site_id = v_site AND o.status ILIKE 'active'
    ORDER BY o.locker_number, o.updated_at DESC NULLS LAST
  ) o
  JOIN public.lockers l
    ON l.site_id = v_site AND l.locker_number = o.locker_number
   AND l.deleted_at IS NULL
  WHERE NOT (
    l.status::text ILIKE 'active'
    AND l.employee_name IS NOT NULL
    AND btrim(l.employee_name) <> ''
    AND lower(btrim(COALESCE(l.employee_name, ''))) = lower(btrim(COALESCE(o.employee_name, '')))
    AND lower(btrim(COALESCE(l.badge_number, ''))) = lower(btrim(COALESCE(o.badge_number, '')))
  );

  -- Activate-needed: lockers marked active with an employee, but NO active
  -- occupancy row for that locker_number in any category.
  SELECT COUNT(*) INTO activate_needed
  FROM public.lockers l
  WHERE l.site_id = v_site AND l.deleted_at IS NULL
    AND l.status::text ILIKE 'active'
    AND (
      (l.employee_name IS NOT NULL AND btrim(l.employee_name) <> '')
      OR (l.badge_number IS NOT NULL AND btrim(l.badge_number) <> '')
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.locker_occupancy o
      WHERE o.site_id = v_site AND o.locker_number = l.locker_number
        AND o.status ILIKE 'active'
    );

  RETURN jsonb_build_object(
    'terminate_needed', terminate_needed,
    'activate_needed', activate_needed,
    'duplicates', duplicates
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.count_occupancy_drift(uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.count_occupancy_drift(uuid) TO authenticated, service_role;

DROP FUNCTION public.find_duplicate_active_occupants();

CREATE OR REPLACE FUNCTION public.find_duplicate_active_occupants(_site_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, category text, locker_number text, employee_name text, badge_number text, national_id text, batch_intake_date date, status text, badge_key text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_site uuid;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::app_role) OR public.can_access_lockers(auth.uid())) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;
  v_site := public.resolve_site(_site_id);

  RETURN QUERY
  WITH active AS (
    SELECT o.id, o.category, o.locker_number, o.employee_name, o.badge_number,
           o.national_id, o.batch_intake_date, o.status,
           lower(btrim(o.badge_number)) AS badge_key
    FROM public.locker_occupancy o
    WHERE o.site_id = v_site AND o.status ILIKE 'active'
      AND COALESCE(btrim(o.badge_number), '') <> ''
  ),
  dup AS (
    SELECT a.badge_key FROM active a GROUP BY a.badge_key HAVING COUNT(*) > 1
  )
  SELECT a.id, a.category, a.locker_number, a.employee_name, a.badge_number,
         a.national_id, a.batch_intake_date, a.status, a.badge_key
  FROM active a
  JOIN dup d ON d.badge_key = a.badge_key
  WHERE NOT EXISTS (
    SELECT 1 FROM public.locker_identity_claims c
    WHERE c.site_id = v_site AND c.claim_type = 'multiple_locker'::public.locker_claim_type
      AND c.status = 'approved'::public.locker_claim_status
      AND lower(btrim(c.badge_number)) = a.badge_key
  )
  ORDER BY a.badge_key, a.category, a.locker_number;
END;
$function$;

REVOKE ALL ON FUNCTION public.find_duplicate_active_occupants(uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.find_duplicate_active_occupants(uuid) TO authenticated, service_role;

DROP FUNCTION public.find_duplicate_terminated(match_by text);

CREATE OR REPLACE FUNCTION public.find_duplicate_terminated(match_by text DEFAULT 'badge'::text, _site_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(group_key text, id uuid, locker_number text, employee_name text, badge_number text, national_id_masked text, termination_date date, created_at timestamp with time zone, source text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_site uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;
  v_site := public.resolve_site(_site_id);

  RETURN QUERY
  WITH term AS (
    SELECT o.*, upper(btrim(o.badge_number)) AS bk,
           upper(btrim(regexp_replace(coalesce(o.employee_name,''), '\s+', ' ', 'g'))) AS nk
    FROM public.locker_occupancy o
    WHERE o.site_id = v_site AND lower(coalesce(o.status,'')) IN ('terminate','terminated')
  ), badge_dups AS (
    SELECT bk FROM term WHERE coalesce(bk,'') <> '' GROUP BY bk HAVING count(*) > 1
  ), in_badge AS (
    SELECT t.id FROM term t JOIN badge_dups b ON b.bk = t.bk
  ), name_pool AS (
    SELECT * FROM term t WHERE t.nk <> '' AND NOT EXISTS (SELECT 1 FROM in_badge i WHERE i.id = t.id)
  ), name_dups AS (
    SELECT nk FROM name_pool GROUP BY nk HAVING count(*) > 1
  )
  SELECT t.bk, t.id, t.locker_number, t.employee_name, t.badge_number,
         public.mask_national_id(t.national_id), t.termination_date, t.created_at, t.source_filename
  FROM term t JOIN badge_dups b ON b.bk = t.bk
  WHERE coalesce(match_by,'badge') <> 'name'
  UNION ALL
  SELECT t.nk, t.id, t.locker_number, t.employee_name, t.badge_number,
         public.mask_national_id(t.national_id), t.termination_date, t.created_at, t.source_filename
  FROM name_pool t JOIN name_dups n ON n.nk = t.nk
  WHERE match_by = 'name'
  ORDER BY 1, 7 DESC NULLS LAST, 8 DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.find_duplicate_terminated(text,uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.find_duplicate_terminated(text,uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_terminated_occupancy_rows(ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE n_bad int;n int;
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'permission denied' USING ERRCODE='42501'; END IF;
 IF ids IS NULL OR array_length(ids,1) IS NULL THEN RETURN 0; END IF;
 SELECT count(*) INTO n_bad FROM unnest(ids) x WHERE NOT EXISTS(SELECT 1 FROM public.locker_occupancy o WHERE o.id=x AND o.site_id IN (SELECT public.user_site_ids()) AND lower(coalesce(o.status,'')) IN ('terminate','terminated'));
 IF n_bad>0 THEN RAISE EXCEPTION 'rejected: % id(s) are not terminated occupancy rows',n_bad USING ERRCODE='22023'; END IF;
 DELETE FROM public.locker_occupancy o WHERE o.id=ANY(ids) AND o.site_id IN (SELECT public.user_site_ids()) AND lower(coalesce(o.status,'')) IN ('terminate','terminated');
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n;
END $function$;

CREATE OR REPLACE FUNCTION public.insert_terminated_occupancy_if_absent(_row jsonb)
 RETURNS SETOF public.locker_occupancy
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r public.locker_occupancy; v_site uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  r := jsonb_populate_record(NULL::public.locker_occupancy, _row);
  v_site := public.resolve_site(nullif(_row->>'site_id','')::uuid);
  IF NOT (coalesce(lower(r.status),'') IN ('terminate','terminated')) THEN RAISE EXCEPTION 'Only terminated occupancy may be inserted'; END IF;
  IF EXISTS (SELECT 1 FROM public.locker_occupancy o WHERE o.site_id=v_site AND o.locker_number=r.locker_number AND lower(o.status) IN ('terminate','terminated') AND o.termination_date IS NOT DISTINCT FROM r.termination_date AND ((nullif(lower(trim(r.badge_number)),'') IS NOT NULL AND lower(trim(o.badge_number))=lower(trim(r.badge_number))) OR (nullif(lower(trim(r.employee_name)),'') IS NOT NULL AND lower(trim(o.employee_name))=lower(trim(r.employee_name))))) THEN RETURN; END IF;
  RETURN QUERY INSERT INTO public.locker_occupancy(site_id,category,locker_number,locker_row,locker_location_by_row,key_lock_type,badge_number,employee_name,national_id,work_location,status,batch_intake_date,termination_date,remarks,source_filename)
  VALUES(v_site,r.category,r.locker_number,r.locker_row,r.locker_location_by_row,r.key_lock_type,r.badge_number,r.employee_name,r.national_id,r.work_location,'Terminate',r.batch_intake_date,r.termination_date,r.remarks,r.source_filename)
  ON CONFLICT DO NOTHING RETURNING *;
END;
$function$;

CREATE OR REPLACE FUNCTION public.terminate_locker_atomic(_locker_id uuid, _termination_date date, _reason text, _new_status public.locker_status DEFAULT 'empty'::public.locker_status, _termination_type text DEFAULT NULL::text, _reason_code text DEFAULT NULL::text, _reason_category text DEFAULT NULL::text, _reason_detail text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  l public.lockers;
  o public.locker_occupancy;
  keeper uuid;
  termination_id uuid;
  active_count integer := 0;
  removed uuid[] := ARRAY[]::uuid[];
  removed_now uuid[];
  badge text;
  employee text;
  locker_key text;
  clean_reason text := nullif(btrim(_reason), '');
  v_site uuid;
BEGIN
  PERFORM set_config('app.change_source', 'terminate', true);
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only an administrator can terminate a locker' USING ERRCODE = '42501';
  END IF;
  IF _termination_type IS NOT NULL AND _termination_type NOT IN ('Voluntary','Involuntary') THEN RAISE EXCEPTION 'Invalid termination type' USING ERRCODE='22023'; END IF;
 IF _reason_code IS NOT NULL AND _reason_code NOT IN ('RESIGN','AWOL','RTV','OTHER') THEN RAISE EXCEPTION 'Invalid reason code' USING ERRCODE='22023'; END IF;
 -- Type is required for OTHER only by manual termination forms; HR metadata remains faithful to the file.
 IF _termination_date IS NULL OR _new_status IS NULL THEN
    RAISE EXCEPTION 'Termination date and locker status are required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO l FROM public.lockers WHERE id = _locker_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Locker not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.has_site_access(l.site_id) THEN RAISE EXCEPTION 'Locker not found' USING ERRCODE = 'P0002'; END IF;
  v_site := l.site_id;
  locker_key := lower(btrim(l.locker_number));
  badge := lower(btrim(coalesce(l.badge_number,'')));
  employee := lower(btrim(coalesce(l.employee_name,'')));
  IF badge = '' AND employee = '' THEN
    RETURN jsonb_build_object('status','noop','locker',to_jsonb(l),'removed_occupancy_ids',removed,
      'occupancy_rows',coalesce((SELECT jsonb_agg(x) FROM public.locker_occupancy x WHERE x.site_id=v_site AND lower(btrim(x.locker_number))=locker_key),'[]'::jsonb));
  END IF;

  -- Serialize occupancy writes alongside the locked, authoritative locker snapshot.
  PERFORM id FROM public.locker_occupancy WHERE site_id=v_site AND lower(btrim(locker_number))=locker_key FOR UPDATE;
  SELECT id INTO termination_id FROM public.terminations t
   WHERE t.site_id=v_site AND lower(btrim(t.locker_number))=locker_key AND t.undone_at IS NULL AND t.termination_date=_termination_date
     AND ((badge<>'' AND lower(btrim(coalesce(t.badge_number,'')))=badge)
       OR (employee<>'' AND lower(btrim(coalesce(t.employee_name,'')))=employee))
   ORDER BY t.created_at DESC,t.id DESC LIMIT 1;
  IF termination_id IS NULL THEN
    INSERT INTO public.terminations (site_id,locker_id,locker_number,location,row_label,employee_name,badge_number,termination_date,reason,terminated_by,terminated_by_email,prior_status,prior_employee_name,prior_badge_number,termination_type,reason_code,reason_category,reason_detail)
    VALUES (v_site,l.id,l.locker_number,l.location,l.row_label,l.employee_name,l.badge_number,_termination_date,clean_reason,auth.uid(),auth.jwt()->>'email',l.status,l.employee_name,l.badge_number,_termination_type,_reason_code,_reason_category,nullif(btrim(_reason_detail),''))
    RETURNING id INTO termination_id;
  END IF;

  -- Flip active rows in any category, while avoiding conflicts with an already
  -- saved identical termination. Reused rows keep their source and intake date.
  FOR o IN SELECT * FROM public.locker_occupancy WHERE site_id=v_site AND lower(btrim(locker_number))=locker_key AND lower(btrim(coalesce(status,'')))='active' ORDER BY updated_at DESC,created_at DESC,id DESC LOOP
    active_count := active_count + 1;
    SELECT id INTO keeper FROM public.locker_occupancy x
     WHERE x.site_id=v_site AND lower(btrim(x.locker_number))=locker_key AND lower(btrim(coalesce(x.status,''))) IN ('terminate','terminated') AND x.termination_date=_termination_date
       AND ((nullif(btrim(o.badge_number),'') IS NOT NULL AND lower(btrim(x.badge_number))=lower(btrim(o.badge_number)))
         OR (nullif(btrim(o.employee_name),'') IS NOT NULL AND lower(btrim(x.employee_name))=lower(btrim(o.employee_name))))
     ORDER BY x.updated_at DESC,x.created_at DESC,x.id DESC LIMIT 1;
    IF keeper IS NULL THEN
      UPDATE public.locker_occupancy SET status='Terminate',termination_date=_termination_date,remarks=clean_reason,termination_type=_termination_type,reason_code=_reason_code,reason_category=_reason_category WHERE id=o.id;
    ELSE
      DELETE FROM public.locker_occupancy WHERE id=o.id;
      removed := array_append(removed,o.id);
      UPDATE public.locker_occupancy SET remarks=clean_reason,termination_type=_termination_type,reason_code=_reason_code,reason_category=_reason_category WHERE id=keeper;
    END IF;
  END LOOP;

  SELECT id INTO keeper FROM public.locker_occupancy x
   WHERE x.site_id=v_site AND lower(btrim(x.locker_number))=locker_key AND lower(btrim(coalesce(x.status,''))) IN ('terminate','terminated') AND x.termination_date=_termination_date
     AND ((badge<>'' AND lower(btrim(coalesce(x.badge_number,'')))=badge)
       OR (employee<>'' AND lower(btrim(coalesce(x.employee_name,'')))=employee))
   ORDER BY x.updated_at DESC,x.created_at DESC,x.id DESC LIMIT 1;
  IF active_count=0 AND keeper IS NULL THEN
    INSERT INTO public.locker_occupancy (site_id,category,locker_number,locker_row,locker_location_by_row,key_lock_type,badge_number,employee_name,national_id,work_location,status,batch_intake_date,termination_date,remarks,source_filename,termination_type,reason_code,reason_category)
    VALUES (v_site,coalesce(public.derive_occ_category(l.locker_number),'main'),l.locker_number,l.row_label,l.location,l.key_lock,l.badge_number,l.employee_name,l.national_id,l.work_location,'Terminate',
      CASE WHEN l.batch_intake ~ '^\d{4}-\d{2}-\d{2}$' THEN l.batch_intake::date ELSE NULL END,
      _termination_date,clean_reason,'manual-termination',_termination_type,_reason_code,_reason_category) RETURNING id INTO keeper;
  END IF;
  IF keeper IS NOT NULL THEN
 UPDATE public.locker_occupancy SET termination_type=_termination_type,reason_code=_reason_code,reason_category=_reason_category WHERE id=keeper;
    WITH deleted AS (
      DELETE FROM public.locker_occupancy x
       WHERE x.site_id=v_site AND lower(btrim(x.locker_number))=locker_key AND lower(btrim(coalesce(x.status,''))) IN ('terminate','terminated') AND x.id<>keeper
         AND ((badge<>'' AND lower(btrim(coalesce(x.badge_number,'')))=badge)
           OR (employee<>'' AND lower(btrim(coalesce(x.employee_name,'')))=employee)) RETURNING id
    ) SELECT coalesce(array_agg(id),ARRAY[]::uuid[]) INTO removed_now FROM deleted;
    removed := removed || removed_now;
  END IF;
  UPDATE public.lockers SET employee_name=NULL,badge_number=NULL,national_id=NULL,batch_intake=NULL,remark=NULL,work_location=NULL,custom_status=NULL,status=_new_status WHERE id=l.id RETURNING * INTO l;
  RETURN jsonb_build_object('status','terminated','termination_id',termination_id,'locker',to_jsonb(l),'removed_occupancy_ids',removed,
    'occupancy_rows',coalesce((SELECT jsonb_agg(x ORDER BY x.created_at,x.id) FROM public.locker_occupancy x WHERE x.site_id=v_site AND lower(btrim(x.locker_number))=locker_key),'[]'::jsonb));
END;
$function$;

CREATE OR REPLACE FUNCTION public.transfer_locker(_from_id uuid, _to_id uuid, _old_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  src public.lockers;
  tgt public.lockers;
  prior_src_status public.locker_status;
  new_old_status public.locker_status;
  new_spare public.key_status;
  actor_email text := auth.jwt() ->> 'email';
BEGIN
  PERFORM set_config('app.change_source', 'transfer', true);
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'permission denied';
  END IF;

  IF _from_id < _to_id THEN
    SELECT * INTO src FROM public.lockers WHERE id = _from_id FOR UPDATE;
    SELECT * INTO tgt FROM public.lockers WHERE id = _to_id FOR UPDATE;
  ELSE
    SELECT * INTO tgt FROM public.lockers WHERE id = _to_id FOR UPDATE;
    SELECT * INTO src FROM public.lockers WHERE id = _from_id FOR UPDATE;
  END IF;

  IF src.id IS NULL THEN RAISE EXCEPTION 'source locker not found'; END IF;
  IF tgt.id IS NULL THEN RAISE EXCEPTION 'target locker not found'; END IF;
  IF src.site_id <> tgt.site_id THEN RAISE EXCEPTION 'lockers belong to different sites'; END IF;
  IF NOT public.has_site_access(src.site_id) THEN RAISE EXCEPTION 'permission denied'; END IF;
  IF src.deleted_at IS NOT NULL OR tgt.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'locker has been deleted';
  END IF;
  IF COALESCE(btrim(src.employee_name), '') = '' AND COALESCE(btrim(src.badge_number), '') = '' THEN
    RAISE EXCEPTION 'source locker has no occupant';
  END IF;
  IF tgt.status = 'active' THEN
    RAISE EXCEPTION 'target locker is not available (status=%)', tgt.status;
  END IF;
  IF COALESCE(btrim(tgt.employee_name), '') <> '' OR COALESCE(btrim(tgt.badge_number), '') <> '' THEN
    RAISE EXCEPTION 'target locker is already occupied';
  END IF;
  IF _old_action = 'active' THEN
    RAISE EXCEPTION 'old locker cannot be set to active';
  END IF;

  BEGIN
    new_old_status := _old_action::public.locker_status;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'unknown old action: %', _old_action;
  END;

  new_spare := src.spare_key_status;
  IF _old_action = 'find_spare_key' THEN
    new_spare := 'missing'::public.key_status;
  END IF;

  prior_src_status := src.status;

  INSERT INTO public.transfer_swap_history (
    site_id, event_type, locker_number, other_locker_number, occurred_on,
    employee_a, badge_a, national_id_a, performed_by, performed_by_email,
    old_locker_action
  ) VALUES (
    src.site_id, 'transfer', tgt.locker_number, src.locker_number, CURRENT_DATE,
    src.employee_name, src.badge_number, src.national_id, auth.uid(), actor_email,
    _old_action
  );

  UPDATE public.lockers
  SET employee_name = src.employee_name,
      badge_number = src.badge_number,
      national_id = src.national_id,
      work_location = src.work_location,
      batch_intake = src.batch_intake,
      remark = src.remark,
      status = 'active'::public.locker_status,
      updated_at = now()
  WHERE id = tgt.id
  RETURNING * INTO tgt;

  UPDATE public.lockers
  SET employee_name = NULL,
      badge_number = NULL,
      national_id = NULL,
      work_location = NULL,
      batch_intake = NULL,
      status = new_old_status,
      spare_key_status = new_spare,
      updated_at = now()
  WHERE id = src.id
  RETURNING * INTO src;

  -- Record the status side-effect on the old locker so it shows up in the
  -- Status Change Log too, not only in Transfer and Swap History.
  IF prior_src_status IS DISTINCT FROM new_old_status THEN
    INSERT INTO public.status_change_log (
      site_id, locker_id, locker_number, previous_status, new_status,
      source, changed_by, changed_by_email
    ) VALUES (
      src.site_id, src.id, src.locker_number, prior_src_status::text, new_old_status::text,
      'transfer', auth.uid(), actor_email
    );
  END IF;

  RETURN jsonb_build_object('from', to_jsonb(src), 'to', to_jsonb(tgt));
END;
$function$;

CREATE OR REPLACE FUNCTION public.swap_lockers(_a_id uuid, _b_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  a public.lockers;
  b public.lockers;
  a_emp text; a_badge text; a_nid text; a_bi text; a_wl text; a_rem text;
  a_status public.locker_status;
  actor_email text := auth.jwt() ->> 'email';
BEGIN
  PERFORM set_config('app.change_source', 'swap', true);
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'permission denied';
  END IF;
  IF _a_id = _b_id THEN
    RAISE EXCEPTION 'cannot swap a locker with itself';
  END IF;

  IF _a_id < _b_id THEN
    SELECT * INTO a FROM public.lockers WHERE id = _a_id FOR UPDATE;
    SELECT * INTO b FROM public.lockers WHERE id = _b_id FOR UPDATE;
  ELSE
    SELECT * INTO b FROM public.lockers WHERE id = _b_id FOR UPDATE;
    SELECT * INTO a FROM public.lockers WHERE id = _a_id FOR UPDATE;
  END IF;

  IF a.id IS NULL THEN RAISE EXCEPTION 'locker A not found'; END IF;
  IF b.id IS NULL THEN RAISE EXCEPTION 'locker B not found'; END IF;
  IF a.site_id <> b.site_id THEN RAISE EXCEPTION 'lockers belong to different sites'; END IF;
  IF NOT public.has_site_access(a.site_id) THEN RAISE EXCEPTION 'permission denied'; END IF;
  IF a.deleted_at IS NOT NULL OR b.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'locker has been deleted';
  END IF;

  INSERT INTO public.transfer_swap_history (
    site_id, event_type, locker_number, other_locker_number, occurred_on,
    employee_a, badge_a, national_id_a,
    employee_b, badge_b, national_id_b,
    performed_by, performed_by_email, old_locker_action
  ) VALUES (
    a.site_id, 'swap', a.locker_number, b.locker_number, CURRENT_DATE,
    a.employee_name, a.badge_number, a.national_id,
    b.employee_name, b.badge_number, b.national_id,
    auth.uid(), actor_email, 'swap'
  );

  a_emp := a.employee_name;
  a_badge := a.badge_number;
  a_nid := a.national_id;
  a_bi := a.batch_intake;
  a_wl := a.work_location;
  a_rem := a.remark;
  a_status := a.status;

  UPDATE public.lockers SET
    employee_name = b.employee_name,
    badge_number = b.badge_number,
    national_id = b.national_id,
    batch_intake = b.batch_intake,
    work_location = b.work_location,
    remark = b.remark,
    status = b.status,
    updated_at = now()
  WHERE id = _a_id
  RETURNING * INTO a;

  UPDATE public.lockers SET
    employee_name = a_emp,
    badge_number = a_badge,
    national_id = a_nid,
    batch_intake = a_bi,
    work_location = a_wl,
    remark = a_rem,
    status = a_status,
    updated_at = now()
  WHERE id = _b_id
  RETURNING * INTO b;

  RETURN jsonb_build_object('a', to_jsonb(a), 'b', to_jsonb(b));
END;
$function$;

DROP FUNCTION public.bulk_status_locker_change(_number text, _status public.locker_status);

CREATE OR REPLACE FUNCTION public.bulk_status_locker_change(_number text, _status public.locker_status, _site_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF public.lockers
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
 PERFORM set_config('app.change_source','bulk_status_update',true);
 RETURN QUERY UPDATE public.lockers SET status=_status,updated_at=now() WHERE site_id=(SELECT public.resolve_site(_site_id)) AND locker_number=_number RETURNING *;
END $function$;

REVOKE ALL ON FUNCTION public.bulk_status_locker_change(text,public.locker_status,uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.bulk_status_locker_change(text,public.locker_status,uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bulk_spare_key_status(_changes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE item jsonb; l public.lockers%ROWTYPE; next_status public.key_status; outcomes jsonb := '[]'::jsonb; email text;
BEGIN
  PERFORM set_config('app.change_source', 'bulk_spare_key', true);
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(_changes) IS DISTINCT FROM 'array' OR jsonb_array_length(_changes) > 500 THEN RAISE EXCEPTION 'Expected at most 500 changes'; END IF;
  SELECT p.email INTO email FROM public.profiles p WHERE p.id = auth.uid();
  FOR item IN SELECT value FROM jsonb_array_elements(_changes) ORDER BY value->>'id' LOOP
    SELECT * INTO l FROM public.lockers WHERE id = (item->>'id')::uuid AND deleted_at IS NULL AND site_id IN (SELECT public.user_site_ids()) FOR UPDATE;
    IF NOT FOUND THEN outcomes := outcomes || jsonb_build_array(jsonb_build_object('id',item->>'id','outcome','skipped','reason','Locker not found')); CONTINUE; END IF;
    IF coalesce(l.key_lock,'') ~* 'numeric' THEN outcomes := outcomes || jsonb_build_array(jsonb_build_object('id',l.id,'outcome','skipped','reason','Skipped – numeric lock (no spare key)')); CONTINUE; END IF;
    IF NOT EXISTS (SELECT 1 FROM unnest(enum_range(NULL::public.key_status)) s WHERE s::text = item->>'new_status') THEN outcomes := outcomes || jsonb_build_array(jsonb_build_object('id',l.id,'outcome','error','reason','Invalid status')); CONTINUE; END IF;
    next_status := (item->>'new_status')::public.key_status;
    IF l.spare_key_status = next_status THEN outcomes := outcomes || jsonb_build_array(jsonb_build_object('id',l.id,'outcome','skipped','reason','Already that status')); CONTINUE; END IF;
    IF l.spare_key_status::text IS DISTINCT FROM item->>'previous_status' THEN outcomes := outcomes || jsonb_build_array(jsonb_build_object('id',l.id,'outcome','skipped','reason','Status changed since preview; upload again')); CONTINUE; END IF;
    INSERT INTO public.status_change_log (site_id,locker_id,locker_number,previous_status,new_status,source,changed_by,changed_by_email) VALUES (l.site_id,l.id,l.locker_number,l.spare_key_status::text,next_status::text,'bulk_spare_key',auth.uid(),email);
    UPDATE public.lockers SET spare_key_status = next_status WHERE id = l.id RETURNING * INTO l;
    outcomes := outcomes || jsonb_build_array(jsonb_build_object('id',l.id,'outcome','updated','locker',to_jsonb(l)));
  END LOOP;
  RETURN outcomes;
END $function$;

CREATE OR REPLACE FUNCTION public.log_locker_changes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE old_row jsonb; new_row jsonb; f text; ov text; nv text; actor uuid; email text; src text; lid uuid; num text; sid uuid;
BEGIN
 actor:=auth.uid(); email:=auth.jwt()->>'email'; src:=coalesce(nullif(current_setting('app.change_source',true),''),'app');
 IF TG_OP='DELETE' THEN lid:=OLD.id;num:=OLD.locker_number;sid:=OLD.site_id;
 ELSE lid:=NEW.id;num:=NEW.locker_number;sid:=NEW.site_id; END IF;
 IF TG_OP='INSERT' THEN
  INSERT INTO public.locker_change_log(site_id,locker_id,locker_number,changed_by,changed_by_email,field,new_value,source,action) VALUES(sid,lid,num,actor,email,'(new locker)',num,src,'insert');
 ELSIF TG_OP='DELETE' OR (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) THEN
  INSERT INTO public.locker_change_log(site_id,locker_id,locker_number,changed_by,changed_by_email,field,old_value,source,action) VALUES(sid,lid,num,actor,email,'(deleted)',OLD.locker_number,src,'delete');
 ELSE
  old_row:=to_jsonb(OLD);new_row:=to_jsonb(NEW);
  FOREACH f IN ARRAY ARRAY['employee_name','badge_number','national_id','work_location','status','custom_status','location','key_lock','row_label','unit_type','batch_intake','remark','spare_key_status','locker_number'] LOOP
   IF old_row->f IS DISTINCT FROM new_row->f THEN
    ov:=old_row->>f;nv:=new_row->>f;
    IF f='national_id' THEN
     ov:=public.mask_locker_change_nid(ov);nv:=public.mask_locker_change_nid(nv);
     IF ov=nv THEN nv:=nv||' (changed)'; END IF;
    END IF;
    INSERT INTO public.locker_change_log(site_id,locker_id,locker_number,changed_by,changed_by_email,field,old_value,new_value,source,action) VALUES(sid,lid,num,actor,email,f,ov,nv,src,'update');
   END IF;
  END LOOP;
 END IF;
 RETURN NULL;
EXCEPTION WHEN OTHERS THEN
 RAISE WARNING 'Locker change logging failed (SQLSTATE %)',SQLSTATE;
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.skip_duplicate_transfer_swap_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.transfer_swap_history h
    WHERE h.site_id = NEW.site_id
      AND h.event_type = NEW.event_type
      AND h.occurred_on = NEW.occurred_on
      AND h.created_at > now() - interval '10 seconds'
      AND upper(btrim(coalesce(h.locker_number, ''))) = upper(btrim(coalesce(NEW.locker_number, '')))
      AND upper(btrim(coalesce(h.other_locker_number, ''))) = upper(btrim(coalesce(NEW.other_locker_number, '')))
      AND lower(btrim(coalesce(h.badge_a, ''))) = lower(btrim(coalesce(NEW.badge_a, '')))
      AND lower(btrim(coalesce(h.badge_b, ''))) = lower(btrim(coalesce(NEW.badge_b, '')))
  ) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.approve_duplicate_resolution(_claim_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c record;
  keep_locker text;
  others text[];
  affected text[] := ARRAY[]::text[];
  l text;
  prior text;
  today date := current_date;
  release_status public.locker_status;
  release_custom text;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::app_role)
          OR public.has_permission(auth.uid(), 'manage_locker_claims'::app_permission)) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO c FROM public.locker_identity_claims WHERE id = _claim_id;
  IF c.id IS NULL THEN
    RAISE EXCEPTION 'claim not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.has_site_access(c.site_id) THEN
    RAISE EXCEPTION 'claim not found' USING ERRCODE = 'P0002';
  END IF;

  IF coalesce(c.source, '') = 'duplicate_notice' THEN
    release_status := 'repair'::locker_status;
    release_custom := 'Blocked — duplicate resolved, pending repair check';
  ELSE
    release_status := 'empty'::locker_status;
    release_custom := NULL;
  END IF;

  keep_locker := upper(btrim(coalesce(c.locker_number, '')));

  SELECT array_agg(DISTINCT upper(btrim(x))) INTO others
    FROM unnest(coalesce(c.other_locker_numbers, ARRAY[]::text[])) x
   WHERE btrim(x) <> '' AND upper(btrim(x)) <> keep_locker;

  FOREACH l IN ARRAY coalesce(others, ARRAY[]::text[]) LOOP
    SELECT status::text INTO prior FROM public.lockers
     WHERE site_id = c.site_id AND upper(btrim(locker_number)) = l AND deleted_at IS NULL LIMIT 1;

    UPDATE public.lockers
       SET status = release_status,
           custom_status = release_custom,
           badge_number = NULL,
           employee_name = NULL,
           national_id = NULL,
           remark = 'Released via duplicate locker resolution',
           updated_at = now()
     WHERE site_id = c.site_id AND upper(btrim(locker_number)) = l AND deleted_at IS NULL;

    UPDATE public.locker_occupancy
       SET status = 'Terminate',
           termination_date = today,
           remarks = 'Released via duplicate locker resolution',
           updated_at = now()
     WHERE site_id = c.site_id AND upper(btrim(locker_number)) = l
       AND lower(coalesce(status, '')) = 'active';

    INSERT INTO public.status_change_log
      (site_id, locker_number, previous_status, new_status, source, changed_by, changed_by_email)
    VALUES (c.site_id, l, prior, release_status::text, 'duplicate_locker_resolution', auth.uid(),
            (SELECT email FROM public.profiles WHERE id = auth.uid()));

    affected := affected || l;
  END LOOP;

  UPDATE public.locker_identity_claims
     SET status = 'approved'::locker_claim_status,
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         admin_notes = coalesce(nullif(btrim(admin_notes), '') || E'\n', '')
                       || 'Duplicate resolution approved: kept ' || keep_locker
                       || ', released to ' || release_status::text || ': '
                       || coalesce(array_to_string(affected, ', '), 'none')
   WHERE id = _claim_id;

  UPDATE public.duplicate_resolution_requests
     SET claim_id = _claim_id, resolved_at = now()
   WHERE site_id = c.site_id AND btrim(lower(badge_number)) = btrim(lower(c.badge_number))
     AND resolved_at IS NULL;

  RETURN jsonb_build_object('kept', keep_locker, 'blocked', affected, 'release_status', release_status::text);
END;
$function$;

DROP FUNCTION public.approve_multiple_locker_exception(_badge_number text, _full_name text, _locker_numbers text[], _notes text);

CREATE OR REPLACE FUNCTION public.approve_multiple_locker_exception(_badge_number text, _full_name text, _locker_numbers text[], _notes text, _site_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  new_id uuid;
  clean_badge text := btrim(coalesce(_badge_number, ''));
  clean_name text := btrim(coalesce(_full_name, ''));
  clean_lockers text[];
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;
  IF char_length(clean_badge) = 0 THEN
    RAISE EXCEPTION 'invalid badge_number' USING ERRCODE = '22023';
  END IF;
  IF char_length(clean_name) = 0 THEN
    clean_name := clean_badge;
  END IF;

  SELECT array_agg(upper(btrim(x))) INTO clean_lockers
    FROM unnest(coalesce(_locker_numbers, ARRAY[]::text[])) x
   WHERE btrim(x) <> '';

  INSERT INTO public.locker_identity_claims
    (site_id, claim_type, locker_number, badge_number, full_name, contact_number,
     other_locker_numbers, still_using, status, reviewed_by, reviewed_at, admin_notes)
  VALUES
    (public.resolve_site(_site_id), 'multiple_locker'::public.locker_claim_type,
     COALESCE(clean_lockers[1], 'N/A'),
     clean_badge,
     clean_name,
     'N/A',
     clean_lockers,
     true,
     'approved'::public.locker_claim_status,
     auth.uid(),
     now(),
     COALESCE(nullif(btrim(_notes), ''), 'Approved via duplicate occupancy review'))
  RETURNING id INTO new_id;

  RETURN new_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.approve_multiple_locker_exception(text,text,text[],text,uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.approve_multiple_locker_exception(text,text,text[],text,uuid) TO authenticated, service_role;

DROP FUNCTION public.get_termination_history_masked(_locker_number text);

CREATE OR REPLACE FUNCTION public.get_termination_history_masked(_locker_number text, _site_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT (public.has_role(auth.uid(),'admin') OR public.has_permission(auth.uid(),'page_occupancy')) THEN RAISE EXCEPTION 'Permission denied' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(t)||jsonb_build_object('reason_detail',CASE WHEN public.has_role(auth.uid(),'admin') THEN t.reason_detail ELSE NULL END) ORDER BY t.termination_date DESC) FROM public.terminations t WHERE t.site_id=(SELECT public.resolve_site(_site_id)) AND t.locker_number=_locker_number AND t.undone_at IS NULL),'[]'::jsonb);
END $function$;

REVOKE ALL ON FUNCTION public.get_termination_history_masked(text,uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.get_termination_history_masked(text,uuid) TO authenticated, service_role;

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

DROP FUNCTION public.search_locker_changes(_search text, _field text, _admin text, _from timestamp with time zone, _before timestamp with time zone, _offset integer, _locker_id uuid, _recent boolean);

CREATE OR REPLACE FUNCTION public.search_locker_changes(_search text DEFAULT ''::text, _field text DEFAULT 'all'::text, _admin text DEFAULT 'all'::text, _from timestamp with time zone DEFAULT NULL::timestamp with time zone, _before timestamp with time zone DEFAULT NULL::timestamp with time zone, _offset integer DEFAULT 0, _locker_id uuid DEFAULT NULL::uuid, _recent boolean DEFAULT false, _site_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE result jsonb; v_site uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
 v_site := public.resolve_site(_site_id);
 WITH filtered AS (
 SELECT * FROM public.locker_change_log c WHERE c.site_id=v_site AND
 (_locker_id IS NULL OR c.locker_id=_locker_id)
 AND (NOT _recent OR field IN ('employee_name','badge_number','national_id'))
 AND (_field='all' OR field=_field OR (_field='other' AND field NOT IN ('employee_name','badge_number','national_id','status','location','key_lock')))
 AND (_admin='all' OR changed_by_email=_admin)
 AND (_from IS NULL OR changed_at>=_from) AND (_before IS NULL OR changed_at<_before)
 AND (coalesce(_search,'')='' OR strpos(lower(concat_ws(' ',locker_number,CASE WHEN field IN ('employee_name','badge_number') THEN old_value END,CASE WHEN field IN ('employee_name','badge_number') THEN new_value END,changed_by_email)),lower(_search))>0)
 ), page AS (SELECT * FROM filtered ORDER BY changed_at DESC,id DESC LIMIT CASE WHEN _recent THEN 10 ELSE 50 END OFFSET greatest(coalesce(_offset,0),0))
 SELECT jsonb_build_object('total',(SELECT count(*) FROM filtered),'rows',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.changed_at DESC,p.id DESC) FROM page p),'[]'::jsonb)) INTO result;
 RETURN result;
END $function$;

REVOKE ALL ON FUNCTION public.search_locker_changes(text,text,text,timestamptz,timestamptz,integer,uuid,boolean,uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.search_locker_changes(text,text,text,timestamptz,timestamptz,integer,uuid,boolean,uuid) TO authenticated, service_role;

DROP FUNCTION public.locker_change_admins();

CREATE OR REPLACE FUNCTION public.locker_change_admins(_site_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT DISTINCT changed_by_email FROM public.locker_change_log WHERE site_id=(SELECT public.resolve_site(_site_id)) AND changed_by_email IS NOT NULL ORDER BY 1;
END $function$;

REVOKE ALL ON FUNCTION public.locker_change_admins(uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.locker_change_admins(uuid) TO authenticated, service_role;

DROP FUNCTION public.lookup_ip_needs_review(_ip text, _at timestamp with time zone);

CREATE OR REPLACE FUNCTION public.lookup_ip_needs_review(_ip text, _at timestamp with time zone, _site_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
 SELECT _ip IS NOT NULL AND _ip NOT IN ('','unknown') AND (count(*) FILTER (WHERE NOT success) >= 3 OR count(DISTINCT nullif(upper(btrim(locker_number)),'')) >= 5)
 FROM public.locker_lookup_attempts WHERE site_id=coalesce(_site_id, public.default_site_id()) AND ip_address=_ip AND attempted_at BETWEEN _at - interval '1 hour' AND _at;
$function$;

REVOKE ALL ON FUNCTION public.lookup_ip_needs_review(text,timestamptz,uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.lookup_ip_needs_review(text,timestamptz,uuid) TO authenticated, service_role;

DROP FUNCTION public.search_lookup_attempts(_search text, _result text, _from timestamp with time zone, _before timestamp with time zone, _offset integer);

CREATE OR REPLACE FUNCTION public.search_lookup_attempts(_search text DEFAULT ''::text, _result text DEFAULT 'all'::text, _from timestamp with time zone DEFAULT NULL::timestamp with time zone, _before timestamp with time zone DEFAULT NULL::timestamp with time zone, _offset integer DEFAULT 0, _site_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE result jsonb; v_site uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin'::public.app_role) THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
 IF _result NOT IN ('all','success','failed') THEN RAISE EXCEPTION 'Invalid result filter'; END IF;
 v_site := public.resolve_site(_site_id);
 WITH filtered AS (
 SELECT id,attempted_at,ip_address,locker_number,success,entered_badge,owner_name_snapshot,owner_badge_snapshot,failure_reason
 FROM public.locker_lookup_attempts
 WHERE site_id=v_site AND (_result='all' OR success=(_result='success')) AND (_from IS NULL OR attempted_at>=_from) AND (_before IS NULL OR attempted_at<_before)
 AND (coalesce(_search,'')='' OR strpos(lower(concat_ws(' ',locker_number,entered_badge,owner_name_snapshot,owner_badge_snapshot,ip_address)),lower(_search))>0)
 ), page AS (SELECT * FROM filtered ORDER BY attempted_at DESC,id DESC LIMIT 50 OFFSET greatest(coalesce(_offset,0),0))
 SELECT jsonb_build_object('total',(SELECT count(*) FROM filtered),'rows',coalesce((SELECT jsonb_agg(to_jsonb(p)||jsonb_build_object('review',public.lookup_ip_needs_review(p.ip_address,p.attempted_at,v_site)) ORDER BY p.attempted_at DESC,p.id DESC) FROM page p),'[]'::jsonb)) INTO result;
 RETURN result;
END $function$;

REVOKE ALL ON FUNCTION public.search_lookup_attempts(text,text,timestamptz,timestamptz,integer,uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.search_lookup_attempts(text,text,timestamptz,timestamptz,integer,uuid) TO authenticated, service_role;

DROP FUNCTION public.submit_locker_identity_claim(_claim_type public.locker_claim_type, _locker_number text, _badge_number text, _full_name text, _contact_number text, _location text, _still_using boolean, _other_locker_numbers text[], _ip text, _source text);

CREATE OR REPLACE FUNCTION public.submit_locker_identity_claim(_claim_type public.locker_claim_type, _locker_number text, _badge_number text, _full_name text, _contact_number text, _location text, _still_using boolean, _other_locker_numbers text[], _ip text, _source text DEFAULT NULL::text, _site_code text DEFAULT 'P1'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  new_id uuid;
  ip_val inet := NULL;
  recent_count int;
  clean_locker text := upper(trim(coalesce(_locker_number, '')));
  clean_badge text := trim(coalesce(_badge_number, ''));
  clean_name text := trim(coalesce(_full_name, ''));
  clean_contact text := trim(coalesce(_contact_number, ''));
  clean_location text := nullif(trim(coalesce(_location, '')), '');
  clean_source text := nullif(trim(coalesce(_source, '')), '');
  clean_others text[];
  v_site uuid := public.site_id_from_code(_site_code);
BEGIN
  IF clean_locker !~ '^([0-9]+[A-Z]+|[A-Z]+[0-9]+)$' THEN
    RAISE EXCEPTION 'invalid locker_number' USING ERRCODE = '22023';
  END IF;
  IF char_length(clean_badge) = 0 OR char_length(clean_badge) > 60 THEN
    RAISE EXCEPTION 'invalid badge_number' USING ERRCODE = '22023';
  END IF;
  IF char_length(clean_name) = 0 OR char_length(clean_name) > 120 THEN
    RAISE EXCEPTION 'invalid full_name' USING ERRCODE = '22023';
  END IF;
  IF char_length(clean_contact) = 0 OR char_length(clean_contact) > 40 THEN
    RAISE EXCEPTION 'invalid contact_number' USING ERRCODE = '22023';
  END IF;
  IF clean_source IS NOT NULL AND char_length(clean_source) > 60 THEN
    RAISE EXCEPTION 'invalid source' USING ERRCODE = '22023';
  END IF;

  IF _other_locker_numbers IS NOT NULL THEN
    SELECT array_agg(upper(trim(x))) INTO clean_others
      FROM unnest(_other_locker_numbers) x
      WHERE trim(x) <> '';
    IF clean_others IS NOT NULL THEN
      IF EXISTS (SELECT 1 FROM unnest(clean_others) y WHERE y !~ '^([0-9]+[A-Z]+|[A-Z]+[0-9]+)$') THEN
        RAISE EXCEPTION 'invalid other_locker_numbers' USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  BEGIN
    ip_val := _ip::inet;
  EXCEPTION WHEN others THEN
    ip_val := NULL;
  END;

  IF ip_val IS NOT NULL THEN
    SELECT count(*) INTO recent_count
      FROM public.locker_identity_claims
      WHERE client_ip = ip_val
        AND created_at > now() - interval '10 minutes';
    IF recent_count >= 5 THEN
      RAISE EXCEPTION 'rate limit exceeded' USING ERRCODE = '42901';
    END IF;
  END IF;

  INSERT INTO public.locker_identity_claims
    (site_id, claim_type, locker_number, badge_number, full_name, contact_number,
     location, still_using, other_locker_numbers, client_ip, source)
  VALUES
    (v_site, _claim_type, clean_locker, clean_badge, clean_name, clean_contact,
     clean_location, _still_using, clean_others, ip_val, clean_source)
  RETURNING id INTO new_id;

  RETURN jsonb_build_object('id', new_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_locker_identity_claim(public.locker_claim_type,text,text,text,text,text,boolean,text[],text,text,text) FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION public.submit_locker_identity_claim(public.locker_claim_type,text,text,text,text,text,boolean,text[],text,text,text) TO service_role;

DROP FUNCTION public.submit_support_request(_request_type public.support_request_type, _name text, _badge_number text, _locker_number text, _contact_number text, _message text, _ip text);

CREATE OR REPLACE FUNCTION public.submit_support_request(_request_type public.support_request_type, _name text, _badge_number text, _locker_number text, _contact_number text, _message text, _ip text, _site_code text DEFAULT 'P1'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  new_id uuid;
  new_ticket text;
  ip_val inet := NULL;
  recent_count int;
  clean_name text := trim(coalesce(_name, ''));
  clean_badge text := trim(coalesce(_badge_number, ''));
  clean_locker text := nullif(trim(coalesce(_locker_number, '')), '');
  clean_contact text := trim(coalesce(_contact_number, ''));
  clean_message text := trim(coalesce(_message, ''));
  existing_ticket text;
  existing_status public.support_request_status;
  v_site uuid := public.site_id_from_code(_site_code);
BEGIN
  IF char_length(clean_name) = 0 OR char_length(clean_name) > 120 THEN
    RAISE EXCEPTION 'invalid name' USING ERRCODE = '22023';
  END IF;
  IF char_length(clean_badge) = 0 OR char_length(clean_badge) > 60 THEN
    RAISE EXCEPTION 'invalid badge_number' USING ERRCODE = '22023';
  END IF;
  IF clean_locker IS NOT NULL AND char_length(clean_locker) > 60 THEN
    RAISE EXCEPTION 'invalid locker_number' USING ERRCODE = '22023';
  END IF;
  IF char_length(clean_contact) = 0 OR char_length(clean_contact) > 40 THEN
    RAISE EXCEPTION 'invalid contact_number' USING ERRCODE = '22023';
  END IF;
  IF char_length(clean_message) = 0 OR char_length(clean_message) > 2000 THEN
    RAISE EXCEPTION 'invalid message' USING ERRCODE = '22023';
  END IF;

  -- Reject if this badge already has an unresolved ticket
  SELECT ticket_number, status
    INTO existing_ticket, existing_status
    FROM public.support_requests
   WHERE site_id = v_site AND lower(badge_number) = lower(clean_badge)
     AND status IN ('new'::public.support_request_status, 'in_progress'::public.support_request_status)
   ORDER BY created_at DESC
   LIMIT 1;

  IF existing_ticket IS NOT NULL THEN
    RAISE EXCEPTION 'open_ticket_exists:%:%', existing_ticket, existing_status
      USING ERRCODE = '23505';
  END IF;

  BEGIN
    ip_val := _ip::inet;
  EXCEPTION WHEN others THEN
    ip_val := NULL;
  END;

  IF ip_val IS NOT NULL THEN
    SELECT count(*) INTO recent_count
    FROM public.support_requests
    WHERE client_ip = ip_val
      AND created_at > now() - interval '10 minutes';
    IF recent_count >= 5 THEN
      RAISE EXCEPTION 'rate limit exceeded' USING ERRCODE = '42901';
    END IF;
  END IF;

  INSERT INTO public.support_requests
    (site_id, request_type, name, badge_number, locker_number, contact_number, message, client_ip)
  VALUES
    (v_site, _request_type, clean_name, clean_badge, clean_locker, clean_contact, clean_message, ip_val)
  RETURNING id, ticket_number INTO new_id, new_ticket;

  RETURN jsonb_build_object('id', new_id, 'ticket_number', new_ticket);
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_support_request(public.support_request_type,text,text,text,text,text,text,text) FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION public.submit_support_request(public.support_request_type,text,text,text,text,text,text,text) TO service_role;

DROP FUNCTION public.get_support_ticket_public(_ticket text, _badge text);

CREATE OR REPLACE FUNCTION public.get_support_ticket_public(_ticket text, _badge text, _site_code text DEFAULT 'P1'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  req record;
  reps jsonb;
BEGIN
  SELECT id, ticket_number, created_at, updated_at, request_type, name,
         badge_number, locker_number, contact_number, message, status,
         resolved_at
    INTO req
    FROM public.support_requests
   WHERE site_id = public.site_id_from_code(_site_code)
     AND upper(ticket_number) = upper(trim(coalesce(_ticket, '')))
     AND lower(badge_number) = lower(trim(coalesce(_badge, '')))
   LIMIT 1;

  IF req.id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id,
      'author_role', r.author_role,
      'author_name', r.author_name,
      'message', r.message,
      'attachment_path', r.attachment_path,
      'created_at', r.created_at
    ) ORDER BY r.created_at), '[]'::jsonb)
    INTO reps
    FROM public.support_request_replies r
   WHERE r.request_id = req.id
     AND coalesce(r.channel, 'in_app') <> 'whatsapp_outbound';

  RETURN jsonb_build_object(
    'id', req.id,
    'ticket_number', req.ticket_number,
    'created_at', req.created_at,
    'updated_at', req.updated_at,
    'request_type', req.request_type,
    'name', req.name,
    'badge_number', req.badge_number,
    'locker_number', req.locker_number,
    'contact_number', req.contact_number,
    'message', req.message,
    'status', req.status,
    'resolved_at', req.resolved_at,
    'replies', reps
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_support_ticket_public(text,text,text) FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION public.get_support_ticket_public(text,text,text) TO service_role;

DROP FUNCTION public.add_support_ticket_reply_public(_ticket text, _badge text, _message text);

CREATE OR REPLACE FUNCTION public.add_support_ticket_reply_public(_ticket text, _badge text, _message text, _site_code text DEFAULT 'P1'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  req_id uuid;
  req_name text;
  new_id uuid;
  clean_message text := trim(coalesce(_message, ''));
BEGIN
  IF char_length(clean_message) = 0 OR char_length(clean_message) > 4000 THEN
    RAISE EXCEPTION 'invalid message' USING ERRCODE = '22023';
  END IF;

  SELECT id, name INTO req_id, req_name
    FROM public.support_requests
   WHERE site_id = public.site_id_from_code(_site_code)
     AND upper(ticket_number) = upper(trim(coalesce(_ticket, '')))
     AND lower(badge_number) = lower(trim(coalesce(_badge, '')))
   LIMIT 1;

  IF req_id IS NULL THEN
    RAISE EXCEPTION 'ticket not found' USING ERRCODE = '02000';
  END IF;

  INSERT INTO public.support_request_replies (request_id, author_role, author_name, message)
  VALUES (req_id, 'user', req_name, clean_message)
  RETURNING id INTO new_id;

  -- Re-open ticket if admin had marked it resolved
  UPDATE public.support_requests
     SET status = CASE WHEN status = 'resolved' THEN 'in_progress'::public.support_request_status ELSE status END,
         updated_at = now()
   WHERE id = req_id;

  RETURN new_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.add_support_ticket_reply_public(text,text,text,text) FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION public.add_support_ticket_reply_public(text,text,text,text) TO service_role;

CREATE FUNCTION public.list_my_sites() RETURNS TABLE(id uuid, code text, name text, sort_order integer, locker_count bigint, occupant_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id, s.code, s.name, s.sort_order,
    CASE WHEN public.can_access_lockers(auth.uid()) THEN (SELECT count(*) FROM public.lockers l WHERE l.site_id = s.id AND l.deleted_at IS NULL) END,
    CASE WHEN public.can_access_lockers(auth.uid()) THEN (SELECT count(*) FROM public.locker_occupancy o WHERE o.site_id = s.id AND o.status ILIKE 'active') END
  FROM public.sites s
  JOIN public.user_site_access a ON a.site_id = s.id AND a.user_id = auth.uid()
  WHERE s.active
  ORDER BY s.sort_order
$$;
REVOKE ALL ON FUNCTION public.list_my_sites() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_sites() TO authenticated, service_role;

COMMENT ON FUNCTION public.search_occupancy_legacy(text,text,text,text,text,text,integer,integer) IS 'DEPRECATED: not site-aware; not callable by app users. Use search_occupancy.';
COMMENT ON FUNCTION public.terminate_locker_atomic_legacy(uuid,date,text,public.locker_status) IS 'DEPRECATED: not site-aware; not callable by app users. Use terminate_locker_atomic.';

-- ============ 6. Triggers that keep the site consistent ============
CREATE FUNCTION public.prevent_site_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.site_id IS DISTINCT FROM OLD.site_id THEN
    RAISE EXCEPTION 'A record cannot be moved to another site' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.set_site_from_parent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid;
BEGIN
  EXECUTE format('SELECT site_id FROM public.%I WHERE id = $1', TG_ARGV[0])
    INTO v USING nullif(to_jsonb(NEW)->>TG_ARGV[1], '')::uuid;
  IF v IS NOT NULL THEN NEW.site_id := v; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.set_site_from_parent() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER support_request_replies_site BEFORE INSERT ON public.support_request_replies FOR EACH ROW EXECUTE FUNCTION public.set_site_from_parent('support_requests','request_id');
CREATE TRIGGER automation_run_items_site BEFORE INSERT ON public.automation_run_items FOR EACH ROW EXECUTE FUNCTION public.set_site_from_parent('automation_runs','run_id');
CREATE TRIGGER locker_location_relocation_audit_site BEFORE INSERT ON public.locker_location_relocation_audit FOR EACH ROW EXECUTE FUNCTION public.set_site_from_parent('locker_location_relocation_batches','batch_id');
CREATE TRIGGER status_change_log_site BEFORE INSERT ON public.status_change_log FOR EACH ROW EXECUTE FUNCTION public.set_site_from_parent('lockers','locker_id');
CREATE TRIGGER terminations_site BEFORE INSERT ON public.terminations FOR EACH ROW EXECUTE FUNCTION public.set_site_from_parent('lockers','locker_id');
CREATE TRIGGER deletion_audit_site BEFORE INSERT ON public.deletion_audit FOR EACH ROW EXECUTE FUNCTION public.set_site_from_parent('lockers','locker_id');

CREATE TRIGGER lockers_keep_site BEFORE UPDATE OF site_id ON public.lockers FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER locker_occupancy_keep_site BEFORE UPDATE OF site_id ON public.locker_occupancy FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER terminations_keep_site BEFORE UPDATE OF site_id ON public.terminations FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER transfer_swap_history_keep_site BEFORE UPDATE OF site_id ON public.transfer_swap_history FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER transfer_swap_history_clears_keep_site BEFORE UPDATE OF site_id ON public.transfer_swap_history_clears FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER status_change_log_keep_site BEFORE UPDATE OF site_id ON public.status_change_log FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER locker_change_log_keep_site BEFORE UPDATE OF site_id ON public.locker_change_log FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER support_requests_keep_site BEFORE UPDATE OF site_id ON public.support_requests FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER support_request_replies_keep_site BEFORE UPDATE OF site_id ON public.support_request_replies FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER support_bulk_actions_keep_site BEFORE UPDATE OF site_id ON public.support_bulk_actions FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER locker_identity_claims_keep_site BEFORE UPDATE OF site_id ON public.locker_identity_claims FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER duplicate_resolution_requests_keep_site BEFORE UPDATE OF site_id ON public.duplicate_resolution_requests FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER map_layouts_keep_site BEFORE UPDATE OF site_id ON public.map_layouts FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER upload_history_keep_site BEFORE UPDATE OF site_id ON public.upload_history FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER locker_lookup_attempts_keep_site BEFORE UPDATE OF site_id ON public.locker_lookup_attempts FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER faq_assistant_log_keep_site BEFORE UPDATE OF site_id ON public.faq_assistant_log FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER deletion_audit_keep_site BEFORE UPDATE OF site_id ON public.deletion_audit FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER automation_runs_keep_site BEFORE UPDATE OF site_id ON public.automation_runs FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER automation_run_items_keep_site BEFORE UPDATE OF site_id ON public.automation_run_items FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER locker_number_rename_audit_keep_site BEFORE UPDATE OF site_id ON public.locker_number_rename_audit FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER locker_location_relocation_batches_keep_site BEFORE UPDATE OF site_id ON public.locker_location_relocation_batches FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER locker_location_relocation_audit_keep_site BEFORE UPDATE OF site_id ON public.locker_location_relocation_audit FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

CREATE TRIGGER national_id_access_log_keep_site BEFORE UPDATE OF site_id ON public.national_id_access_log FOR EACH ROW EXECUTE FUNCTION public.prevent_site_change();

-- ============ 7. Access rules: every existing rule now also requires access to the row's site ============

CREATE POLICY "Site access required" ON public.lockers AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.locker_occupancy AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.terminations AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.transfer_swap_history AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.transfer_swap_history_clears AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.status_change_log AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.locker_change_log AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.support_requests AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.support_request_replies AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.support_bulk_actions AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.locker_identity_claims AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.duplicate_resolution_requests AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.map_layouts AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.upload_history AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.locker_lookup_attempts AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.faq_assistant_log AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.deletion_audit AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.automation_runs AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.automation_run_items AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.locker_number_rename_audit AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.locker_location_relocation_batches AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.locker_location_relocation_audit AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE POLICY "Site access required" ON public.national_id_access_log AS RESTRICTIVE FOR ALL TO public
  USING (site_id IN (SELECT public.user_site_ids())) WITH CHECK (site_id IN (SELECT public.user_site_ids()));

CREATE FUNCTION public.can_access_ticket_attachment(_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.support_request_replies r
    WHERE r.attachment_path = _name
      AND r.site_id NOT IN (SELECT a.site_id FROM public.user_site_access a WHERE a.user_id = auth.uid()))
$$;
REVOKE ALL ON FUNCTION public.can_access_ticket_attachment(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_ticket_attachment(text) TO authenticated, service_role;
CREATE POLICY "Ticket attachments limited to own sites" ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
  USING (bucket_id <> 'ticket-attachments' OR public.can_access_ticket_attachment(name));
