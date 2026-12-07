CREATE TABLE public.locker_change_log (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), locker_id uuid, locker_number text NOT NULL,
 changed_at timestamptz NOT NULL DEFAULT now(), changed_by uuid, changed_by_email text,
 field text NOT NULL, old_value text, new_value text, source text NOT NULL DEFAULT 'app',
 action text NOT NULL CHECK (action IN ('insert','update','delete'))
);
GRANT SELECT ON public.locker_change_log TO authenticated;
GRANT ALL ON public.locker_change_log TO service_role;
ALTER TABLE public.locker_change_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read locker changes" ON public.locker_change_log FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'));
CREATE INDEX locker_changes_number_time ON public.locker_change_log(locker_number,changed_at DESC);
CREATE INDEX locker_changes_actor_time ON public.locker_change_log(changed_by_email,changed_at DESC);
CREATE INDEX locker_changes_field ON public.locker_change_log(field);
CREATE INDEX locker_changes_time ON public.locker_change_log(changed_at DESC);
CREATE INDEX locker_changes_id_time ON public.locker_change_log(locker_id,changed_at DESC);
COMMENT ON TABLE public.locker_change_log IS 'Admin-only immutable application audit. Retain at least two years; no automatic deletion. National IDs are masked before insertion.';
CREATE FUNCTION public.mask_locker_change_nid(v text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT CASE WHEN coalesce(btrim(v),'')='' THEN '(empty)' WHEN length(regexp_replace(v,'[^0-9]','','g'))<=4 THEN repeat('*',length(regexp_replace(v,'[^0-9]','','g'))) ELSE '******'||right(regexp_replace(v,'[^0-9]','','g'),4) END
$$;
CREATE FUNCTION public.log_locker_changes() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE old_row jsonb; new_row jsonb; f text; ov text; nv text; actor uuid; email text; src text; lid uuid; num text;
BEGIN
 actor:=auth.uid(); email:=auth.jwt()->>'email'; src:=coalesce(nullif(current_setting('app.change_source',true),''),'app');
 IF TG_OP='DELETE' THEN lid:=OLD.id;num:=OLD.locker_number;
 ELSE lid:=NEW.id;num:=NEW.locker_number; END IF;
 IF TG_OP='INSERT' THEN
  INSERT INTO public.locker_change_log(locker_id,locker_number,changed_by,changed_by_email,field,new_value,source,action) VALUES(lid,num,actor,email,'(new locker)',num,src,'insert');
 ELSIF TG_OP='DELETE' OR (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) THEN
  INSERT INTO public.locker_change_log(locker_id,locker_number,changed_by,changed_by_email,field,old_value,source,action) VALUES(lid,num,actor,email,'(deleted)',OLD.locker_number,src,'delete');
 ELSE
  old_row:=to_jsonb(OLD);new_row:=to_jsonb(NEW);
  FOREACH f IN ARRAY ARRAY['employee_name','badge_number','national_id','work_location','status','custom_status','location','key_lock','row_label','unit_type','batch_intake','remark','spare_key_status','locker_number'] LOOP
   IF old_row->f IS DISTINCT FROM new_row->f THEN
    ov:=old_row->>f;nv:=new_row->>f;
    IF f='national_id' THEN
     ov:=public.mask_locker_change_nid(ov);nv:=public.mask_locker_change_nid(nv);
     IF ov=nv THEN nv:=nv||' (changed)'; END IF;
    END IF;
    INSERT INTO public.locker_change_log(locker_id,locker_number,changed_by,changed_by_email,field,old_value,new_value,source,action) VALUES(lid,num,actor,email,f,ov,nv,src,'update');
   END IF;
  END LOOP;
 END IF;
 RETURN NULL;
EXCEPTION WHEN OTHERS THEN
 RAISE WARNING 'Locker change logging failed (SQLSTATE %)',SQLSTATE;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.log_locker_changes() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER locker_change_history AFTER INSERT OR UPDATE OR DELETE ON public.lockers FOR EACH ROW EXECUTE FUNCTION public.log_locker_changes();
CREATE FUNCTION public.search_locker_changes(_search text DEFAULT '',_field text DEFAULT 'all',_admin text DEFAULT 'all',_from timestamptz DEFAULT NULL,_before timestamptz DEFAULT NULL,_offset integer DEFAULT 0,_locker_id uuid DEFAULT NULL,_recent boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
 WITH filtered AS (
 SELECT * FROM public.locker_change_log c WHERE
 (_locker_id IS NULL OR c.locker_id=_locker_id)
 AND (NOT _recent OR field IN ('employee_name','badge_number','national_id'))
 AND (_field='all' OR field=_field OR (_field='other' AND field NOT IN ('employee_name','badge_number','national_id','status','location','key_lock')))
 AND (_admin='all' OR changed_by_email=_admin)
 AND (_from IS NULL OR changed_at>=_from) AND (_before IS NULL OR changed_at<_before)
 AND (coalesce(_search,'')='' OR strpos(lower(concat_ws(' ',locker_number,CASE WHEN field IN ('employee_name','badge_number') THEN old_value END,CASE WHEN field IN ('employee_name','badge_number') THEN new_value END,changed_by_email)),lower(_search))>0)
 ), page AS (SELECT * FROM filtered ORDER BY changed_at DESC,id DESC LIMIT CASE WHEN _recent THEN 10 ELSE 50 END OFFSET greatest(coalesce(_offset,0),0))
 SELECT jsonb_build_object('total',(SELECT count(*) FROM filtered),'rows',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.changed_at DESC,p.id DESC) FROM page p),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.search_locker_changes(text,text,text,timestamptz,timestamptz,integer,uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.search_locker_changes(text,text,text,timestamptz,timestamptz,integer,uuid,boolean) TO authenticated,service_role;
CREATE FUNCTION public.locker_change_admins() RETURNS SETOF text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT DISTINCT changed_by_email FROM public.locker_change_log WHERE changed_by_email IS NOT NULL ORDER BY 1;
END $$;
REVOKE ALL ON FUNCTION public.locker_change_admins() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.locker_change_admins() TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.delete_terminated_occupancy_rows(ids uuid[]) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE n_bad int;n int;
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'permission denied' USING ERRCODE='42501'; END IF;
 IF ids IS NULL OR array_length(ids,1) IS NULL THEN RETURN 0; END IF;
 SELECT count(*) INTO n_bad FROM unnest(ids) x WHERE NOT EXISTS(SELECT 1 FROM public.locker_occupancy o WHERE o.id=x AND lower(coalesce(o.status,'')) IN ('terminate','terminated'));
 IF n_bad>0 THEN RAISE EXCEPTION 'rejected: % id(s) are not terminated occupancy rows',n_bad USING ERRCODE='22023'; END IF;
 DELETE FROM public.locker_occupancy o WHERE o.id=ANY(ids) AND lower(coalesce(o.status,'')) IN ('terminate','terminated');
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n;
END $$;
DO $$ DECLARE r record;src text;definition text; BEGIN
 FOR r IN SELECT oid,proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('terminate_locker_atomic','terminate_locker_atomic_legacy','transfer_locker','swap_lockers','bulk_spare_key_status') LOOP
 src:=CASE WHEN r.proname LIKE 'terminate%' THEN 'terminate' WHEN r.proname='transfer_locker' THEN 'transfer' WHEN r.proname='swap_lockers' THEN 'swap' ELSE 'bulk_spare_key' END;
 definition:=pg_get_functiondef(r.oid);
 definition:=regexp_replace(definition,'\mBEGIN\M','BEGIN'||E'\n  PERFORM set_config(''app.change_source'', '||quote_literal(src)||', true);','i');
 EXECUTE definition;
 END LOOP;
END $$;
CREATE FUNCTION public.bulk_status_locker_change(_number text,_status public.locker_status) RETURNS SETOF public.lockers LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
 PERFORM set_config('app.change_source','bulk_status_update',true);
 RETURN QUERY UPDATE public.lockers SET status=_status,updated_at=now() WHERE locker_number=_number RETURNING *;
END $$;
REVOKE ALL ON FUNCTION public.bulk_status_locker_change(text,public.locker_status) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.bulk_status_locker_change(text,public.locker_status) TO authenticated,service_role;