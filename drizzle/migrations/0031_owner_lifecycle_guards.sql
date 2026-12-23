CREATE OR REPLACE FUNCTION public.guard_owner_profile() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE actor uuid := auth.uid(); direct_db boolean := auth.uid() IS NULL AND coalesce(auth.role(),'')='';
BEGIN
  IF TG_OP='DELETE' AND OLD.is_owner THEN RAISE EXCEPTION 'The owner account can''t be changed'; END IF;
  IF TG_OP='UPDATE' AND NEW.is_owner IS DISTINCT FROM OLD.is_owner THEN
    PERFORM pg_advisory_xact_lock(918224);
    IF OLD.is_owner AND NOT NEW.is_owner AND NOT EXISTS(SELECT 1 FROM public.profiles WHERE is_owner AND id<>OLD.id) THEN RAISE EXCEPTION 'At least one owner must always exist'; END IF;
    IF NOT direct_db AND (actor IS NULL OR NOT public.is_owner(actor)) THEN RAISE EXCEPTION 'The owner account can''t be changed'; END IF;
  END IF;
  IF NOT direct_db THEN
    IF TG_OP='INSERT' AND NEW.is_owner THEN RAISE EXCEPTION 'The owner account can''t be changed'; END IF;
    IF TG_OP='UPDATE' AND OLD.is_owner AND actor IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'The owner account can''t be changed'; END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.audit_owner_flag() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF (TG_OP='INSERT' AND NEW.is_owner) OR (TG_OP='UPDATE' AND OLD.is_owner IS DISTINCT FROM NEW.is_owner) THEN
    INSERT INTO public.owner_audit_log(event_type,actor_id,actor_email,target_user_id,target_email,action,detail)
    VALUES(CASE WHEN NEW.is_owner THEN 'owner_granted' ELSE 'owner_removed' END,auth.uid(),coalesce((SELECT email FROM auth.users WHERE id=auth.uid()),'Database administration'),NEW.id,NEW.email,CASE WHEN NEW.is_owner THEN 'grant_owner' ELSE 'remove_owner' END,'Owner flag changed');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER audit_owner_flag AFTER INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.audit_owner_flag();

CREATE OR REPLACE FUNCTION public.set_user_owner(_target_user_id uuid,_is_owner boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE caller uuid:=auth.uid(); previous boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(918224);
  IF caller IS NULL OR NOT public.is_owner(caller) THEN RAISE EXCEPTION 'The owner account can''t be changed'; END IF;
  SELECT is_owner INTO previous FROM public.profiles WHERE id=_target_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found'; END IF;
  IF previous IS NOT DISTINCT FROM _is_owner THEN RETURN; END IF;
  IF previous AND caller<>_target_user_id THEN RAISE EXCEPTION 'The owner account can''t be changed'; END IF;
  UPDATE public.profiles SET is_owner=_is_owner WHERE id=_target_user_id;
END $$;

CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  INSERT INTO public.profiles(id,email,full_name) VALUES(NEW.id,NEW.email,coalesce(NEW.raw_user_meta_data->>'full_name',NEW.email));
  IF (SELECT count(*) FROM auth.users)=1 THEN INSERT INTO public.user_roles(user_id,role) VALUES(NEW.id,'admin') ON CONFLICT DO NOTHING; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.activate_reserved_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE default_site uuid;
BEGIN
  IF lower(coalesce(NEW.email,''))='faridasnawi10@gmail.com' AND NEW.email_confirmed_at IS NOT NULL AND NOT public.is_owner(NEW.id) THEN
    UPDATE public.profiles SET is_owner=true WHERE id=NEW.id;
    DELETE FROM public.user_roles WHERE user_id=NEW.id AND role<>'admin';
    INSERT INTO public.user_roles(user_id,role) VALUES(NEW.id,'admin') ON CONFLICT DO NOTHING;
    SELECT id INTO default_site FROM public.sites WHERE active ORDER BY sort_order LIMIT 1;
    IF default_site IS NOT NULL THEN INSERT INTO public.user_sites(user_id,site_id) VALUES(NEW.id,default_site) ON CONFLICT DO NOTHING; END IF;
    INSERT INTO public.admin_site_access(user_id,site_id) SELECT NEW.id,id FROM public.sites WHERE active ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER zz_activate_reserved_owner AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users FOR EACH ROW EXECUTE FUNCTION public.activate_reserved_owner();

CREATE OR REPLACE FUNCTION public.guard_owner_auth_account() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF public.is_owner(OLD.id) THEN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'The owner account can''t be changed'; END IF;
    IF (NEW.email IS DISTINCT FROM OLD.email OR NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password OR NEW.banned_until IS DISTINCT FROM OLD.banned_until OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at) AND auth.uid() IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'The owner account can''t be changed';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
CREATE TRIGGER guard_owner_auth_account BEFORE UPDATE OR DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION public.guard_owner_auth_account();

-- Retired grant log in the earlier signup function is now replaced by the flag audit trigger.
REVOKE ALL ON FUNCTION public.guard_owner_profile(),public.guard_owner_access(),public.audit_owner_flag(),public.activate_reserved_owner(),public.guard_owner_auth_account() FROM PUBLIC,anon,authenticated;
INSERT INTO public.owner_audit_log(event_type,target_user_id,target_email,action,detail) SELECT 'owner_granted',id,email,'initial_owner','Confirmed protected owner account' FROM public.profiles WHERE is_owner AND NOT EXISTS(SELECT 1 FROM public.owner_audit_log a WHERE a.target_user_id=profiles.id AND a.event_type='owner_granted');