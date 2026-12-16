
-- Rented Locker category (P2 only), P3 without IDL, and 3-digit numbers for Rented lockers.
ALTER TABLE public.site_categories DROP CONSTRAINT site_categories_code_check;
ALTER TABLE public.site_categories ADD CONSTRAINT site_categories_code_check
  CHECK (code = ANY (ARRAY['main','staff','shoe','hr','idl','rented']));
ALTER TABLE public.lockers DROP CONSTRAINT lockers_category_check;
ALTER TABLE public.lockers ADD CONSTRAINT lockers_category_check
  CHECK (category IS NULL OR category = ANY (ARRAY['main','staff','shoe','hr','idl','rented']));
ALTER TABLE public.locker_occupancy DROP CONSTRAINT locker_occupancy_category_check;
ALTER TABLE public.locker_occupancy ADD CONSTRAINT locker_occupancy_category_check
  CHECK (category = ANY (ARRAY['main','staff','shoe','hr','idl','rented']));

-- Plant setup: P2 gains Rented Locker (units per cabinet not known yet); P3 keeps only Full Locker.
INSERT INTO public.site_categories (site_id, code, label, sort_order, units_per_cabinet)
SELECT s.id, 'rented', 'Rented Locker', 3, NULL FROM public.sites s WHERE s.code = 'P2'
ON CONFLICT DO NOTHING;
DELETE FROM public.site_categories c USING public.sites s
WHERE c.site_id = s.id AND s.code = 'P3' AND c.code = 'idl'
  AND NOT EXISTS (SELECT 1 FROM public.lockers l WHERE l.site_id = s.id AND l.category = 'idl');

-- A locker number is letters+digits or digits+letters everywhere; a plant that has the
-- Rented Locker category also accepts exactly three digits (001).
CREATE OR REPLACE FUNCTION public.locker_number_format_ok(_site_id uuid, _number text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT coalesce(_number, '') ~ '^([0-9]+[A-Z]+|[A-Z]+[0-9]+)$'
      OR (coalesce(_number, '') ~ '^[0-9]{3}$'
          AND EXISTS (SELECT 1 FROM public.site_categories c WHERE c.site_id = _site_id AND c.code = 'rented'))
$$;
REVOKE ALL ON FUNCTION public.locker_number_format_ok(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.locker_number_format_ok(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.lockers_manual_category()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_check boolean := (TG_OP = 'INSERT');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.sites WHERE id = NEW.site_id AND category_scheme = 'manual') THEN
    RETURN NEW;
  END IF;
  IF NEW.category IS NULL THEN NEW.category := 'main'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.site_categories WHERE site_id = NEW.site_id AND code = NEW.category) THEN
    RAISE EXCEPTION 'Category % is not used in this plant', NEW.category USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    v_check := NEW.locker_number IS DISTINCT FROM OLD.locker_number OR NEW.category IS DISTINCT FROM OLD.category;
  END IF;
  -- Digits-only numbers belong to Rented Locker only, and are exactly three digits.
  IF v_check AND NEW.locker_number ~ '^[0-9]+$' AND (NEW.category <> 'rented' OR NEW.locker_number !~ '^[0-9]{3}$') THEN
    RAISE EXCEPTION 'A locker number made of digits only must be 3 digits (for example 001) and be a Rented Locker' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $function$;

DROP TRIGGER lockers_manual_category ON public.lockers;
CREATE TRIGGER lockers_manual_category BEFORE INSERT OR UPDATE OF category, locker_number ON public.lockers
  FOR EACH ROW EXECUTE FUNCTION public.lockers_manual_category();

CREATE OR REPLACE FUNCTION public.submit_locker_identity_claim(_claim_type locker_claim_type, _locker_number text, _badge_number text, _full_name text, _contact_number text, _location text, _still_using boolean, _other_locker_numbers text[], _ip text, _source text DEFAULT NULL::text, _site_code text DEFAULT 'P1'::text)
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
  IF NOT public.locker_number_format_ok(v_site, clean_locker) THEN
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
      IF EXISTS (SELECT 1 FROM unnest(clean_others) y WHERE NOT public.locker_number_format_ok(v_site, y)) THEN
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
