-- The morning "IBC deliveries" ticket on the kitchen screen (Square KDS): which orders' cakes the kitchen has been told about.
create table if not exists kitchen_tickets (
  id text primary key,                      -- d20270108-1; also Square's reference and retry key, so it can't show twice
  day date not null,
  seq int not null,
  order_ids uuid[] not null,
  lines jsonb not null,                     -- what the ticket says, kept so a retry sends the same thing
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  square_order_id text,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  closed_at timestamptz,
  unique (day, seq)
);
alter table kitchen_tickets enable row level security;
create policy staff_read_kitchen_tickets on kitchen_tickets for select using (is_active_staff());
-- Writes go through the service role only.
revoke all on kitchen_tickets from anon, authenticated;
grant select on kitchen_tickets to authenticated;

notify pgrst, 'reload schema';
