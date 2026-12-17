CREATE OR REPLACE FUNCTION public.lockers_manual_category()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_check boolean := (TG_OP = 'INSERT');
  v_rented text;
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
  -- The category's name comes from the plant's own setup, never from this function.
  SELECT label INTO v_rented FROM public.site_categories WHERE site_id = NEW.site_id AND code = 'rented';
  v_rented := coalesce(v_rented, 'rented category');
  -- Digits-only numbers belong to the rented category only, and are exactly three digits.
  IF NEW.locker_number ~ '^[0-9]+$' AND (NEW.category <> 'rented' OR NEW.locker_number !~ '^[0-9]{3}$') THEN
    RAISE EXCEPTION 'A locker number made of digits only must be 3 digits (for example 001) and be a %', v_rented USING ERRCODE = '23514';
  END IF;
  -- The rented category holds only three-digit numbers.
  IF NEW.category = 'rented' AND NEW.locker_number !~ '^[0-9]{3}$' THEN
    RAISE EXCEPTION 'A % number has exactly 3 digits (for example 001)', v_rented USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $function$;