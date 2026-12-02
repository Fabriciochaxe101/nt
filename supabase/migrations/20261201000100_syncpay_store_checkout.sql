create table if not exists public.store_orders (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique default replace(gen_random_uuid()::text, '-', ''),
  visitor_session_hash text not null check (visitor_session_hash ~ '^[a-f0-9]{64}$'),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  product_slug text not null check (product_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  product_name text not null check (length(product_name) between 1 and 160),
  amount_cents integer not null check (amount_cents >= 100),
  payment_status text not null default 'creating' check (payment_status in (
    'creating', 'pending', 'completed', 'failed', 'refused', 'three_ds_failed',
    'refunding', 'refunded', 'chargeback', 'med'
  )),
  syncpay_reference_id uuid unique,
  pix_code text check (pix_code is null or length(pix_code) <= 4096),
  customer_email text not null check (length(customer_email) between 3 and 254),
  personalization jsonb not null check (jsonb_typeof(personalization) = 'object'),
  parental_consent boolean not null check (parental_consent),
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (visitor_session_hash, idempotency_key)
);

create index if not exists store_orders_visitor_created_idx
  on public.store_orders (visitor_session_hash, created_at desc);
create index if not exists store_orders_status_created_idx
  on public.store_orders (payment_status, created_at desc);

drop trigger if exists set_updated_at on public.store_orders;
create trigger set_updated_at before update on public.store_orders
  for each row execute function public.set_updated_at();

alter table public.store_orders enable row level security;
revoke all on public.store_orders from public, anon, authenticated;
grant all on public.store_orders to service_role;

create table if not exists public.syncpay_store_events (
  event_id text primary key check (length(event_id) between 1 and 200),
  store_order_id uuid not null references public.store_orders(id) on delete cascade,
  status text not null check (status in (
    'pending', 'completed', 'failed', 'refused', 'three_ds_failed',
    'refunding', 'refunded', 'chargeback', 'med'
  )),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now()
);

alter table public.syncpay_store_events enable row level security;
revoke all on public.syncpay_store_events from public, anon, authenticated;
grant all on public.syncpay_store_events to service_role;

create or replace function public.apply_syncpay_store_event(
  p_event_id text,
  p_reference_id uuid,
  p_status text,
  p_amount_cents integer,
  p_currency text,
  p_occurred_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_order public.store_orders%rowtype;
  inserted_events integer;
begin
  if p_event_id is null or length(p_event_id) not between 1 and 200
     or p_status not in ('pending', 'completed', 'failed', 'refused', 'three_ds_failed', 'refunding', 'refunded', 'chargeback', 'med')
     or p_currency <> 'BRL' or p_amount_cents < 100 or p_occurred_at is null then
    raise exception 'invalid_syncpay_event';
  end if;

  select * into target_order from public.store_orders
  where syncpay_reference_id = p_reference_id
  for update;
  if not found then return false; end if;
  if target_order.amount_cents <> p_amount_cents then raise exception 'syncpay_amount_mismatch'; end if;

  insert into public.syncpay_store_events (event_id, store_order_id, status, occurred_at)
  values (p_event_id, target_order.id, p_status, p_occurred_at)
  on conflict (event_id) do nothing;
  get diagnostics inserted_events = row_count;
  if inserted_events = 0 then return true; end if;

  update public.store_orders
  set payment_status = p_status,
      last_event_at = p_occurred_at
  where id = target_order.id
    and (last_event_at is null or last_event_at <= p_occurred_at);

  return true;
end;
$$;

revoke all on function public.apply_syncpay_store_event(text, uuid, text, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_syncpay_store_event(text, uuid, text, integer, text, timestamptz) to service_role;
