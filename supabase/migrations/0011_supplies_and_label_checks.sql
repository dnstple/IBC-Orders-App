-- Things the shop has run low on, asked for by staff in the app.
create table if not exists supply_requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('paper', 'box', 'tape', 'custom')),
  detail text,                              -- box size and type, a custom item, or a note
  status text not null default 'open' check (status in ('open', 'done')),
  requested_by uuid references staff_profiles(id),
  requested_by_name text,
  done_by_name text,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists supply_requests_status_idx on supply_requests (status, created_at desc);

alter table supply_requests enable row level security;
create policy staff_read_supply_requests on supply_requests for select using (is_active_staff());
-- Writes go through the service role in API routes only.
revoke all on supply_requests from anon, authenticated;
grant select on supply_requests to authenticated;

-- A purchase that broke off part-way: the label may or may not have been
-- bought. No second label can be bought until someone has checked.
alter table shipping_labels add column if not exists outcome_unknown boolean not null default false;

notify pgrst, 'reload schema';
