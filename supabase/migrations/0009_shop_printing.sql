-- "Print at the shop": staff press a button on any device and the shop Mac,
-- plugged into the Munbyn, prints the slip on its own.
--
-- The Mac asks the DATABASE for work every few seconds, not the app, so it
-- uses none of Vercel's allowance. It has no login: it holds one long random
-- key that only works with the two functions at the bottom of this file. We
-- keep the key's fingerprint, never the key.

create table if not exists print_stations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  key_hash text not null unique,            -- sha256 of the key, hex
  printer text,                             -- printer name the Mac reported
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references staff_profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists print_jobs (
  id uuid primary key default gen_random_uuid(),
  station_id uuid not null references print_stations(id) on delete cascade,
  kind text not null check (kind in ('slip', 'test')),
  order_id uuid references orders(id) on delete cascade,
  order_number text,
  -- queued → printing → printed | stuck (printer isn't responding) | failed.
  -- expired: the Mac was off for too long, so the slip is no longer wanted.
  status text not null default 'queued'
    check (status in ('queued', 'printing', 'printed', 'stuck', 'failed', 'expired')),
  pdf_base64 text,                          -- wiped as soon as the job ends
  error text,
  requested_by uuid references staff_profiles(id),
  requested_by_name text,
  claimed_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists print_jobs_queue_idx on print_jobs (station_id, created_at) where status = 'queued';

-- A double tap, or two people at once, prints one slip.
create unique index if not exists print_jobs_one_live_slip_per_order
  on print_jobs (order_id) where kind = 'slip' and status in ('queued', 'printing');

alter table print_stations enable row level security;
alter table print_jobs enable row level security;
create policy staff_read_print_stations on print_stations for select using (is_active_staff());
create policy staff_read_print_jobs on print_jobs for select using (is_active_staff());

-- Signed-in staff can see how a job is going, but not the key's fingerprint or the PDF.
revoke all on print_stations, print_jobs from anon, authenticated;
grant select (id, name, printer, last_seen_at, revoked_at, created_at) on print_stations to authenticated;
grant select (id, station_id, kind, order_id, order_number, status, error, requested_by_name, claimed_at, finished_at, created_at)
  on print_jobs to authenticated;
-- Writes go through the service role in API routes, or the functions below.

/* The Mac calls this every few seconds. Returns '' when there is nothing to
   print, else '<job id>|<pdf as base64, no line breaks>'. */
create or replace function print_station_claim(p_key text, p_printer text default null)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  st print_stations%rowtype;
  job print_jobs%rowtype;
begin
  select * into st from print_stations
   where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex') and revoked_at is null;
  if not found then
    raise exception 'unknown print station' using errcode = '28000';
  end if;

  if st.last_seen_at is null or st.last_seen_at < now() - interval '25 seconds'
     or st.printer is distinct from coalesce(left(p_printer, 200), st.printer) then
    update print_stations
       set last_seen_at = now(), printer = coalesce(left(p_printer, 200), printer)
     where id = st.id;
  end if;

  -- Never print yesterday's slips when the Mac is switched back on.
  update print_jobs set status = 'expired', pdf_base64 = null, finished_at = now(),
         error = 'The shop Mac was off or offline, so this was cancelled.'
   where station_id = st.id and status = 'queued' and created_at < now() - interval '12 hours';

  -- The Mac stopped half-way. It may have printed, so staff decide; never repeat it silently.
  update print_jobs set status = 'failed', pdf_base64 = null, finished_at = now(),
         error = 'The shop Mac stopped part-way. Check whether the slip printed before trying again.'
   where station_id = st.id and status = 'printing' and claimed_at < now() - interval '5 minutes';

  select * into job from print_jobs
   where station_id = st.id and status = 'queued'
   order by created_at limit 1 for update skip locked;
  if not found then
    return '';
  end if;

  update print_jobs set status = 'printing', claimed_at = now() where id = job.id;
  return job.id::text || '|' || translate(job.pdf_base64, E'\r\n', '');
end $$;

/* The Mac reports how a job went. */
create or replace function print_station_finish(p_key text, p_job uuid, p_status text, p_error text default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  sid uuid;
begin
  select id into sid from print_stations
   where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex') and revoked_at is null;
  if not found then
    raise exception 'unknown print station' using errcode = '28000';
  end if;
  if p_status not in ('printed', 'stuck', 'failed') then
    raise exception 'bad status';
  end if;
  update print_jobs
     set status = p_status, error = left(p_error, 500), pdf_base64 = null, finished_at = now()
   where id = p_job and station_id = sid and status = 'printing';
end $$;

revoke all on function print_station_claim(text, text) from public;
revoke all on function print_station_finish(text, uuid, text, text) from public;
grant execute on function print_station_claim(text, text) to anon;
grant execute on function print_station_finish(text, uuid, text, text) to anon;

notify pgrst, 'reload schema';
