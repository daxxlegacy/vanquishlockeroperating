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
  -- Rented Locker holds only three-digit numbers.
  IF v_check AND NEW.category = 'rented' AND NEW.locker_number !~ '^[0-9]{3}$' THEN
    RAISE EXCEPTION 'A Rented Locker number has exactly 3 digits (for example 001)' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $function$;