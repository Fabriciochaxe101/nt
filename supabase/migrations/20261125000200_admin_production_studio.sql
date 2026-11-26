-- Additive editor configuration and named placeholders for the first video template.

alter table public.templates
  add column if not exists render_settings jsonb not null default '{}'::jsonb;

alter table public.template_scenes
  add column if not exists scene_kind text not null default 'standard';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.template_scenes'::regclass
      and conname = 'template_scenes_scene_kind_check'
  ) then
    alter table public.template_scenes
      add constraint template_scenes_scene_kind_check
      check (scene_kind in ('standard', 'fixed_audio', 'personalized_audio', 'photo', 'mixed'));
  end if;
end;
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
    template_id, scene_order, name, scene_kind, video_base_asset_id, duration_seconds,
    trim_start_seconds, trim_end_seconds, customization_types, fixed_text,
    dynamic_text_template, fixed_audio_asset_id, audio_settings,
    overlay_settings, transition_settings, scene_status
  )
  select new_template.id, scene_order, name, scene_kind, video_base_asset_id, duration_seconds,
         trim_start_seconds, trim_end_seconds, customization_types, fixed_text,
         dynamic_text_template, fixed_audio_asset_id, audio_settings,
         overlay_settings, transition_settings, scene_status
  from public.template_scenes where template_id = source_template.id;

  insert into public.template_media_assets (template_id, media_asset_id)
  select new_template.id, media_asset_id from public.template_media_assets where template_id = source_template.id
  union
  select new_template.id, id from public.media_assets where template_id = source_template.id
  union
  select new_template.id, cover_media_id from public.templates where id = new_template.id and cover_media_id is not null
  union
  select new_template.id, demo_media_id from public.templates where id = new_template.id and demo_media_id is not null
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

do $$
declare
  target_template uuid;
begin
  select id into target_template
  from public.templates
  where slug = 'casa-do-papai-noel' and version = 1;

  if target_template is null then return; end if;

  insert into public.template_scenes (
    template_id, scene_order, name, duration_seconds, scene_kind,
    customization_types, audio_settings, scene_status
  )
  values
    (target_template, 1, 'Introdução', 8, 'fixed_audio', array['fixed', 'dynamic_text']::text[],
      '{"audioMode":"fixed","narrationVolume":1,"musicVolume":0.12,"music_asset_id":null}'::jsonb, 'draft'),
    (target_template, 2, 'Livro mágico', 8, 'personalized_audio', array['dynamic_audio', 'dynamic_text']::text[],
      '{"audioMode":"personalized","narrationVolume":1,"musicVolume":0.12,"music_asset_id":null}'::jsonb, 'draft'),
    (target_template, 3, 'Preparação dos presentes', 8, 'personalized_audio', array['dynamic_audio', 'dynamic_text']::text[],
      '{"audioMode":"personalized","narrationVolume":1,"musicVolume":0.12,"music_asset_id":null}'::jsonb, 'draft'),
    (target_template, 4, 'História de Natal', 8, 'fixed_audio', array['fixed', 'dynamic_text']::text[],
      '{"audioMode":"fixed","narrationVolume":1,"musicVolume":0.12,"music_asset_id":null}'::jsonb, 'draft'),
    (target_template, 5, 'Carta especial', 8, 'personalized_audio', array['dynamic_audio', 'dynamic_text']::text[],
      '{"audioMode":"personalized","narrationVolume":1,"musicVolume":0.12,"music_asset_id":null}'::jsonb, 'draft'),
    (target_template, 6, 'Despedida', 8, 'fixed_audio', array['fixed', 'dynamic_text']::text[],
      '{"audioMode":"fixed","narrationVolume":1,"musicVolume":0.12,"music_asset_id":null}'::jsonb, 'draft')
  on conflict (template_id, scene_order) do nothing;

  update public.template_scenes as scene
  set name = case scene.scene_order
        when 1 then 'Introdução'
        when 2 then 'Livro mágico'
        when 3 then 'Preparação dos presentes'
        when 4 then 'História de Natal'
        when 5 then 'Carta especial'
        when 6 then 'Despedida'
      end,
      scene_kind = case when scene.scene_order in (2, 3, 5) then 'personalized_audio' else 'fixed_audio' end,
      customization_types = case
        when scene.scene_order in (2, 3, 5) then array['dynamic_audio', 'dynamic_text']::text[]
        else array['fixed', 'dynamic_text']::text[]
      end,
      audio_settings = jsonb_build_object(
        'audioMode', case when scene.scene_order in (2, 3, 5) then 'personalized' else 'fixed' end,
        'narrationVolume', 1,
        'musicVolume', 0.12,
        'music_asset_id', null
      ) || coalesce(scene.audio_settings, '{}'::jsonb)
  where scene.template_id = target_template
    and scene.scene_order between 1 and 6
    and scene.name = 'Cena ' || lpad(scene.scene_order::text, 2, '0')
    and scene.customization_types = array['fixed']::text[];

  update public.templates
  set personalization_schema = jsonb_set(
        jsonb_set(
          case when jsonb_typeof(personalization_schema) = 'object' then personalization_schema else '{}'::jsonb end,
          '{variables}',
          coalesce(personalization_schema->'variables', jsonb_build_array('nome', 'idade', 'mensagem', 'conquista', 'presente', 'cidade'))
        ),
        '{requiresParentalConsent}',
        coalesce(personalization_schema->'requiresParentalConsent', 'true'::jsonb)
      ),
      render_settings = jsonb_set(
        jsonb_set(
          (jsonb_build_object('aspectRatio', '9:16', 'outputFormat', 'mp4', 'requiredSceneCount', 6) ||
            case when jsonb_typeof(render_settings) = 'object' then render_settings else '{}'::jsonb end),
          '{watermark}',
          jsonb_build_object('enabled', true, 'text', 'PRÉVIA · NOEL MÁGICO', 'position', 'top', 'fontSize', 42) ||
            coalesce(render_settings->'watermark', '{}'::jsonb)
        ),
        '{aspectRatio}',
        coalesce(render_settings->'aspectRatio', '"9:16"'::jsonb)
      )
  where id = target_template;
end;
$$;
