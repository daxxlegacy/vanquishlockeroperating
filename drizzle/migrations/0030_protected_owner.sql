-- 1. Owner flag on profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_owner boolean NOT NULL DEFAULT false;

UPDATE public.profiles
SET is_owner = true
WHERE lower(COALESCE(email, '')) IN ('farid@vanquishcapitalsb.com', 'faridasnawi10@gmail.com');

-- 2. Owner protection audit log (global, admin-readable, immutable from client)
CREATE TABLE IF NOT EXISTS public.owner_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  event_type text NOT NULL CHECK (event_type IN ('blocked_attempt', 'owner_granted', 'owner_removed', 'restore_skipped')),
  actor_id uuid,
  actor_email text,
  target_user_id uuid,
  target_email text,
  action text NOT NULL,
  detail text
);

CREATE INDEX IF NOT EXISTS owner_audit_log_created_at_idx
  ON public.owner_audit_log (created_at DESC);

GRANT SELECT ON public.owner_audit_log TO authenticated;
GRANT ALL ON public.owner_audit_log TO service_role;

ALTER TABLE public.owner_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can view owner audit log" ON public.owner_audit_log;
CREATE POLICY "Admins can view owner audit log"
  ON public.owner_audit_log
  FOR SELECT
  TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

-- 3. Helper to check whether a user is an owner
CREATE OR REPLACE FUNCTION public.is_owner(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = _user_id
      AND is_owner = true
  )
$$;

REVOKE EXECUTE ON FUNCTION public.is_owner(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_owner(uuid) TO authenticated, service_role;

-- 4. Guard trigger on profiles
CREATE OR REPLACE FUNCTION public.guard_owner_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_direct_db boolean;
  rpc_actor uuid;
  actor_id uuid;
  other_owners integer;
BEGIN
  -- Direct DB / migrations / auth triggers have no PostgREST JWT role and no auth.uid()
  is_direct_db := (auth.uid() IS NULL AND COALESCE(auth.role(), '') = '');
  IF is_direct_db THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  rpc_actor := NULLIF(current_setting('app.owner_rpc_actor', true), '')::uuid;
  actor_id := COALESCE(auth.uid(), rpc_actor);

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.is_owner, false) = true THEN
      RAISE EXCEPTION 'The owner account can''t be changed';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.is_owner = true THEN
      RAISE EXCEPTION 'The owner account can''t be changed';
    END IF;
    RETURN OLD;
  END IF;

  -- UPDATE
  IF NEW.is_owner IS DISTINCT FROM OLD.is_owner THEN
    IF actor_id IS NULL OR NOT public.is_owner(actor_id) THEN
      RAISE EXCEPTION 'The owner account can''t be changed';
    END IF;

    IF OLD.is_owner = true AND NEW.is_owner = false THEN
      IF actor_id <> OLD.id THEN
        RAISE EXCEPTION 'The owner account can''t be changed';
      END IF;
      SELECT count(*) INTO other_owners
      FROM public.profiles
      WHERE is_owner = true AND id <> OLD.id;
      IF other_owners < 1 THEN
        RAISE EXCEPTION 'At least one owner must always exist';
      END IF;
    END IF;
  END IF;

  IF OLD.is_owner = true THEN
    IF actor_id IS NULL OR actor_id <> OLD.id THEN
      RAISE EXCEPTION 'The owner account can''t be changed';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_owner_profile ON public.profiles;
CREATE TRIGGER trg_guard_owner_profile
  BEFORE INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_owner_profile();

-- 5. Guard trigger on roles, permissions, and plant access tables
CREATE OR REPLACE FUNCTION public.guard_owner_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_direct_db boolean;
  target_id uuid;
  old_target_id uuid;
  actor_id uuid;
BEGIN
  is_direct_db := (auth.uid() IS NULL AND COALESCE(auth.role(), '') = '');
  IF is_direct_db THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  actor_id := auth.uid();
  target_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  old_target_id := CASE WHEN TG_OP = 'UPDATE' THEN OLD.user_id ELSE NULL END;

  IF public.is_owner(target_id) AND (actor_id IS NULL OR actor_id <> target_id) THEN
    RAISE EXCEPTION 'The owner account can''t be changed';
  END IF;

  IF old_target_id IS NOT NULL AND old_target_id <> target_id THEN
    IF public.is_owner(old_target_id) AND (actor_id IS NULL OR actor_id <> old_target_id) THEN
      RAISE EXCEPTION 'The owner account can''t be changed';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_owner_user_roles ON public.user_roles;
CREATE TRIGGER trg_guard_owner_user_roles
  BEFORE INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_owner_access();

DROP TRIGGER IF EXISTS trg_guard_owner_user_permissions ON public.user_permissions;
CREATE TRIGGER trg_guard_owner_user_permissions
  BEFORE INSERT OR UPDATE OR DELETE ON public.user_permissions
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_owner_access();

