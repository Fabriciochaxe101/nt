alter table public.template_scenes
  add column if not exists narration_template text;

alter table public.store_orders
  add column if not exists generation_id uuid not null default gen_random_uuid(),
  add column if not exists generation_order_id uuid references public.orders(id) on delete set null,
  add column if not exists production_status text not null default 'awaiting_payment',
  add column if not exists production_progress smallint not null default 0,
  add column if not exists production_stage text not null default 'awaiting_payment',
  add column if not exists production_error text,
  add column if not exists final_asset_id uuid references public.media_assets(id) on delete set null;

alter table public.store_orders
  add constraint store_orders_production_status_check
    check (production_status in ('awaiting_payment', 'received', 'preparing', 'awaiting_review', 'completed', 'failed')),
  add constraint store_orders_production_progress_check
    check (production_progress between 0 and 100),
  add constraint store_orders_generation_id_key unique (generation_id);

alter table public.orders
  add column if not exists store_order_id uuid references public.store_orders(id) on delete set null;

create index if not exists store_orders_generation_order_id_idx
  on public.store_orders (generation_order_id) where generation_order_id is not null;

create unique index if not exists orders_store_order_id_idx
  on public.orders (store_order_id) where store_order_id is not null;

insert into public.app_settings (setting_key, value, is_public)
values ('render_worker_heartbeat', '{}'::jsonb, false)
on conflict (setting_key) do nothing;

insert into public.voices (
  name, provider, voice_id, model_id, language, stability, similarity, speed, character_limit, status
)
values ('Begonsi', 'elevenlabs', 'zJ72ys7tsUtDi2rbhNPg', 'eleven_v4', 'pt-BR', 0.5, 0.75, 1, 500, 'active')
on conflict (provider, voice_id, model_id) do update
set name = excluded.name,
    language = excluded.language,
    status = 'active';

insert into public.templates (
  slug, name, description, category, product_id, voice_id, version, status,
  personalization_schema, render_settings
)
select
  'papai-noel-personalizado',
  'Papai Noel Personalizado',
  'Modelo inicial. Envie os vídeos e áudios reais de cada cena antes de publicar.',
  'natal',
  product.id,
  voice.id,
  1,
  'draft',
  '{"variables":["nome","idade","conquista"],"requiresParentalConsent":true}'::jsonb,
  '{"aspectRatio":"9:16","outputFormat":"mp4","requiredSceneCount":4,"watermark":{"enabled":true,"text":"PRÉVIA · NOEL MÁGICO","position":"top","fontSize":42}}'::jsonb
from public.products as product
cross join public.voices as voice
where product.slug = 'video-papai-noel'
  and voice.provider = 'elevenlabs'
  and voice.voice_id = 'zJ72ys7tsUtDi2rbhNPg'
  and voice.model_id = 'eleven_v4'
on conflict (slug, version) do nothing;

insert into public.template_scenes (
  template_id, scene_order, name, scene_kind, duration_seconds, customization_types,
  narration_template, audio_settings, scene_status
)
select template.id, scene.scene_order, scene.name, 'personalized_audio', scene.duration_seconds,
       array['dynamic_audio']::text[], scene.narration_template,
       '{"audioMode":"personalized","narrationSource":"elevenlabs","narrationVolume":1,"originalAudioVolume":1,"musicVolume":0.12,"removeOriginalAudio":false,"audioOffsetSeconds":0,"music_asset_id":null}'::jsonb,
       'draft'
from public.templates as template
cross join (values
  (1, 'Saudação', 10::numeric, 'Ho, ho, ho, {{nome}}! Que alegria falar com você neste Natal.'),
  (2, 'Nome e idade', 10::numeric, 'Eu soube que {{nome}} está crescendo e aprendendo tantas coisas!'),
  (3, 'Conquista da criança', 10::numeric, 'Também ouvi falar de {{conquista}} e fiquei muito orgulhoso de você!'),
  (4, 'Despedida de Natal', 10::numeric, 'Continue espalhando alegria, {{nome}}. Feliz Natal e um abraço carinhoso do Papai Noel!')
) as scene(scene_order, name, duration_seconds, narration_template)
where template.slug = 'papai-noel-personalizado'
  and template.version = 1
  and not exists (select 1 from public.template_scenes where template_id = template.id);

create or replace function public.link_paid_store_video_order()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  selected_product public.products%rowtype;
  selected_template public.templates%rowtype;
  created_order public.orders%rowtype;
  child_age_text text;
