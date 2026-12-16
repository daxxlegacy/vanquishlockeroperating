-- Three-digit Rented locker numbers (001-090) sort as one run after the digits+letters
-- lockers instead of being mixed in between 1F and 2A. No other number changes position.
CREATE OR REPLACE FUNCTION public.locker_sort_text(_raw text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  s text := upper(btrim(coalesce(_raw, '')));
  m text[];
BEGIN
  IF s = '' THEN RETURN '9'; END IF;

  IF s ~ '^[0-9]+$' THEN
    RETURN '0Z' || lpad(s, 8, '0');
  END IF;

  m := regexp_match(s, '^([0-9]+)([A-Z]*)$');
  IF m IS NOT NULL THEN
    RETURN '0' || lpad(m[1], 8, '0') || m[2];
  END IF;

  m := regexp_match(s, '^(LK)([0-9]+)$');
  IF m IS NOT NULL THEN
    RETURN '2LK' || lpad(m[2], 8, '0');
  END IF;

  m := regexp_match(s, '^([A-Z])([0-9]+)$');
  IF m IS NOT NULL THEN
    RETURN '1' || m[1] || lpad(m[2], 8, '0');
  END IF;

  m := regexp_match(s, '^([A-Z]{2,})([0-9]+)$');
  IF m IS NOT NULL THEN
    RETURN '3' || lpad(length(m[1])::text, 2, '0') || m[1] || lpad(m[2], 8, '0');
  END IF;

  RETURN '9' || s;
END;
$function$;

REINDEX INDEX public.idx_lockers_sort_text;
REINDEX INDEX public.idx_lockers_site_sort;