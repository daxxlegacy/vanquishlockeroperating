ALTER TABLE public.site_categories DROP CONSTRAINT site_categories_code_check;
ALTER TABLE public.site_categories ADD CONSTRAINT site_categories_code_check
  CHECK (code = ANY (ARRAY['main','staff','shoe','hr','idl','rented','nationgate']));
ALTER TABLE public.lockers DROP CONSTRAINT lockers_category_check;
ALTER TABLE public.lockers ADD CONSTRAINT lockers_category_check
  CHECK (category IS NULL OR category = ANY (ARRAY['main','staff','shoe','hr','idl','rented','nationgate']));
ALTER TABLE public.locker_occupancy DROP CONSTRAINT locker_occupancy_category_check;
ALTER TABLE public.locker_occupancy ADD CONSTRAINT locker_occupancy_category_check
  CHECK (category = ANY (ARRAY['main','staff','shoe','hr','idl','rented','nationgate']));

-- Plant setup: P2 gains Rented Locker NationGate (units per cabinet not known yet).
INSERT INTO public.site_categories (site_id, code, label, sort_order, units_per_cabinet)
SELECT s.id, 'nationgate', 'Rented Locker NationGate', 4, NULL FROM public.sites s WHERE s.code = 'P2'
ON CONFLICT DO NOTHING;

-- A locker number is letters+digits or digits+letters everywhere. A plant with the rented
-- category also accepts exactly three digits (001); a plant with the nationgate category
-- also accepts P7- followed by four digits (P7-0749).
CREATE OR REPLACE FUNCTION public.locker_number_format_ok(_site_id uuid, _number text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT coalesce(_number, '') ~ '^([0-9]+[A-Z]+|[A-Z]+[0-9]+)$'
      OR (coalesce(_number, '') ~ '^[0-9]{3}$'
          AND EXISTS (SELECT 1 FROM public.site_categories c WHERE c.site_id = _site_id AND c.code = 'rented'))
      OR (coalesce(_number, '') ~ '^P7-[0-9]{4}$'
          AND EXISTS (SELECT 1 FROM public.site_categories c WHERE c.site_id = _site_id AND c.code = 'nationgate'))
$$;

CREATE OR REPLACE FUNCTION public.lockers_manual_category()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_check boolean := (TG_OP = 'INSERT');
  v_rented text;
  v_ng text;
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
  IF NOT v_check THEN RETURN NEW; END IF;
  -- Category names come from the plant's own setup, never from this function.
  SELECT label INTO v_rented FROM public.site_categories WHERE site_id = NEW.site_id AND code = 'rented';
  v_rented := coalesce(v_rented, 'rented category');
  SELECT label INTO v_ng FROM public.site_categories WHERE site_id = NEW.site_id AND code = 'nationgate';
  v_ng := coalesce(v_ng, 'NationGate category');
  -- Digits-only numbers belong to the rented category only, and are exactly three digits.
  IF NEW.locker_number ~ '^[0-9]+$' AND (NEW.category <> 'rented' OR NEW.locker_number !~ '^[0-9]{3}$') THEN
    RAISE EXCEPTION 'A locker number made of digits only must be 3 digits (for example 001) and be a %', v_rented USING ERRCODE = '23514';
  END IF;
  -- The rented category holds only three-digit numbers.
  IF NEW.category = 'rented' AND NEW.locker_number !~ '^[0-9]{3}$' THEN
    RAISE EXCEPTION 'A % number has exactly 3 digits (for example 001)', v_rented USING ERRCODE = '23514';
  END IF;
  -- A hyphen is allowed only in the NationGate form P7-0000, and only for that category.
  IF NEW.category = 'nationgate' AND NEW.locker_number !~ '^P7-[0-9]{4}$' THEN
    RAISE EXCEPTION 'A % number is P7- followed by 4 digits (for example P7-0749)', v_ng USING ERRCODE = '23514';
  END IF;
  IF NEW.category <> 'nationgate' AND NEW.locker_number ~ '-' THEN
    RAISE EXCEPTION 'A locker number with a hyphen (for example P7-0749) can only be a %', v_ng USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $function$;