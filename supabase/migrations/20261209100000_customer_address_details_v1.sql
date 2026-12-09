-- Structured address details and delivery instructions (customer app 2-step address flow).
-- All optional: `address` stays the full readable text that orders, POS and the runner app use.

alter table public.customer_addresses
  add column if not exists label text,
  add column if not exists place_type text,
  add column if not exists street text,
  add column if not exists building text,
  add column if not exists floor text,
  add column if not exists apartment text,
  add column if not exists landmark text,
  add column if not exists delivery_instructions text,
  add column if not exists delivery_options text[] not null default '{}';

alter table public.customer_addresses
  drop constraint if exists customer_addresses_details_len_v1;
alter table public.customer_addresses
  add constraint customer_addresses_details_len_v1 check (
    coalesce(char_length(label), 0) <= 40
    and (place_type is null or place_type in ('home', 'apartment', 'work', 'other'))
    and coalesce(char_length(street), 0) <= 200
    and coalesce(char_length(building), 0) <= 40
    and coalesce(char_length(floor), 0) <= 20
    and coalesce(char_length(apartment), 0) <= 20
    and coalesce(char_length(landmark), 0) <= 200
    and coalesce(char_length(delivery_instructions), 0) <= 300
    and coalesce(array_length(delivery_options, 1), 0) <= 8
  );
