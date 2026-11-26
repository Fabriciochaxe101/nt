-- Initial platform schema. Apply with Supabase CLI after linking the intended project.

create schema if not exists extensions;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  email text not null,
  access_role text not null default 'customer' check (access_role in ('customer', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists profiles_email_lower_idx on public.profiles (lower(email));

create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  cloudinary_public_id text not null unique,
  cloudinary_asset_id text unique,
  resource_type text not null check (resource_type in ('image', 'video', 'raw')),
  delivery_type text not null check (delivery_type in ('upload', 'private', 'authenticated')),
  access_level text not null default 'private' check (access_level in ('public', 'private')),
  format text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  duration_seconds numeric(12, 3) check (duration_seconds is null or duration_seconds >= 0),
  cloudinary_version bigint,
  category text not null check (category in (
    'character_reference', 'template_cover', 'template_scene', 'template_audio',
    'template_music', 'template_demo', 'marketing', 'order_photo', 'order_audio',
    'order_preview', 'order_thumbnail', 'order_final', 'test'
  )),
  owner_profile_id uuid references public.profiles(id) on delete restrict,
  owner_session_hash text check (owner_session_hash is null or owner_session_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists media_assets_expiry_idx on public.media_assets (expires_at) where expires_at is not null;
create index if not exists media_assets_owner_idx on public.media_assets (owner_profile_id, created_at desc);
create index if not exists media_assets_session_owner_idx on public.media_assets (owner_session_hash, created_at desc)
  where owner_session_hash is not null;
create index if not exists media_assets_category_idx on public.media_assets (category, created_at desc);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(name) between 1 and 160),
  short_name text not null default '',
  description text not null default '',
  category text not null default '',
  details text[] not null default array[]::text[],
  product_type text not null check (product_type in ('photo', 'video', 'package', 'printable')),
  price_cents integer not null check (price_cents >= 0),
  promotional_price_cents integer check (promotional_price_cents is null or promotional_price_cents between 0 and price_cents),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  cover_media_id uuid references public.media_assets(id) on delete restrict,
  cover_image_url text,
  personalization_schema jsonb not null default '{}'::jsonb check (jsonb_typeof(personalization_schema) = 'object'),
  funnel_mode text not null default 'demo_then_generate' check (funnel_mode in (
    'full_preview_before_payment', 'partial_preview_before_payment',
    'demo_then_generate', 'personalized_audio_demo'
  )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists products_public_catalog_idx on public.products (status, product_type, name);

create table if not exists public.voices (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  provider text not null check (length(provider) between 1 and 80),
  voice_id text not null,
  model_id text not null,
  language text not null default 'pt-BR',
  stability numeric(4, 3) check (stability is null or stability between 0 and 1),
  similarity numeric(4, 3) check (similarity is null or similarity between 0 and 1),
  speed numeric(4, 3) check (speed is null or speed between 0.5 and 2),
  style_settings jsonb not null default '{}'::jsonb check (jsonb_typeof(style_settings) = 'object'),
  character_limit integer check (character_limit is null or character_limit > 0),
  status text not null default 'draft' check (status in ('draft', 'active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, voice_id, model_id)
);

create table if not exists public.characters (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(name) between 1 and 120),
  description text not null default '',
  visual_settings jsonb not null default '{}'::jsonb check (jsonb_typeof(visual_settings) = 'object'),
  voice_id uuid references public.voices(id) on delete restrict,
  status text not null default 'draft' check (status in ('draft', 'published', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.character_reference_assets (
  character_id uuid not null references public.characters(id) on delete cascade,
  media_asset_id uuid not null references public.media_assets(id) on delete restrict,
  sort_order integer not null default 0 check (sort_order >= 0),
  created_at timestamptz not null default now(),
  primary key (character_id, media_asset_id)
);

create table if not exists public.templates (
  id uuid primary key default gen_random_uuid(),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(name) between 1 and 160),
  description text not null default '',
  category text not null default 'seasonal',
  product_id uuid references public.products(id) on delete restrict,
  character_id uuid references public.characters(id) on delete restrict,
  voice_id uuid references public.voices(id) on delete restrict,
  cover_media_id uuid references public.media_assets(id) on delete restrict,
  demo_media_id uuid references public.media_assets(id) on delete restrict,
  duration_seconds numeric(12, 3) check (duration_seconds is null or duration_seconds > 0),
  aspect_ratio text not null default '9:16',
  output_format text not null default 'mp4' check (output_format in ('mp4', 'webm')),
  version integer not null default 1 check (version > 0),
  status text not null default 'draft' check (status in ('draft', 'published', 'disabled')),
  personalization_schema jsonb not null default '{}'::jsonb check (jsonb_typeof(personalization_schema) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (slug, version)
);

create index if not exists templates_catalog_idx on public.templates (status, category, name);

create table if not exists public.template_media_assets (
  template_id uuid not null references public.templates(id) on delete cascade,
  media_asset_id uuid not null references public.media_assets(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (template_id, media_asset_id)
);

create index if not exists template_media_assets_asset_idx on public.template_media_assets (media_asset_id);

create table if not exists public.template_scenes (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.templates(id) on delete cascade,
  scene_order integer not null check (scene_order >= 0),
  name text not null check (length(name) between 1 and 120),
  video_base_asset_id uuid references public.media_assets(id) on delete restrict,
  duration_seconds numeric(12, 3) not null check (duration_seconds > 0),
  trim_start_seconds numeric(12, 3) not null default 0 check (trim_start_seconds >= 0),
  trim_end_seconds numeric(12, 3) check (trim_end_seconds is null or trim_end_seconds > trim_start_seconds),
  customization_types text[] not null default array['fixed']::text[] check (
    cardinality(customization_types) > 0 and
    customization_types <@ array['fixed', 'dynamic_audio', 'dynamic_text', 'dynamic_photo', 'lip_sync']::text[]
  ),
  fixed_text text,
  dynamic_text_template text,
  fixed_audio_asset_id uuid references public.media_assets(id) on delete restrict,
  audio_settings jsonb not null default '{}'::jsonb check (jsonb_typeof(audio_settings) = 'object'),
  overlay_settings jsonb not null default '{}'::jsonb check (jsonb_typeof(overlay_settings) = 'object'),
  transition_settings jsonb not null default '{}'::jsonb check (jsonb_typeof(transition_settings) = 'object'),
  scene_status text not null default 'draft' check (scene_status in ('draft', 'ready', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (template_id, scene_order)
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique default replace(gen_random_uuid()::text, '-', ''),
  user_id uuid references public.profiles(id) on delete set null,
  visitor_session_hash text check (visitor_session_hash is null or visitor_session_hash ~ '^[a-f0-9]{64}$'),
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  product_id uuid not null references public.products(id) on delete restrict,
  template_id uuid references public.templates(id) on delete restrict,
  template_version integer,
  amount_cents integer not null check (amount_cents >= 0),
  production_status text not null default 'draft' check (production_status in (
    'draft', 'queued', 'processing', 'preview_ready', 'paid', 'completed', 'failed', 'cancelled', 'expired'
  )),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'authorized', 'paid', 'failed', 'refunded')),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (user_id is not null or visitor_session_hash is not null or production_status in ('expired', 'cancelled')),
  check (template_id is null or template_version is not null),
  unique (visitor_session_hash, idempotency_key)
);

create index if not exists orders_user_created_idx on public.orders (user_id, created_at desc);
create index if not exists orders_visitor_created_idx on public.orders (visitor_session_hash, created_at desc);
create index if not exists orders_status_created_idx on public.orders (production_status, created_at);
create index if not exists orders_expiry_idx on public.orders (expires_at) where expires_at is not null;

alter table public.media_assets
  add column if not exists order_id uuid references public.orders(id) on delete restrict,
  add column if not exists template_id uuid references public.templates(id) on delete restrict;

create index if not exists media_assets_order_idx on public.media_assets (order_id, category);
create index if not exists media_assets_template_idx on public.media_assets (template_id, category);

create table if not exists public.personalizations (
  order_id uuid primary key references public.orders(id) on delete cascade,
  child_name text not null check (length(child_name) between 1 and 80),
  age smallint check (age is null or age between 0 and 18),
  message text not null default '' check (length(message) <= 1000),
  achievements text not null default '' check (length(achievements) <= 1000),
  interests text not null default '' check (length(interests) <= 1000),
  additional_information jsonb not null default '{}'::jsonb check (jsonb_typeof(additional_information) = 'object'),
  photo_media_id uuid references public.media_assets(id) on delete restrict,
  consent_confirmed boolean not null default false check (consent_confirmed),
  consent_text_version text not null,
  consented_at timestamptz not null default now(),
  chosen_settings jsonb not null default '{}'::jsonb check (jsonb_typeof(chosen_settings) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.generation_jobs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  job_type text not null check (job_type in ('preview', 'final', 'thumbnail', 'cleanup')),
  status text not null default 'queued' check (status in ('queued', 'processing', 'retrying', 'completed', 'failed', 'cancelled')),
  progress smallint not null default 0 check (progress between 0 and 100),
  current_stage text not null default 'queued',
  attempts smallint not null default 0 check (attempts >= 0),
  max_attempts smallint not null default 3 check (max_attempts between 1 and 10),
  error_message text check (error_message is null or length(error_message) <= 2000),
  worker_id text,
  lease_expires_at timestamptz,
  available_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  checkpoints jsonb not null default '{}'::jsonb check (jsonb_typeof(checkpoints) = 'object'),
  idempotency_key text not null unique check (length(idempotency_key) between 8 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists generation_jobs_queue_idx on public.generation_jobs (status, available_at, created_at)
  where status in ('queued', 'retrying');
create index if not exists generation_jobs_order_idx on public.generation_jobs (order_id, created_at desc);
create index if not exists generation_jobs_lease_idx on public.generation_jobs (lease_expires_at)
  where status = 'processing';

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  provider text not null,
  external_id text not null,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  status text not null check (status in ('pending', 'authorized', 'paid', 'failed', 'refunded', 'cancelled')),
  confirmed_at timestamptz,
  webhook_event_id text unique,
  provider_metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(provider_metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, external_id)
);

create index if not exists payments_order_idx on public.payments (order_id, created_at desc);

create table if not exists public.generation_costs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  service text not null,
  model text not null default '',
  quantity numeric(16, 6) not null check (quantity >= 0),
  billing_unit text not null,
  estimated_cost numeric(14, 6) not null default 0 check (estimated_cost >= 0),
  actual_cost numeric(14, 6) check (actual_cost is null or actual_cost >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists generation_costs_order_idx on public.generation_costs (order_id, created_at desc);

create table if not exists public.app_settings (
  setting_key text primary key check (setting_key ~ '^[a-z][a-z0-9_.-]{1,100}$'),
  value jsonb not null,
  is_public boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'media_assets', 'products', 'voices', 'characters', 'templates',
    'template_scenes', 'orders', 'personalizations', 'generation_jobs', 'payments', 'app_settings'
  ] loop
    execute format('drop trigger if exists set_updated_at on public.%I', table_name);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', table_name);
  end loop;
end;
$$;

create or replace function public.sync_template_duration()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  affected_template_id uuid;
begin
  if tg_op = 'DELETE' then
    affected_template_id := old.template_id;
  else
    affected_template_id := new.template_id;
  end if;
  update public.templates
  set duration_seconds = (
    select sum(duration_seconds) from public.template_scenes where template_id = affected_template_id
  )
  where id = affected_template_id;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger sync_template_duration
after insert or update or delete on public.template_scenes
for each row execute function public.sync_template_duration();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and access_role = 'admin'
  );
$$;

create or replace function public.claim_generation_job(p_worker_id text, p_lease_seconds integer default 120)
returns setof public.generation_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  candidate_id uuid;
  claimed public.generation_jobs%rowtype;
begin
  update public.generation_jobs
  set status = case when attempts >= max_attempts then 'failed' else 'retrying' end,
      current_stage = case when attempts >= max_attempts then 'failed' else 'recovered' end,
      error_message = case when attempts >= max_attempts then 'Worker lease expired after maximum attempts.' else error_message end,
      completed_at = case when attempts >= max_attempts then now() else null end,
      worker_id = null,
      lease_expires_at = null,
      available_at = case when attempts >= max_attempts then available_at else now() end,
      updated_at = now()
  where status = 'processing' and lease_expires_at < now();

  select id into candidate_id
  from public.generation_jobs
  where status in ('queued', 'retrying')
    and available_at <= now()
    and attempts < max_attempts
  order by available_at, created_at
  for update skip locked
  limit 1;

  if candidate_id is null then return; end if;

  update public.generation_jobs
  set status = 'processing',
      worker_id = left(coalesce(nullif(p_worker_id, ''), 'worker'), 120),
      attempts = attempts + 1,
      started_at = coalesce(started_at, now()),
      lease_expires_at = now() + make_interval(secs => greatest(15, least(coalesce(p_lease_seconds, 120), 900))),
      current_stage = 'claimed',
      updated_at = now()
  where id = candidate_id
  returning * into claimed;

  return next claimed;
end;
$$;

create or replace function public.reorder_template_scenes(p_template_id uuid, p_scene_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  scene_count integer;
  requested_count integer;
  order_offset integer;
  requested_id uuid;
  requested_order integer := 0;
begin
  select count(*) into scene_count from public.template_scenes where template_id = p_template_id;
  requested_count := coalesce(cardinality(p_scene_ids), 0);
  if scene_count <> requested_count then raise exception 'scene_order_must_include_every_scene'; end if;
  if (select count(distinct requested.scene_id) from unnest(p_scene_ids) as requested(scene_id)) <> requested_count then
    raise exception 'scene_order_contains_duplicates';
  end if;
  if exists (
    select 1 from unnest(p_scene_ids) as requested(scene_id)
    where not exists (
      select 1 from public.template_scenes scene
      where scene.id = requested.scene_id and scene.template_id = p_template_id
    )
  ) then raise exception 'scene_does_not_belong_to_template'; end if;

  select coalesce(max(scene_order), -1) + requested_count + 1 into order_offset
  from public.template_scenes where template_id = p_template_id;
  update public.template_scenes
  set scene_order = scene_order + order_offset
  where template_id = p_template_id;
  foreach requested_id in array p_scene_ids loop
    update public.template_scenes
    set scene_order = requested_order
    where id = requested_id and template_id = p_template_id;
    requested_order := requested_order + 1;
  end loop;
end;
$$;

create or replace function public.admin_dashboard_metrics()
returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'orders', (select count(*) from public.orders),
    'paid_orders', (select count(*) from public.orders where payment_status = 'paid'),
    'revenue_cents', coalesce((
      select sum(amount_cents) from public.payments where status = 'paid'
    ), 0),
    'previews_completed', (select count(*) from public.generation_jobs where job_type = 'preview' and status = 'completed'),
    'preview_purchase_rate', coalesce((
      select round(
        count(distinct orders.id) filter (where orders.payment_status = 'paid')::numeric * 100 /
        nullif(count(distinct orders.id), 0), 2
      )
      from public.generation_jobs jobs
      join public.orders orders on orders.id = jobs.order_id
      where jobs.job_type = 'preview' and jobs.status = 'completed'
    ), 0),
    'pending_jobs', (select count(*) from public.generation_jobs where status in ('queued', 'retrying', 'processing')),
    'failed_jobs', (select count(*) from public.generation_jobs where status = 'failed'),
    'estimated_cost_usd', coalesce((
      select sum(coalesce(actual_cost, estimated_cost)) from public.generation_costs
    ), 0),
    'storage_bytes', coalesce((select sum(size_bytes) from public.media_assets), 0)
  );
$$;

create or replace function public.duplicate_template_version(p_template_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  source_template public.templates%rowtype;
  new_template public.templates%rowtype;
begin
  select * into source_template from public.templates where id = p_template_id for update;
  if not found then raise exception 'template_not_found'; end if;

  insert into public.templates (
    slug, name, description, category, product_id, character_id, voice_id,
    cover_media_id, demo_media_id, duration_seconds, aspect_ratio, output_format,
    version, status, personalization_schema
  ) values (
    source_template.slug, source_template.name, source_template.description,
    source_template.category, source_template.product_id, source_template.character_id,
    source_template.voice_id, source_template.cover_media_id, source_template.demo_media_id,
    source_template.duration_seconds, source_template.aspect_ratio, source_template.output_format,
    (select coalesce(max(version), 0) + 1 from public.templates where slug = source_template.slug),
    'draft', source_template.personalization_schema
  ) returning * into new_template;

  insert into public.template_scenes (
    template_id, scene_order, name, video_base_asset_id, duration_seconds,
    trim_start_seconds, trim_end_seconds, customization_types, fixed_text,
    dynamic_text_template, fixed_audio_asset_id, audio_settings,
    overlay_settings, transition_settings, scene_status
  )
  select new_template.id, scene_order, name, video_base_asset_id, duration_seconds,
         trim_start_seconds, trim_end_seconds, customization_types, fixed_text,
         dynamic_text_template, fixed_audio_asset_id, audio_settings,
         overlay_settings, transition_settings, scene_status
  from public.template_scenes where template_id = source_template.id;

  insert into public.template_media_assets (template_id, media_asset_id)
  select new_template.id, media_asset_id from public.template_media_assets
    where template_id = source_template.id
  union
  select new_template.id, id from public.media_assets
    where template_id = source_template.id
  union
  select new_template.id, cover_media_id from public.templates
    where id = new_template.id and cover_media_id is not null
  union
  select new_template.id, demo_media_id from public.templates
    where id = new_template.id and demo_media_id is not null
  union
  select new_template.id, video_base_asset_id from public.template_scenes
    where template_id = new_template.id and video_base_asset_id is not null
  union
  select new_template.id, fixed_audio_asset_id from public.template_scenes
    where template_id = new_template.id and fixed_audio_asset_id is not null
  on conflict do nothing;

  return jsonb_build_object('id', new_template.id, 'slug', new_template.slug, 'version', new_template.version);
end;
$$;

create or replace function public.create_visitor_order(
  p_session_hash text,
  p_idempotency_key text,
  p_product_id uuid,
  p_template_id uuid,
  p_child_name text,
  p_age smallint,
  p_message text,
  p_achievements text,
  p_interests text,
  p_additional_information jsonb,
  p_photo_media_id uuid,
  p_consent_text_version text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  existing_order public.orders%rowtype;
  selected_product public.products%rowtype;
  selected_template public.templates%rowtype;
  created_order public.orders%rowtype;
  created_job public.generation_jobs%rowtype;
  checkout_active boolean;
  generation_active boolean;
  daily_budget_cents numeric;
  monthly_budget_cents numeric;
  daily_spend_cents numeric;
  monthly_spend_cents numeric;
  preview_estimate_usd numeric;
  unpaid_ttl_hours integer;
  visitor_daily_limit integer;
  visitor_daily_orders integer;
begin
  if p_session_hash is null or p_session_hash !~ '^[a-f0-9]{64}$' then raise exception 'invalid_visitor_session'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 200 then
    raise exception 'invalid_idempotency_key';
  end if;
  if p_child_name is null or length(btrim(p_child_name)) not between 1 and 80 then
    raise exception 'invalid_child_name';
  end if;
  if p_age is not null and p_age not between 0 and 18 then raise exception 'invalid_age'; end if;
  if length(coalesce(p_message, '')) > 1000
     or length(coalesce(p_achievements, '')) > 1000
     or length(coalesce(p_interests, '')) > 1000 then
    raise exception 'personalization_text_too_long';
  end if;
  if p_consent_text_version is null or length(p_consent_text_version) not between 1 and 80 then
    raise exception 'parental_consent_required';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_session_hash), 0);

  select * into existing_order
  from public.orders
  where visitor_session_hash = p_session_hash and idempotency_key = p_idempotency_key;
  if found then
    select * into created_job from public.generation_jobs
    where order_id = existing_order.id and job_type = 'preview'
    order by created_at limit 1;
    return jsonb_build_object(
      'order_id', existing_order.id,
      'public_id', existing_order.public_id,
      'job_id', created_job.id,
      'replayed', true
    );
  end if;

  select coalesce((select (value #>> '{}')::boolean from public.app_settings where setting_key = 'checkout_enabled'), false)
  into checkout_active;
  select coalesce((select (value #>> '{}')::boolean from public.app_settings where setting_key = 'generation_enabled'), false)
  into generation_active;
  if not coalesce(generation_active, false) then raise exception 'generation_disabled'; end if;
  if not coalesce(checkout_active, false) then raise exception 'checkout_disabled'; end if;

  perform pg_advisory_xact_lock(hashtext('noel_generation_budget'));
  select coalesce((select (value #>> '{}')::numeric from public.app_settings where setting_key = 'daily_budget_cents'), 0)
  into daily_budget_cents;
  select coalesce((select (value #>> '{}')::numeric from public.app_settings where setting_key = 'monthly_budget_cents'), 0)
  into monthly_budget_cents;
  select coalesce((select (value #>> '{}')::numeric from public.app_settings where setting_key = 'preview_generation_estimate_usd'), 0)
  into preview_estimate_usd;
  select coalesce((select (value #>> '{}')::integer from public.app_settings where setting_key = 'unpaid_output_ttl_hours'), 24)
  into unpaid_ttl_hours;
  select coalesce((select (value #>> '{}')::integer from public.app_settings where setting_key = 'daily_generations_per_visitor'), 3)
  into visitor_daily_limit;
  select count(*) into visitor_daily_orders from public.orders
  where visitor_session_hash = p_session_hash and created_at >= date_trunc('day', now());
  if visitor_daily_orders >= greatest(1, least(visitor_daily_limit, 20)) then
    raise exception 'visitor_daily_generation_limit_reached';
  end if;
  select coalesce(sum(coalesce(actual_cost, estimated_cost)) * 100, 0) into daily_spend_cents
  from public.generation_costs
  where currency = 'USD' and created_at >= date_trunc('day', now());
  select coalesce(sum(coalesce(actual_cost, estimated_cost)) * 100, 0) into monthly_spend_cents
  from public.generation_costs
  where currency = 'USD' and created_at >= date_trunc('month', now());
  if preview_estimate_usd <= 0 or daily_budget_cents <= 0
     or daily_spend_cents + preview_estimate_usd * 100 > daily_budget_cents then
    raise exception 'daily_generation_budget_reached';
  end if;
  if monthly_budget_cents <= 0
     or monthly_spend_cents + preview_estimate_usd * 100 > monthly_budget_cents then
    raise exception 'monthly_generation_budget_reached';
  end if;

  select * into selected_product from public.products
  where id = p_product_id and status = 'published';
  if not found then raise exception 'product_not_available'; end if;
  select * into selected_template from public.templates
  where id = p_template_id and status = 'published' and product_id = p_product_id;
  if not found then raise exception 'template_not_available'; end if;
  if not exists (
    select 1 from public.template_scenes
    where template_id = selected_template.id and scene_status = 'ready' and video_base_asset_id is not null
  ) then
    raise exception 'template_has_no_ready_scenes';
  end if;
  if p_photo_media_id is not null and not exists (
    select 1 from public.media_assets
    where id = p_photo_media_id and category = 'order_photo' and access_level = 'private'
      and owner_session_hash = p_session_hash and order_id is null
  ) then
    raise exception 'invalid_photo_asset';
  end if;

  insert into public.orders (
    visitor_session_hash, idempotency_key, product_id, template_id, template_version,
    amount_cents, production_status, payment_status, expires_at
  ) values (
    p_session_hash, p_idempotency_key, selected_product.id, selected_template.id,
    selected_template.version,
    coalesce(selected_product.promotional_price_cents, selected_product.price_cents),
    'queued', 'pending', now() + make_interval(hours => greatest(1, least(unpaid_ttl_hours, 720)))
  ) returning * into created_order;

  if p_photo_media_id is not null then
    update public.media_assets
    set order_id = created_order.id,
        owner_session_hash = null,
        expires_at = created_order.expires_at
    where id = p_photo_media_id;
  end if;

  insert into public.personalizations (
    order_id, child_name, age, message, achievements, interests,
    additional_information, photo_media_id, consent_confirmed, consent_text_version
  ) values (
    created_order.id, btrim(p_child_name), p_age, coalesce(p_message, ''),
    coalesce(p_achievements, ''), coalesce(p_interests, ''),
    coalesce(p_additional_information, '{}'::jsonb), p_photo_media_id, true,
    p_consent_text_version
  );

  insert into public.generation_costs (
    order_id, service, model, quantity, billing_unit, estimated_cost, currency
  ) values (
    created_order.id, 'generation_reservation', 'preview', 1, 'job', preview_estimate_usd, 'USD'
  );

  insert into public.generation_jobs (
    order_id, job_type, status, current_stage, idempotency_key
  ) values (
    created_order.id, 'preview', 'queued', 'queued', 'preview:' || created_order.public_id
  ) returning * into created_job;

  return jsonb_build_object(
    'order_id', created_order.id,
    'public_id', created_order.public_id,
    'job_id', created_job.id,
    'replayed', false
  );
end;
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;
grant execute on function public.is_admin() to anon;
revoke all on function public.claim_generation_job(text, integer) from public, anon, authenticated;
grant execute on function public.claim_generation_job(text, integer) to service_role;
revoke all on function public.create_visitor_order(text, text, uuid, uuid, text, smallint, text, text, text, jsonb, uuid, text) from public, anon, authenticated;
grant execute on function public.create_visitor_order(text, text, uuid, uuid, text, smallint, text, text, text, jsonb, uuid, text) to service_role;
revoke all on function public.reorder_template_scenes(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.reorder_template_scenes(uuid, uuid[]) to service_role;
revoke all on function public.admin_dashboard_metrics() from public, anon, authenticated;
grant execute on function public.admin_dashboard_metrics() to service_role;
revoke all on function public.duplicate_template_version(uuid) from public, anon, authenticated;
grant execute on function public.duplicate_template_version(uuid) to service_role;

alter table public.profiles enable row level security;
alter table public.media_assets enable row level security;
alter table public.products enable row level security;
alter table public.voices enable row level security;
alter table public.characters enable row level security;
alter table public.character_reference_assets enable row level security;
alter table public.template_media_assets enable row level security;
alter table public.templates enable row level security;
alter table public.template_scenes enable row level security;
alter table public.orders enable row level security;
alter table public.personalizations enable row level security;
alter table public.generation_jobs enable row level security;
alter table public.payments enable row level security;
alter table public.generation_costs enable row level security;
alter table public.app_settings enable row level security;

create policy profiles_read_own_or_admin on public.profiles
  for select to authenticated using (id = (select auth.uid()) or (select public.is_admin()));
create policy products_read_published on public.products
  for select to anon, authenticated using (status = 'published' or (select public.is_admin()));
create policy characters_read_published on public.characters
  for select to anon, authenticated using (status = 'published' or (select public.is_admin()));
create policy templates_read_published on public.templates
  for select to anon, authenticated using (status = 'published' or (select public.is_admin()));
create policy scenes_read_published_templates on public.template_scenes
  for select to anon, authenticated using (
    exists (select 1 from public.templates where id = template_id and status = 'published')
    or (select public.is_admin())
  );
create policy media_assets_read_public on public.media_assets
  for select to anon, authenticated using (access_level = 'public' or (select public.is_admin()));
create policy orders_read_owner_or_admin on public.orders
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy personalizations_read_owner_or_admin on public.personalizations
  for select to authenticated using (
    exists (select 1 from public.orders where id = order_id and user_id = (select auth.uid()))
    or (select public.is_admin())
  );
create policy generation_jobs_read_owner_or_admin on public.generation_jobs
  for select to authenticated using (
    exists (select 1 from public.orders where id = order_id and user_id = (select auth.uid()))
    or (select public.is_admin())
  );
create policy payments_admin_only on public.payments
  for select to authenticated using ((select public.is_admin()));
create policy generation_costs_admin_only on public.generation_costs
  for select to authenticated using ((select public.is_admin()));
create policy voices_admin_only on public.voices
  for select to authenticated using ((select public.is_admin()));
create policy character_reference_assets_admin_only on public.character_reference_assets
  for select to authenticated using ((select public.is_admin()));
create policy template_media_assets_admin_only on public.template_media_assets
  for select to authenticated using ((select public.is_admin()));
create policy app_settings_public_or_admin on public.app_settings
  for select to anon, authenticated using (is_public or (select public.is_admin()));

-- No direct client write policies exist. Writes use authenticated server endpoints.
grant select on public.products, public.characters, public.templates, public.template_scenes, public.media_assets, public.app_settings to anon, authenticated;
grant select on public.profiles, public.voices, public.character_reference_assets, public.orders,
  public.template_media_assets, public.personalizations, public.generation_jobs, public.payments, public.generation_costs to authenticated;
grant all on all tables in schema public to service_role;

insert into public.app_settings (setting_key, value, is_public) values
  ('checkout_enabled', 'false'::jsonb, false),
  ('generation_enabled', 'false'::jsonb, false),
  ('daily_budget_cents', '0'::jsonb, false),
  ('monthly_budget_cents', '0'::jsonb, false),
  ('daily_generations_per_visitor', '3'::jsonb, false),
  ('preview_generation_estimate_usd', '0'::jsonb, false),
  ('preview_ttl_hours', '24'::jsonb, false),
  ('photo_staging_ttl_minutes', '60'::jsonb, false),
  ('unpaid_output_ttl_hours', '24'::jsonb, false),
  ('paid_media_retention_days', '30'::jsonb, false),
  ('maintenance_mode', 'false'::jsonb, true)
on conflict (setting_key) do nothing;

insert into public.products (
  slug, name, short_name, description, category, details, product_type,
  price_cents, status, cover_image_url, personalization_schema
) values
  ('video-papai-noel', 'Vídeo personalizado do Papai Noel', 'Vídeo do Papai Noel',
   'Uma mensagem especial, com o nome e as histórias que fazem seu pequeno brilhar.', 'Vídeo',
   array['Mensagem personalizada com nome e conquistas', 'Roteiro criado para esta experiência', 'Entrega digital após produção'],
   'video', 2490, 'draft', '/images/christmas-ornaments.jpg',
   '{"fields":[{"name":"childName","required":true,"maxLength":80},{"name":"age","required":false},{"name":"achievements","required":false,"maxLength":1000},{"name":"interests","required":false,"maxLength":1000},{"name":"message","required":false,"maxLength":1000}],"requiresPhoto":false}'::jsonb),
  ('foto-com-papai-noel', 'Foto personalizada com o Papai Noel', 'Foto com o Papai Noel',
   'Uma lembrança de Natal feita para guardar — com cenário e detalhes personalizados.', 'Foto',
   array['Composição natalina personalizada', 'Arquivo digital em alta resolução', 'Fotografia enviada pelo responsável'],
   'photo', 990, 'draft', '/images/christmas-greenery.jpg',
   '{"fields":[{"name":"childName","required":true,"maxLength":80}],"requiresPhoto":true}'::jsonb),
  ('papai-noel-em-casa', 'Papai Noel flagrado dentro de casa', 'Papai Noel em casa',
   'A magia de uma visita inesperada, preparada com o cenário da sua casa.', 'Foto',
   array['Cena personalizada para o ambiente', 'Arquivo digital para compartilhar', 'Fotografia do ambiente enviada pelo responsável'],
   'photo', 990, 'draft', '/images/christmas-ornaments.jpg',
   '{"fields":[{"name":"childName","required":true,"maxLength":80}],"requiresPhoto":true}'::jsonb),
  ('video-papai-noel-em-casa', 'Vídeo do Papai Noel dentro de casa', 'Vídeo em casa',
   'Uma visita em vídeo, pensada para o cantinho especial da sua família.', 'Vídeo',
   array['Roteiro com nome e detalhes da criança', 'Cenário baseado na fotografia enviada', 'Entrega digital após produção'],
   'video', 1990, 'draft', '/images/red-ornaments.jpg',
   '{"fields":[{"name":"childName","required":true,"maxLength":80},{"name":"message","required":false,"maxLength":1000}],"requiresPhoto":true}'::jsonb),
  ('carta-do-papai-noel', 'Carta personalizada em PDF', 'Carta do Papai Noel',
   'Uma carta com palavras carinhosas, pronta para imprimir e colocar junto ao presente.', 'Imprimível',
   array['Texto personalizado com nome e conquistas', 'Arquivo PDF para impressão', 'Visual natalino para guardar'],
   'printable', 790, 'draft', '/images/christmas-greenery.jpg',
   '{"fields":[{"name":"childName","required":true,"maxLength":80},{"name":"achievements","required":false,"maxLength":1000}],"requiresPhoto":false}'::jsonb),
  ('certificado-de-bom-comportamento', 'Certificado personalizado', 'Certificado especial',
   'Um certificado delicado para celebrar o esforço e as pequenas grandes conquistas.', 'Imprimível',
   array['Nome personalizado', 'Arquivo PDF para impressão', 'Mensagem positiva e acolhedora'],
   'printable', 490, 'draft', '/images/red-ornaments.jpg',
   '{"fields":[{"name":"childName","required":true,"maxLength":80},{"name":"achievements","required":false,"maxLength":1000}],"requiresPhoto":false}'::jsonb),
  ('combo-natal-magico', 'Combo Natal Mágico', 'Combo Natal Mágico',
   'Vídeo, carta e certificado em uma experiência completa para viver o Natal por mais tempo.', 'Combo',
   array['Vídeo personalizado do Papai Noel', 'Carta natalina em PDF', 'Certificado especial para imprimir'],
   'package', 3990, 'draft', '/images/wrapped-gift.jpg',
   '{"fields":[{"name":"childName","required":true,"maxLength":80},{"name":"age","required":false},{"name":"message","required":false,"maxLength":1000}],"requiresPhoto":false}')
on conflict (slug) do nothing;

insert into public.templates (slug, name, description, category, status, version) values
  ('casa-do-papai-noel', 'Casa do Papai Noel', 'Modelo rascunho. Aguardando vídeos-base e validação das cenas.', 'natal', 'draft', 1),
  ('fabrica-de-brinquedos', 'Fábrica de brinquedos', 'Modelo rascunho. Aguardando vídeos-base e validação das cenas.', 'natal', 'draft', 1),
  ('livro-magico', 'Livro mágico', 'Modelo rascunho. Aguardando vídeos-base e validação das cenas.', 'natal', 'draft', 1),
  ('viagem-de-natal', 'Viagem de Natal', 'Modelo rascunho. Aguardando vídeos-base e validação das cenas.', 'natal', 'draft', 1),
  ('carta-especial', 'Carta especial', 'Modelo rascunho. Aguardando vídeos-base e validação das cenas.', 'natal', 'draft', 1)
on conflict (slug, version) do nothing;

update public.templates
set product_id = (select id from public.products where slug = 'video-papai-noel')
where slug in ('casa-do-papai-noel', 'fabrica-de-brinquedos', 'livro-magico', 'viagem-de-natal', 'carta-especial')
  and version = 1
  and product_id is null;

insert into public.template_scenes (template_id, scene_order, name, duration_seconds, customization_types, scene_status)
select template.id, scene.ordering, 'Cena ' || lpad(scene.ordering::text, 2, '0'), 8,
       array['fixed']::text[], 'draft'
from public.templates as template
cross join generate_series(1, 6) as scene(ordering)
where template.slug = 'casa-do-papai-noel'
  and template.version = 1
  and not exists (
    select 1 from public.template_scenes as existing
    where existing.template_id = template.id and existing.scene_order = scene.ordering
  );