DROP TRIGGER IF EXISTS trg_guard_owner_admin_site_access ON public.admin_site_access;
CREATE TRIGGER trg_guard_owner_admin_site_access
  BEFORE INSERT OR UPDATE OR DELETE ON public.admin_site_access
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_owner_access();

DROP TRIGGER IF EXISTS trg_guard_owner_user_sites ON public.user_sites;
CREATE TRIGGER trg_guard_owner_user_sites
  BEFORE INSERT OR UPDATE OR DELETE ON public.user_sites
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_owner_access();

-- 6. Automatically grant owner + admin + all active plants when faridasnawi10@gmail.com signs up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  user_count integer;
  auto_owner boolean;
  default_site uuid;
BEGIN
  auto_owner := lower(COALESCE(NEW.email, '')) = 'faridasnawi10@gmail.com';

  INSERT INTO public.profiles (id, email, full_name, is_owner)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email),
    auto_owner
  );

  SELECT COUNT(*) INTO user_count FROM auth.users;
  IF user_count = 1 OR auto_owner THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'admin')
    ON CONFLICT (user_id, role) DO NOTHING;

    IF auto_owner THEN
      SELECT id INTO default_site FROM public.sites WHERE active = true ORDER BY sort_order LIMIT 1;
      IF default_site IS NOT NULL THEN
        INSERT INTO public.user_sites (user_id, site_id)
        VALUES (NEW.id, default_site)
        ON CONFLICT (user_id) DO NOTHING;
      END IF;

      INSERT INTO public.admin_site_access (user_id, site_id)
      SELECT NEW.id, id FROM public.sites WHERE active = true
      ON CONFLICT (user_id, site_id) DO NOTHING;

      INSERT INTO public.owner_audit_log (event_type, actor_id, actor_email, target_user_id, target_email, action, detail)
      VALUES ('owner_granted', NULL, 'system', NEW.id, NEW.email, 'auto_owner_signup', 'Pre-approved owner account signed up');
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 7. RPC to log a blocked attempt from the app (commits independently of a failed table write)
CREATE OR REPLACE FUNCTION public.log_owner_blocked_attempt(
  _target_user_id uuid,
  _action text,
  _detail text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_id uuid;
  caller_email text;
  target_email text;
BEGIN
  caller_id := auth.uid();
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF NOT public.is_owner(_target_user_id) THEN
    RETURN;
  END IF;

  SELECT email INTO caller_email FROM auth.users WHERE id = caller_id;
  SELECT email INTO target_email FROM public.profiles WHERE id = _target_user_id;

  INSERT INTO public.owner_audit_log (
    event_type, actor_id, actor_email, target_user_id, target_email, action, detail
  ) VALUES (
    'blocked_attempt',
    caller_id,
    caller_email,
    _target_user_id,
    target_email,
    left(COALESCE(NULLIF(trim(_action), ''), 'unknown'), 80),
    left(COALESCE(_detail, 'Blocked attempt to modify protected owner account'), 300)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_owner_blocked_attempt(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.log_owner_blocked_attempt(uuid, text, text) TO authenticated, service_role;

-- 8. RPC for an owner to grant or remove the owner flag (with audit log)
CREATE OR REPLACE FUNCTION public.set_user_owner(
  _target_user_id uuid,
  _is_owner boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_id uuid;
  caller_email text;
  target_email text;
  was_owner boolean;
  other_owners integer;
BEGIN
  caller_id := auth.uid();
  IF caller_id IS NULL OR NOT public.is_owner(caller_id) THEN
    RAISE EXCEPTION 'The owner account can''t be changed';
  END IF;

  SELECT email, is_owner INTO target_email, was_owner
  FROM public.profiles
  WHERE id = _target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  IF was_owner = _is_owner THEN
    RETURN;
  END IF;

  IF NOT _is_owner THEN
    IF caller_id <> _target_user_id THEN
      RAISE EXCEPTION 'The owner account can''t be changed';
    END IF;
    SELECT count(*) INTO other_owners
    FROM public.profiles
    WHERE is_owner = true AND id <> _target_user_id;
    IF other_owners < 1 THEN
      RAISE EXCEPTION 'At least one owner must always exist';
    END IF;
  END IF;

  PERFORM set_config('app.owner_rpc_actor', caller_id::text, true);

  UPDATE public.profiles
  SET is_owner = _is_owner
  WHERE id = _target_user_id;

  SELECT email INTO caller_email FROM auth.users WHERE id = caller_id;

  INSERT INTO public.owner_audit_log (
    event_type, actor_id, actor_email, target_user_id, target_email, action, detail
  ) VALUES (
    CASE WHEN _is_owner THEN 'owner_granted' ELSE 'owner_removed' END,
    caller_id,
    caller_email,
    _target_user_id,
    target_email,
    CASE WHEN _is_owner THEN 'grant_owner' ELSE 'remove_owner' END,
    CASE WHEN _is_owner THEN 'Granted owner role' ELSE 'Removed owner role' END
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_user_owner(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_user_owner(uuid, boolean) TO authenticated, service_role;