CREATE OR REPLACE FUNCTION public.derive_occ_category(_raw text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  n text := upper(regexp_replace(coalesce(_raw, ''), '\s', '', 'g'));
  m text[];
BEGIN
  IF n = '' THEN RETURN NULL; END IF;

  m := regexp_match(n, '^LK([0-9]{2})$');
  IF m IS NOT NULL THEN
    IF m[1]::int BETWEEN 1 AND 40 THEN RETURN 'hr'; ELSE RETURN NULL; END IF;
  END IF;

  IF n ~ '^[0-9]+[A-Z]+$' THEN RETURN 'main'; END IF;

  m := regexp_match(n, '^([A-Z]+)([0-9]+)$');
  IF m IS NOT NULL THEN
    -- A single letter A-Z (Z included, for every plant) is a Shoe locker.
    IF length(m[1]) = 1 THEN
      RETURN 'shoe';
    ELSIF length(m[1]) BETWEEN 2 AND 3 THEN
      RETURN 'staff';
    END IF;
    RETURN NULL;
  END IF;

  RETURN NULL;
END;
$function$;