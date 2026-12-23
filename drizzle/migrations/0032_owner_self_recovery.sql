CREATE OR REPLACE FUNCTION public.guard_owner_auth_account() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF public.is_owner(OLD.id) THEN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'The owner account can''t be changed'; END IF;
    IF NEW.banned_until IS DISTINCT FROM OLD.banned_until OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN RAISE EXCEPTION 'The owner account can''t be changed'; END IF;
    -- GoTrue performs self-service recovery without a PostgREST identity.
    -- Privileged app user-admin handlers must check the verified caller before using Auth admin APIs.
    IF auth.role() IN ('authenticated','service_role') AND auth.uid() IS DISTINCT FROM OLD.id AND (NEW.email IS DISTINCT FROM OLD.email OR NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password) THEN RAISE EXCEPTION 'The owner account can''t be changed'; END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;

DROP TRIGGER zz_activate_reserved_owner ON auth.users;
CREATE TRIGGER zz_activate_reserved_owner AFTER UPDATE OF email_confirmed_at ON auth.users FOR EACH ROW WHEN (OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL) EXECUTE FUNCTION public.activate_reserved_owner();