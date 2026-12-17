CREATE OR REPLACE FUNCTION public.spare_key_apply(_locker_id uuid, _action text, _qty integer, _total integer, _name text, _badge text, _note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE l public.lockers%ROWTYPE; v_email text; v_total integer; v_taken integer; v_qty integer := 0; v_log uuid;
        v_name text := nullif(left(btrim(coalesce(_name, '')), 120), '');
        v_badge text := nullif(left(btrim(coalesce(_badge, '')), 40), '');
        v_note text := nullif(left(btrim(coalesce(_note, '')), 500), '');
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO l FROM public.lockers
   WHERE id = _locker_id AND deleted_at IS NULL AND site_id IN (SELECT public.user_site_ids())
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Locker not found in this plant'; END IF;
  IF NOT public.site_tracks_spare_keys(l.site_id) THEN
    RAISE EXCEPTION 'Spare key quantities are not tracked in this plant';
  END IF;
  IF coalesce(l.key_lock, '') ~* 'numeric' THEN
    RAISE EXCEPTION 'Locker % has a numeric lock, so it has no spare key', l.locker_number;
  END IF;
  v_total := l.spare_key_total;
  v_taken := l.spare_key_taken;

  IF _action = 'take' THEN
    v_qty := coalesce(_qty, 1);
    IF v_qty < 1 THEN RAISE EXCEPTION 'Quantity must be at least 1'; END IF;
    IF v_name IS NULL OR v_badge IS NULL THEN RAISE EXCEPTION 'Enter the name and badge of the person taking the key'; END IF;
    IF v_total IS NULL THEN RAISE EXCEPTION 'Set the total number of spare keys for locker % first', l.locker_number; END IF;
    IF v_total - v_taken <= 0 THEN RAISE EXCEPTION 'No spare key is available for locker %', l.locker_number; END IF;
    IF v_total - v_taken < v_qty THEN RAISE EXCEPTION 'Only % spare key(s) available for locker %', v_total - v_taken, l.locker_number; END IF;
    v_taken := v_taken + v_qty;
  ELSIF _action = 'return' THEN
    v_qty := coalesce(_qty, 1);
    IF v_qty < 1 THEN RAISE EXCEPTION 'Quantity must be at least 1'; END IF;
    IF v_taken <= 0 THEN RAISE EXCEPTION 'No spare key of locker % is taken', l.locker_number; END IF;
    IF v_taken < v_qty THEN RAISE EXCEPTION 'Only % spare key(s) of locker % are taken', v_taken, l.locker_number; END IF;
    v_taken := v_taken - v_qty;
  ELSIF _action = 'set_total' THEN
    IF _total IS NOT NULL AND (_total < 0 OR _total > 99) THEN RAISE EXCEPTION 'Total keys must be between 0 and 99'; END IF;
    IF coalesce(_total, 0) < v_taken THEN
      RAISE EXCEPTION '% spare key(s) of locker % are still taken; return them first or set the total to at least %', v_taken, l.locker_number, v_taken;
    END IF;
    IF _total IS NOT DISTINCT FROM v_total THEN
      RETURN jsonb_build_object('changed', false, 'locker', (SELECT to_jsonb(m) FROM public.lockers_masked m WHERE m.id = l.id));
    END IF;
    v_total := _total;
  ELSE
    RAISE EXCEPTION 'Unknown spare key action';
  END IF;

  -- The recorded email is the signed-in account's, never the editable profile.
  v_email := auth.jwt() ->> 'email';
  PERFORM set_config('app.change_source', 'spare_key', true);
  UPDATE public.lockers
     SET spare_key_total = v_total, spare_key_taken = v_taken,
         spare_key_status = public.spare_key_status_for(l.spare_key_status, v_total, v_taken)
   WHERE id = l.id;
  INSERT INTO public.spare_key_log (site_id, locker_id, locker_number, action, quantity, taken_by_name, taken_by_badge, note,
                                    changed_by, changed_by_email, total_before, total_after, taken_before, taken_after)
  VALUES (l.site_id, l.id, l.locker_number, _action, v_qty,
          CASE WHEN _action = 'take' THEN v_name END, CASE WHEN _action = 'take' THEN v_badge END, v_note,
          auth.uid(), v_email, l.spare_key_total, v_total, l.spare_key_taken, v_taken)
  RETURNING id INTO v_log;
  RETURN jsonb_build_object('changed', true, 'log_id', v_log,
                            'locker', (SELECT to_jsonb(m) FROM public.lockers_masked m WHERE m.id = l.id));
END $$;

CREATE OR REPLACE FUNCTION public.spare_key_bulk_set_total(_changes jsonb, _note text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE item jsonb; l public.lockers%ROWTYPE; v_site uuid; v_email text; v_total integer; v_ids uuid[] := '{}';
        v_skipped jsonb := '[]'::jsonb; v_note text := nullif(left(btrim(coalesce(_note, '')), 500), '');
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(_changes) IS DISTINCT FROM 'array' OR jsonb_array_length(_changes) > 2000 THEN
    RAISE EXCEPTION 'Expected at most 2000 lockers';
  END IF;
  v_site := public.resolve_site(NULL);
  IF v_site IS NULL OR NOT public.has_site_access(v_site) THEN
    RAISE EXCEPTION 'Plant access required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.site_tracks_spare_keys(v_site) THEN
    RAISE EXCEPTION 'Spare key quantities are not tracked in this plant';
  END IF;
  -- The recorded email is the signed-in account's, never the editable profile.
  v_email := auth.jwt() ->> 'email';
  PERFORM set_config('app.change_source', 'spare_key_bulk', true);

  FOR item IN SELECT value FROM jsonb_array_elements(_changes) ORDER BY value ->> 'id' LOOP
    IF coalesce(item ->> 'id', '') !~ '^[0-9a-fA-F-]{36}$' OR coalesce(item ->> 'total', '') !~ '^[0-9]{1,2}$' THEN
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', item ->> 'id', 'reason', 'Total keys must be a whole number from 0 to 99'));
      CONTINUE;
    END IF;
    v_total := (item ->> 'total')::integer;
    SELECT * INTO l FROM public.lockers WHERE id = (item ->> 'id')::uuid AND site_id = v_site AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', item ->> 'id', 'reason', 'Locker not found in this plant'));
      CONTINUE;
    END IF;
    IF coalesce(l.key_lock, '') ~* 'numeric' THEN
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', l.id, 'locker_number', l.locker_number, 'reason', 'Numeric lock (no spare key)'));
      CONTINUE;
    END IF;
    IF v_total < l.spare_key_taken THEN
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('id', l.id, 'locker_number', l.locker_number, 'reason', l.spare_key_taken || ' key(s) still taken'));
      CONTINUE;
    END IF;
    IF l.spare_key_total IS NOT DISTINCT FROM v_total THEN CONTINUE; END IF;
    UPDATE public.lockers
       SET spare_key_total = v_total,
           spare_key_status = public.spare_key_status_for(l.spare_key_status, v_total, l.spare_key_taken)
     WHERE id = l.id;
    INSERT INTO public.spare_key_log (site_id, locker_id, locker_number, action, quantity, note, changed_by, changed_by_email,
                                      total_before, total_after, taken_before, taken_after)
    VALUES (l.site_id, l.id, l.locker_number, 'set_total', 0, coalesce(v_note, 'Bulk set total'), auth.uid(), v_email,
            l.spare_key_total, v_total, l.spare_key_taken, l.spare_key_taken);
    v_ids := v_ids || l.id;
  END LOOP;

  RETURN jsonb_build_object(
    'updated', coalesce(array_length(v_ids, 1), 0),
    'skipped', v_skipped,
    'lockers', coalesce((SELECT jsonb_agg(to_jsonb(m)) FROM public.lockers_masked m WHERE m.id = ANY(v_ids)), '[]'::jsonb));
END $$;

-- A counted locker's status always agrees with its counts; missing, damaged and taken for cleaning stay manual.
CREATE FUNCTION public.lockers_spare_key_status_sync() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  NEW.spare_key_status := public.spare_key_status_for(NEW.spare_key_status, NEW.spare_key_total, NEW.spare_key_taken);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.lockers_spare_key_status_sync() FROM PUBLIC, anon;
CREATE TRIGGER lockers_spare_key_status_sync BEFORE UPDATE OF spare_key_status ON public.lockers
  FOR EACH ROW WHEN (NEW.spare_key_total IS NOT NULL AND coalesce(NEW.key_lock, '') !~* 'numeric')
  EXECUTE FUNCTION public.lockers_spare_key_status_sync();