begin
  if new.product_slug <> 'video-papai-noel' then return new; end if;

  if new.payment_status <> 'completed' then
    if new.generation_order_id is not null then
      update public.orders
      set payment_status = case new.payment_status
            when 'refunded' then 'refunded'
            when 'failed' then 'failed'
            when 'refused' then 'failed'
            when 'three_ds_failed' then 'failed'
            when 'chargeback' then 'refunded'
            when 'refunding' then 'pending'
            else 'pending'
          end
      where id = new.generation_order_id;
      update public.payments
      set status = case new.payment_status
            when 'refunded' then 'refunded'
            when 'failed' then 'failed'
            when 'refused' then 'failed'
            when 'three_ds_failed' then 'failed'
            when 'chargeback' then 'refunded'
            when 'refunding' then 'pending'
            else 'pending'
          end
      where order_id = new.generation_order_id and provider = 'syncpay';
    end if;
    return new;
  end if;

  select * into selected_product from public.products where slug = new.product_slug;
  if not found then
    update public.store_orders
    set production_status = 'received', production_stage = 'manual_setup_required', production_progress = 5
    where id = new.id;
    return new;
  end if;

  select * into selected_template from public.templates
  where product_id = selected_product.id and status = 'published'
  order by version desc limit 1;

  insert into public.orders (
    store_order_id, visitor_session_hash, idempotency_key, product_id, template_id,
    template_version, amount_cents, production_status, payment_status
  ) values (
    new.id, new.visitor_session_hash, 'checkout-store:' || new.public_id,
    selected_product.id, selected_template.id, selected_template.version,
    new.amount_cents, 'paid', 'paid'
  )
  on conflict (store_order_id) where store_order_id is not null do update
    set payment_status = 'paid'
  returning * into created_order;

  child_age_text := new.personalization->>'age';
  insert into public.personalizations (
    order_id, child_name, age, message, achievements, interests,
    additional_information, consent_confirmed, consent_text_version
  ) values (
    created_order.id,
    coalesce(nullif(left(btrim(new.personalization->>'childName'), 80), ''), 'meu querido'),
    case when child_age_text ~ '^[0-9]{1,2}$' and child_age_text::integer between 0 and 18
      then child_age_text::smallint else null end,
    left(coalesce(new.personalization->>'specialMessage', ''), 1000),
    left(coalesce(new.personalization->>'achievements', ''), 1000),
    left(coalesce(new.personalization->>'interests', ''), 1000),
    jsonb_strip_nulls(jsonb_build_object(
      'pronunciation', new.personalization->>'pronunciation',
      'scenario', new.personalization->>'scenario'
    )),
    true,
    '2026-12-video-v1'
  ) on conflict (order_id) do nothing;

  insert into public.payments (
    order_id, provider, external_id, amount_cents, currency, status, confirmed_at
  ) values (
    created_order.id, 'syncpay', new.syncpay_reference_id::text, new.amount_cents,
    'BRL', 'paid', coalesce(new.last_event_at, now())
  ) on conflict (provider, external_id) do update
    set order_id = excluded.order_id, status = 'paid', confirmed_at = excluded.confirmed_at;

  update public.store_orders
  set generation_order_id = created_order.id,
      production_status = 'received',
      production_progress = 5,
      production_stage = case when selected_template.id is null then 'manual_setup_required' else 'received' end,
      production_error = null
  where id = new.id;

  return new;
end;
$$;

drop trigger if exists link_paid_store_video_order on public.store_orders;
create trigger link_paid_store_video_order
after update of payment_status on public.store_orders
for each row when (old.payment_status is distinct from new.payment_status)
execute function public.link_paid_store_video_order();

