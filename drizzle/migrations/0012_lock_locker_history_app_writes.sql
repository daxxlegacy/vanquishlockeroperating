REVOKE INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON public.locker_change_log FROM authenticated,anon;
REVOKE SELECT ON public.locker_change_log FROM anon;
GRANT SELECT ON public.locker_change_log TO authenticated;