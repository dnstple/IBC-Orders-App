-- The shop Mac can print shipping labels as well as order slips.
alter table print_jobs drop constraint if exists print_jobs_kind_check;
alter table print_jobs add constraint print_jobs_kind_check check (kind in ('slip', 'label', 'test'));

-- A double tap, or two people at once, prints one label.
create unique index if not exists print_jobs_one_live_label_per_order
  on print_jobs (order_id) where kind = 'label' and status in ('queued', 'printing');

-- Jobs left behind on a Mac that's been replaced or turned off can never
-- print, and labels hold a customer's address, so don't keep them.
create or replace function print_station_retired() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update print_jobs set status = 'expired', pdf_base64 = null, finished_at = now(),
         error = 'The shop printer was set up again or turned off, so this was cancelled.'
   where station_id = new.id and status in ('queued', 'printing');
  return new;
end $$;
revoke all on function print_station_retired() from public, anon, authenticated;

drop trigger if exists print_station_retired on print_stations;
create trigger print_station_retired after update of revoked_at on print_stations
  for each row when (old.revoked_at is null and new.revoked_at is not null)
  execute function print_station_retired();

update print_jobs j set status = 'expired', pdf_base64 = null, finished_at = now(),
       error = 'The shop printer was set up again or turned off, so this was cancelled.'
  from print_stations s
 where s.id = j.station_id and s.revoked_at is not null and j.status in ('queued', 'printing');
