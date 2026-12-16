CREATE OR REPLACE FUNCTION public.get_support_ticket_public(_ticket text, _badge text, _site_code text DEFAULT 'P1'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  req record;
  reps jsonb;
BEGIN
  SELECT id, ticket_number, created_at, updated_at, request_type, name,
         badge_number, locker_number, contact_number, message, status,
         resolved_at
    INTO req
    FROM public.support_requests
   WHERE site_id = public.site_id_from_code(_site_code)
     AND upper(ticket_number) = upper(trim(coalesce(_ticket, '')))
     AND lower(badge_number) = lower(trim(coalesce(_badge, '')))
   LIMIT 1;

  IF req.id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id,
      'author_role', r.author_role,
      'author_name', r.author_name,
      'message', r.message,
      'attachment_path', r.attachment_path,
      'created_at', r.created_at
    ) ORDER BY r.created_at), '[]'::jsonb)
    INTO reps
    FROM public.support_request_replies r
   WHERE r.request_id = req.id
     AND r.site_id = public.site_id_from_code(_site_code)
     AND coalesce(r.channel, 'in_app') <> 'whatsapp_outbound';

  RETURN jsonb_build_object(
    'id', req.id,
    'ticket_number', req.ticket_number,
    'created_at', req.created_at,
    'updated_at', req.updated_at,
    'request_type', req.request_type,
    'name', req.name,
    'badge_number', req.badge_number,
    'locker_number', req.locker_number,
    'contact_number', req.contact_number,
    'message', req.message,
    'status', req.status,
    'resolved_at', req.resolved_at,
    'replies', reps
  );
END;
$function$;


CREATE OR REPLACE FUNCTION public.set_site_from_parent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid;
BEGIN
  EXECUTE format('SELECT site_id FROM public.%I WHERE id = $1', TG_ARGV[0])
    INTO v USING nullif(to_jsonb(NEW)->>TG_ARGV[1], '')::uuid;
  IF TG_OP = 'UPDATE' THEN
    IF v IS NOT NULL AND v IS DISTINCT FROM NEW.site_id THEN
      RAISE EXCEPTION 'A record cannot be linked to another site' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF v IS NOT NULL THEN NEW.site_id := v; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER support_request_replies_site ON public.support_request_replies;
CREATE TRIGGER support_request_replies_site BEFORE INSERT OR UPDATE OF request_id ON public.support_request_replies FOR EACH ROW EXECUTE FUNCTION public.set_site_from_parent('support_requests','request_id');
DROP TRIGGER automation_run_items_site ON public.automation_run_items;
CREATE TRIGGER automation_run_items_site BEFORE INSERT OR UPDATE OF run_id ON public.automation_run_items FOR EACH ROW EXECUTE FUNCTION public.set_site_from_parent('automation_runs','run_id');
DROP TRIGGER locker_location_relocation_audit_site ON public.locker_location_relocation_audit;
CREATE TRIGGER locker_location_relocation_audit_site BEFORE INSERT OR UPDATE OF batch_id ON public.locker_location_relocation_audit FOR EACH ROW EXECUTE FUNCTION public.set_site_from_parent('locker_location_relocation_batches','batch_id');
DROP TRIGGER status_change_log_site ON public.status_change_log;
CREATE TRIGGER status_change_log_site BEFORE INSERT OR UPDATE OF locker_id ON public.status_change_log FOR EACH ROW EXECUTE FUNCTION public.set_site_from_parent('lockers','locker_id');
DROP TRIGGER terminations_site ON public.terminations;
CREATE TRIGGER terminations_site BEFORE INSERT OR UPDATE OF locker_id ON public.terminations FOR EACH ROW EXECUTE FUNCTION public.set_site_from_parent('lockers','locker_id');
DROP TRIGGER deletion_audit_site ON public.deletion_audit;
CREATE TRIGGER deletion_audit_site BEFORE INSERT OR UPDATE OF locker_id ON public.deletion_audit FOR EACH ROW EXECUTE FUNCTION public.set_site_from_parent('lockers','locker_id');