create or replace function public.enqueue_store_video_generation(p_store_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  store_order public.store_orders%rowtype;
  target_order public.orders%rowtype;
  selected_template public.templates%rowtype;
  existing_job public.generation_jobs%rowtype;
  created_job public.generation_jobs%rowtype;
  job_sequence integer;
  required_scenes integer;
begin
  select * into store_order from public.store_orders where id = p_store_order_id for update;
  if not found or store_order.payment_status <> 'completed'
     or store_order.product_slug <> 'video-papai-noel' then raise exception 'paid_store_order_required'; end if;
  if store_order.generation_order_id is null then raise exception 'generation_order_unavailable'; end if;

  select * into target_order from public.orders where id = store_order.generation_order_id for update;
  if not found then raise exception 'generation_order_unavailable'; end if;
  select * into existing_job from public.generation_jobs
  where order_id = target_order.id and job_type = 'final'
    and status in ('queued', 'processing', 'retrying', 'completed')
  order by created_at desc limit 1;
  if found then
    return jsonb_build_object('orderId', target_order.public_id, 'jobId', existing_job.id,
      'status', existing_job.status, 'replayed', true);
  end if;

  select * into selected_template from public.templates
  where product_id = target_order.product_id and status = 'published'
  order by version desc limit 1;
  if not found then raise exception 'published_video_template_required'; end if;
  required_scenes := coalesce((selected_template.render_settings->>'requiredSceneCount')::integer, 1);
  if not exists (
    select 1 from public.template_scenes
    where template_id = selected_template.id and scene_status = 'ready'
      and video_base_asset_id is not null
    group by template_id having count(*) >= required_scenes
  ) or exists (
    select 1 from public.template_scenes
    where template_id = selected_template.id
      and (scene_status <> 'ready' or video_base_asset_id is null)
  ) then
    raise exception 'video_template_scenes_not_ready';
  end if;

  update public.orders
  set template_id = selected_template.id, template_version = selected_template.version,
      production_status = 'queued', payment_status = 'paid'
  where id = target_order.id
  returning * into target_order;

  select count(*) + 1 into job_sequence from public.generation_jobs
  where order_id = target_order.id and job_type = 'final';
  insert into public.generation_jobs (
    order_id, job_type, status, current_stage, idempotency_key
  ) values (
    target_order.id, 'final', 'queued', 'queued',
    'final:store:' || store_order.public_id || ':' || job_sequence
  ) returning * into created_job;

  update public.store_orders
  set production_status = 'preparing', production_progress = 5,
      production_stage = 'queued', production_error = null
  where id = store_order.id;

  return jsonb_build_object('orderId', target_order.public_id, 'jobId', created_job.id,
    'status', created_job.status, 'replayed', false);
end;
$$;

revoke all on function public.enqueue_store_video_generation(uuid) from public, anon, authenticated;
grant execute on function public.enqueue_store_video_generation(uuid) to service_role;

create or replace function public.approve_store_video_delivery(p_store_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  store_order public.store_orders%rowtype;
  result_asset public.media_assets%rowtype;
begin
  select * into store_order from public.store_orders where id = p_store_order_id for update;
  if not found or store_order.payment_status <> 'completed'
     or store_order.product_slug <> 'video-papai-noel' or store_order.generation_order_id is null
     or store_order.final_asset_id is null then
    raise exception 'paid_video_result_required';
  end if;

  select * into result_asset from public.media_assets
  where id = store_order.final_asset_id
    and order_id = store_order.generation_order_id
    and category = 'order_final'
    and format = 'mp4'
    and resource_type = 'video'
    and access_level = 'private'
    and (expires_at is null or expires_at > now());
  if not found then raise exception 'private_final_video_required'; end if;

  update public.orders
  set production_status = 'completed', expires_at = result_asset.expires_at
  where id = store_order.generation_order_id;

  update public.store_orders
  set production_status = 'completed',
      production_progress = 100,
      production_stage = 'completed',
      production_error = null
  where id = store_order.id;

  return jsonb_build_object('orderId', store_order.public_id, 'status', 'completed');
end;
$$;

revoke all on function public.approve_store_video_delivery(uuid) from public, anon, authenticated;
grant execute on function public.approve_store_video_delivery(uuid) to service_role;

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
    version, status, personalization_schema, render_settings
  ) values (
    source_template.slug, source_template.name, source_template.description,
    source_template.category, source_template.product_id, source_template.character_id,
    source_template.voice_id, source_template.cover_media_id, source_template.demo_media_id,
    source_template.duration_seconds, source_template.aspect_ratio, source_template.output_format,
    (select coalesce(max(version), 0) + 1 from public.templates where slug = source_template.slug),
    'draft', source_template.personalization_schema, source_template.render_settings
  ) returning * into new_template;

  insert into public.template_scenes (
    template_id, scene_order, name, video_base_asset_id, duration_seconds,
    trim_start_seconds, trim_end_seconds, customization_types, fixed_text,
    dynamic_text_template, narration_template, fixed_audio_asset_id, audio_settings,
    overlay_settings, transition_settings, scene_status, scene_kind
  )
  select new_template.id, scene_order, name, video_base_asset_id, duration_seconds,
         trim_start_seconds, trim_end_seconds, customization_types, fixed_text,
         dynamic_text_template, narration_template, fixed_audio_asset_id, audio_settings,
         overlay_settings, transition_settings, scene_status, scene_kind
  from public.template_scenes where template_id = source_template.id;

  insert into public.template_media_assets (template_id, media_asset_id)
  select new_template.id, media_asset_id from public.template_media_assets
  where template_id = source_template.id
  union
  select new_template.id, id from public.media_assets where template_id = source_template.id
  union
  select new_template.id, source_template.cover_media_id where source_template.cover_media_id is not null
  union
  select new_template.id, source_template.demo_media_id where source_template.demo_media_id is not null
  on conflict do nothing;

  return jsonb_build_object('id', new_template.id, 'slug', new_template.slug,
    'version', new_template.version, 'status', new_template.status);
end;
$$;

revoke all on function public.duplicate_template_version(uuid) from public, anon, authenticated;
grant execute on function public.duplicate_template_version(uuid) to service_role;
