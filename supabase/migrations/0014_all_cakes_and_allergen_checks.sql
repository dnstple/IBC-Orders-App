-- Kitchen tickets now carry their own heading ("Ready by 10:00"), kept so a retry sends the same thing.
alter table kitchen_tickets add column if not exists title text not null default 'IBC deliveries';
-- Allergen problems with one order, for the admin's Allergen checks page. No grant: staff devices can't read it.
alter table print_jobs add column if not exists allergen_notes jsonb not null default '[]'::jsonb;
-- Slips already printed: take their allergen flags off the order. The products are on the Allergen checks page.
update print_jobs set warnings = (
  select coalesce(jsonb_agg(w), '[]'::jsonb) from jsonb_array_elements_text(warnings) w where w !~* 'allergen|contain traces'
) where warnings::text ~* 'allergen|contain traces';

notify pgrst, 'reload schema';
