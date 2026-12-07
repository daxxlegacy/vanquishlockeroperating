-- © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
-- Rollback-only audit, privacy, access and save-failure rules.
BEGIN;
INSERT INTO public.lockers(locker_number,location,status) VALUES ('AUDIT-TEST','Audit test','empty');
DO $$ DECLARE lid uuid; before_count int; BEGIN
 SELECT id INTO lid FROM public.lockers WHERE locker_number='AUDIT-TEST';
 IF (SELECT count(*) FROM public.locker_change_log WHERE locker_id=lid AND field='(new locker)')<>1 THEN RAISE EXCEPTION 'Insert must log exactly once'; END IF;
 UPDATE public.lockers SET employee_name='Audit Test',badge_number='TEST-001',national_id='991122334567' WHERE id=lid;
 IF (SELECT count(*) FROM public.locker_change_log WHERE locker_id=lid AND action='update')<>3 THEN RAISE EXCEPTION 'Three changed fields must log three rows'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.locker_change_log WHERE locker_id=lid AND field='national_id' AND old_value='(empty)' AND new_value='******4567') THEN RAISE EXCEPTION 'ID masking failed'; END IF;
 UPDATE public.lockers SET national_id='881122334567' WHERE id=lid;
 IF NOT EXISTS(SELECT 1 FROM public.locker_change_log WHERE locker_id=lid AND field='national_id' AND new_value='******4567 (changed)') THEN RAISE EXCEPTION 'Prefix-only ID change must log'; END IF;
 SELECT count(*) INTO before_count FROM public.locker_change_log WHERE locker_id=lid;
 UPDATE public.lockers SET updated_at=now(),employee_name='Audit Test' WHERE id=lid;
 IF (SELECT count(*) FROM public.locker_change_log WHERE locker_id=lid)<>before_count THEN RAISE EXCEPTION 'Unchanged and housekeeping fields must not log'; END IF;
 PERFORM set_config('app.change_source','relocation',true);
 UPDATE public.lockers SET location='Relocated' WHERE id=lid;
 IF (SELECT count(*) FROM public.locker_change_log WHERE locker_id=lid AND field='location' AND source='relocation')<>1 THEN RAISE EXCEPTION 'Relocation must log once'; END IF;
 UPDATE public.lockers SET deleted_at=now() WHERE id=lid;
 IF (SELECT count(*) FROM public.locker_change_log WHERE locker_id=lid AND field='(deleted)')<>1 THEN RAISE EXCEPTION 'Soft delete must log once'; END IF;
 DELETE FROM public.lockers WHERE id=lid;
 IF (SELECT count(*) FROM public.locker_change_log WHERE locker_id=lid AND field='(deleted)')<>2 THEN RAISE EXCEPTION 'Hard delete must log once'; END IF;
 IF EXISTS(SELECT 1 FROM public.locker_change_log WHERE locker_id=lid AND field='national_id' AND concat(old_value,new_value) ~ '[0-9]{5}') THEN RAISE EXCEPTION 'National ID leak'; END IF;
END $$;
-- Oversized synthetic actor email forces an audit index error, not a locker error.
DO $$ DECLARE email text; BEGIN SELECT string_agg(md5(i::text),'') INTO email FROM generate_series(1,1000) i; PERFORM set_config('request.jwt.claims',jsonb_build_object('email',email)::text,true); END $$;
INSERT INTO public.lockers(locker_number,location,status) VALUES ('AUDIT-FAIL','Audit test','empty');
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM public.lockers WHERE locker_number='AUDIT-FAIL') THEN RAISE EXCEPTION 'Logging failure must not block save'; END IF; IF EXISTS(SELECT 1 FROM public.locker_change_log WHERE locker_number='AUDIT-FAIL') THEN RAISE EXCEPTION 'Failure test did not trigger audit failure'; END IF; END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000000","role":"authenticated"}',true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.locker_change_log) THEN RAISE EXCEPTION 'Non-admin read must be denied'; END IF;
 BEGIN PERFORM public.search_locker_changes(); RAISE EXCEPTION 'Non-admin RPC must reject'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF has_table_privilege('authenticated','public.locker_change_log','INSERT') OR has_table_privilege('authenticated','public.locker_change_log','UPDATE') OR has_table_privilege('authenticated','public.locker_change_log','DELETE') THEN RAISE EXCEPTION 'App cannot mutate log'; END IF;
END $$;
RESET ROLE;
-- Admin paging and export batching must remain bounded at 50 rows.
INSERT INTO public.lockers(locker_number,location,status) SELECT 'AUDIT-PAGE-'||i,'Audit paging','empty' FROM generate_series(1,55) i;
SELECT set_config('request.jwt.claims','{"sub":"79cdd08d-489c-403a-bfa8-452e6fb7ca25","email":"farid@vanquishcapitalsb.com","role":"authenticated"}',true);
DO $$ DECLARE result jsonb; BEGIN
 result:=public.search_locker_changes(_search=>'AUDIT-PAGE-');
 IF (result->>'total')::int<>55 OR jsonb_array_length(result->'rows')<>50 THEN RAISE EXCEPTION 'First page must return 50 of 55'; END IF;
 result:=public.search_locker_changes(_search=>'AUDIT-PAGE-',_offset=>50);
 IF jsonb_array_length(result->'rows')<>5 THEN RAISE EXCEPTION 'Second page must return 5'; END IF;
END $$;
DO $$ BEGIN IF has_table_privilege('anon','public.locker_change_log','SELECT') THEN RAISE EXCEPTION 'Anonymous read forbidden'; END IF; END $$;
ROLLBACK;