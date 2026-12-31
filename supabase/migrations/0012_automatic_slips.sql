-- Order slips print by themselves on the morning they're due (src/lib/auto-slips.ts).
alter table print_jobs add column if not exists auto boolean not null default false;
-- A fingerprint of the items when the slip was made, so the app can say when an order has changed since.
alter table print_jobs add column if not exists items_key text;
-- What staff must check on the slip (missing allergens and so on). Nobody is at the screen at 7am to see it.
alter table print_jobs add column if not exists warnings jsonb not null default '[]'::jsonb;
grant select (auto, items_key, warnings) on print_jobs to authenticated;
create index if not exists print_jobs_slips_by_order_idx on print_jobs (order_id, created_at desc) where kind = 'slip';

notify pgrst, 'reload schema';
