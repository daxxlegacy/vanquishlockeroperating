-- Sharers hold full national IDs: signed-in users never touch the table directly.
REVOKE ALL ON public.locker_sharers FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.locker_sharers TO service_role;