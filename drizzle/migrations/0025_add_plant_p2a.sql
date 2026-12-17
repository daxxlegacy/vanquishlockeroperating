-- Plant codes follow a pattern instead of a fixed list, so adding a plant is a data step.
ALTER TABLE public.sites DROP CONSTRAINT sites_code_check;
ALTER TABLE public.sites ADD CONSTRAINT sites_code_check CHECK (code ~ '^P[0-9]+[A-Z]*$');

-- Order: P1, P2, P2A, P3.
UPDATE public.sites SET sort_order = 4 WHERE code = 'P3' AND sort_order = 3;

INSERT INTO public.sites (id, code, name, sort_order, active, category_scheme, allow_shared_lockers)
VALUES ('c0a1e5ce-0000-4000-8000-000000000004', 'P2A', 'Coherent Malaysia P2A', 3, true, 'manual', false);

INSERT INTO public.site_categories (site_id, code, label, sort_order, units_per_cabinet)
VALUES ('c0a1e5ce-0000-4000-8000-000000000004', 'main', 'Full Locker', 1, 18);

INSERT INTO public.admin_site_access (user_id, site_id, granted_by)
SELECT p.id, 'c0a1e5ce-0000-4000-8000-000000000004', p.id
FROM public.profiles p WHERE p.email = 'farid@vanquishcapitalsb.com'
ON CONFLICT DO NOTHING;