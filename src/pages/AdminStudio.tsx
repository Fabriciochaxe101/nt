import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Check, Eye, Plus, RefreshCw, Save, Upload, X } from 'lucide-react'

type StudioSection = 'orders' | 'characters' | 'voices' | 'media' | 'templates' | 'production' | 'costs' | 'videos'
type JsonObject = Record<string, unknown>
type Product = { id: string; slug: string; name: string; status: string }
type Voice = {
  id: string; name: string; provider: string; voice_id: string; model_id: string; language: string
  stability: number | null; similarity: number | null; speed: number | null; character_limit: number | null
  status: string; apiKeyConfigured?: boolean
}
type Character = {
  id: string; slug: string; name: string; description: string; voice_id: string | null; status: string
  references: { media_asset_id: string }[]; voice: Voice | null
}
type MediaAsset = {
  id: string; category: string; resource_type: string; format: string; access_level: string
  size_bytes: number; width: number | null; height: number | null; duration_seconds: number | null
  template_id: string | null; created_at: string
}
type Scene = {
  id: string; template_id: string; scene_order: number; name: string; scene_kind: string
  video_base_asset_id: string | null; duration_seconds: number; trim_start_seconds: number
  trim_end_seconds: number | null; customization_types: string[]; fixed_text: string | null
  dynamic_text_template: string | null; narration_template: string | null; fixed_audio_asset_id: string | null
  audio_settings: JsonObject; overlay_settings: JsonObject; transition_settings: JsonObject
  scene_status: string
}
type Template = {
  id: string; slug: string; name: string; description: string; category: string; product_id: string | null
  character_id: string | null; voice_id: string | null; version: number; status: string
  personalization_schema: JsonObject; render_settings: JsonObject; scenes: Scene[]
}
type QueueJob = {
  id: string; order_id: string; job_type: string; status: string; progress: number
  current_stage: string; attempts: number; max_attempts: number; error_message: string | null; created_at: string
}
type Order = {
  id: string; public_id: string; product_id: string; template_id: string | null; template_version: number | null
  amount_cents: number; production_status: string; payment_status: string; expires_at: string | null; created_at: string
}
type Cost = {
  id: string; order_id: string; service: string; model: string; quantity: number; billing_unit: string
  estimated_cost: number; actual_cost: number | null; currency: string; created_at: string
}
type CostResponse = { totals: Record<string, number>; items: Cost[] }
type ApiError = { error?: string }
type UploadResponse = { id: string; category: string; access_level: string; resource_type: string; publicUrl?: string }
type PreviewScene = {
  id: string; name: string; sceneKind: string; durationSeconds: number; videoUrl: string
  audioUrl?: string; musicUrl?: string; dynamicTextTemplate: string | null; narrationTemplate?: string | null; fixedText: string | null
  overlaySettings: JsonObject; transitionSettings: JsonObject
}
type Storyboard = { template: { name: string; version: number; renderSettings: JsonObject }; scenes: PreviewScene[] }
type VideoOrder = {
  public_id: string; generation_id: string; generation_order_id: string | null
  product_name: string; amount_cents: number; payment_status: string
  production_status: string; production_progress: number; production_stage: string
  production_error: string | null; final_asset_id: string | null
  personalization: Record<string, string | number | null>; created_at: string
}
type OrderMedia = {
  id: string; category: string; format: string; metadata: JsonObject
  temporaryUrl: string | null; created_at: string
}

const variables = ['nome', 'idade', 'mensagem', 'conquista', 'presente', 'cidade', 'interesse'] as const
const typeOptions = ['fixed', 'dynamic_audio', 'dynamic_text', 'dynamic_photo'] as const
const categoryOptions = [
  ['character_reference', 'Referência de personagem'],
  ['template_cover', 'Capa pública'],
  ['template_scene', 'Vídeo-base privado'],
  ['template_audio', 'Áudio fixo privado'],
  ['template_music', 'Música ambiente privada'],
  ['template_demo', 'Demonstração pública'],
  ['marketing', 'Marketing público'],
] as const

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: init?.body instanceof FormData
      ? init.headers
      : { 'Content-Type': 'application/json', ...init?.headers },
  })
  const text = await response.text()
  let result: T & ApiError = {} as T & ApiError
  if (text) {
    try { result = JSON.parse(text) as T & ApiError } catch { result = {} as T & ApiError }
  }
  if (!response.ok) throw new Error(result.error || `Requisição falhou (${response.status}).`)
  return result
}

async function uploadAdminMedia(file: File, context: Record<string, string | number>) {
  const signature = await api<{
    cloudName: string; apiKey: string; resourceType: string; publicId: string
    signature: string; params: Record<string, string | number | boolean>
  }>('/api/admin/platform/media/sign', { method: 'POST', body: JSON.stringify(context) })
  const form = new FormData()
  form.set('file', file)
  for (const [key, value] of Object.entries(signature.params)) form.set(key, String(value))
  form.set('api_key', signature.apiKey)
  form.set('signature', signature.signature)
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(signature.cloudName)}/${signature.resourceType}/upload`, {
    method: 'POST', body: form,
  })
  const uploaded = await response.json() as { public_id?: string; error?: { message?: string } }
  if (!response.ok || !uploaded.public_id) throw new Error(uploaded.error?.message ?? 'Upload no armazenamento não foi concluído.')
  return api<UploadResponse>('/api/admin/platform/media/complete', {
    method: 'POST', body: JSON.stringify({ ...context, publicId: uploaded.public_id }),
  })
}

function useRemote<T>(path: string) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const result = await api<T>(path)
      setData(result)
      setError('')
      return result
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Não foi possível carregar dados.')
      return null
    } finally {
      setLoading(false)
    }
  }, [path])
  useEffect(() => {
    let active = true
    api<T>(path)
      .then((result) => { if (active) { setData(result); setError('') } })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Não foi possível carregar dados.')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [path])
  return { data, loading, error, refresh }
}

function useAction(refreshers: Array<() => Promise<unknown>>) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const run = async (work: () => Promise<unknown>, success: string) => {
    setBusy(true)
    setNotice('')
    setError('')
    try {
      await work()
      setNotice(success)
      await Promise.all(refreshers.map((refresh) => refresh()))
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Ação não concluída.')
    } finally {
      setBusy(false)
    }
  }
  return { busy, notice, error, run }
}

function PanelFrame({ title, description, children, refresh }: {
  title: string; description: string; children: ReactNode; refresh?: () => void
}) {
  return <section className="admin-content"><div className="admin-section-heading"><div><span className="eyebrow">ESTÚDIO ADMINISTRATIVO</span><h2>{title}</h2><p>{description}</p></div>{refresh && <button className="studio-secondary" type="button" onClick={refresh}><RefreshCw size={15} /> Atualizar</button>}</div>{children}</section>
}

function Feedback({ notice, error }: { notice: string; error: string }) {
  return <>{notice && <div className="studio-feedback success" role="status">{notice}</div>}{error && <div className="studio-feedback error" role="alert">{error}</div>}</>
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="studio-field"><span>{label}</span>{children}</label>
}

function CharactersPanel() {
  const characters = useRemote<Character[]>('/api/admin/platform/characters')
  const voices = useRemote<Voice[]>('/api/admin/platform/voices')
  const action = useAction([characters.refresh, voices.refresh])
  const [selectedId, setSelectedId] = useState('')
  const selected = characters.data?.find((character) => character.id === selectedId)
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const target = event.currentTarget
    const form = new FormData(target)
    await action.run(() => api('/api/admin/platform/characters', {
      method: 'POST', body: JSON.stringify({ slug: form.get('slug'), name: form.get('name'), description: form.get('description'), voiceId: form.get('voiceId') || null }),
    }), 'Personagem criado como rascunho.')
    target.reset()
  }
  const update = (character: Character, fields: JsonObject) => action.run(() => api(`/api/admin/platform/characters/${character.id}`, {
    method: 'PATCH', body: JSON.stringify(fields),
  }), 'Personagem atualizado.')
  const uploadReference = async (file: File) => {
    if (!selected) return
    const form = new FormData()
    form.set('file', file)
    form.set('category', 'character_reference')
    form.set('characterId', selected.id)
    await action.run(() => api<UploadResponse>('/api/admin/platform/media', { method: 'POST', body: form }), 'Referência privada enviada e associada.')
  }
  return <PanelFrame title="Personagens" description="Cadastre o personagem, associe voz ativa e envie referências privadas.">
    <Feedback notice={action.notice} error={characters.error || voices.error || action.error} />
    <div className="studio-grid two">
      <form className="studio-card studio-form" onSubmit={create}>
        <h3><Plus size={17} /> Novo personagem</h3>
        <Field label="Slug"><input name="slug" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="papai-noel" /></Field>
        <Field label="Nome"><input name="name" required maxLength={120} placeholder="Papai Noel" /></Field>
        <Field label="Descrição"><textarea name="description" maxLength={2000} rows={3} /></Field>
        <Field label="Voz oficial"><select name="voiceId"><option value="">Sem voz associada</option>{(voices.data ?? []).map((voice) => <option key={voice.id} value={voice.id}>{voice.name} · {voice.status}</option>)}</select></Field>
        <button className="button button-green" disabled={action.busy || voices.loading}>Criar rascunho</button>
      </form>
      <div className="studio-card">
        <h3>Personagens cadastrados</h3>
        {characters.loading ? <p>Carregando…</p> : <div className="studio-list">{(characters.data ?? []).map((character) => <button key={character.id} type="button" className={selectedId === character.id ? 'studio-list-row selected' : 'studio-list-row'} onClick={() => setSelectedId(character.id)}><span><b>{character.name}</b><small>{character.slug} · {character.status}</small></span><span>{character.references?.length ?? 0} refs</span></button>)}</div>}
      </div>
    </div>
    {selected && <div className="studio-card studio-detail">
      <div className="studio-row"><div><h3>{selected.name}</h3><p>{selected.voice?.name ?? 'Sem voz associada'} · {selected.references?.length ?? 0} referências privadas</p></div>
        {selected.status !== 'published' && <button className="studio-secondary" disabled={action.busy} onClick={() => void update(selected, { status: 'published' })}>Publicar personagem</button>}
      </div>
      <div className="studio-inline-form"><Field label="Voz"><select value={selected.voice_id ?? ''} onChange={(event) => void update(selected, { voiceId: event.target.value || null })}><option value="">Sem voz</option>{(voices.data ?? []).map((voice) => <option key={voice.id} value={voice.id}>{voice.name} · {voice.status}</option>)}</select></Field><Field label="Referência visual privada"><input type="file" accept="image/jpeg,image/png,image/webp" disabled={action.busy || selected.status === 'published'} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void uploadReference(file) }} /></Field></div>
    </div>}
  </PanelFrame>
}

function VoicesPanel() {
  const voices = useRemote<Voice[]>('/api/admin/platform/voices')
  const action = useAction([voices.refresh])
  const [apiKeyConfigured, setApiKeyConfigured] = useState<boolean | null>(null)
  useEffect(() => { void api<{ elevenlabsCredentials: boolean }>('/api/admin/platform/status').then((status) => setApiKeyConfigured(status.elevenlabsCredentials)).catch(() => setApiKeyConfigured(false)) }, [])
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const target = event.currentTarget
    const form = new FormData(target)
    const number = (name: string) => Number(form.get(name))
    await action.run(() => api('/api/admin/platform/voices', {
      method: 'POST', body: JSON.stringify({
        name: form.get('name'), voiceId: form.get('voiceId'), modelId: form.get('modelId'), language: form.get('language'),
        stability: number('stability'), similarity: number('similarity'), speed: number('speed'), characterLimit: number('characterLimit'),
      }),
    }), 'Configuração de voz salva como rascunho. Nenhuma geração foi chamada.')
    target.reset()
  }
  const updateStatus = (voice: Voice, status: string) => action.run(() => api(`/api/admin/platform/voices/${voice.id}`, {
    method: 'PATCH', body: JSON.stringify({ status }),
  }), 'Status da voz atualizado; geração paga segue desativada.')
  return <PanelFrame title="Voz oficial do personagem" description="Configure Voice ID, modelo, idioma e parâmetros. Esta tela nunca chama ElevenLabs.">
    <Feedback notice={action.notice} error={voices.error || action.error} />
    <div className="studio-info">ELEVENLABS_API_KEY: {apiKeyConfigured ? 'configurada no servidor' : 'ausente'} · ELEVENLABS_ENABLED=false · PAID_GENERATION_AUTHORIZED=false</div>
    <div className="studio-grid two">
      <form className="studio-card studio-form" onSubmit={create}>
        <h3>Adicionar configuração</h3>
        <Field label="Nome interno"><input name="name" required maxLength={120} placeholder="Voz oficial Noel" /></Field>
        <Field label="Voice ID"><input name="voiceId" required maxLength={120} /></Field>
        <Field label="Modelo"><input name="modelId" required maxLength={120} defaultValue="eleven_multilingual_v2" /></Field>
        <Field label="Idioma"><input name="language" required maxLength={24} defaultValue="pt-BR" /></Field>
        <div className="studio-inline-form three">
          <Field label="Stability"><input name="stability" type="number" min="0" max="1" step="0.01" defaultValue="0.5" /></Field>
          <Field label="Similarity"><input name="similarity" type="number" min="0" max="1" step="0.01" defaultValue="0.75" /></Field>
          <Field label="Speed"><input name="speed" type="number" min="0.5" max="2" step="0.01" defaultValue="1" /></Field>
        </div>
        <Field label="Limite de caracteres"><input name="characterLimit" type="number" min="1" max="5000" defaultValue="500" /></Field>
        <button className="button button-green" disabled={action.busy}>Salvar sem gerar áudio</button>
      </form>
      <div className="studio-card">
        <h3>Vozes cadastradas</h3>
        {voices.loading ? <p>Carregando…</p> : <div className="studio-list">{(voices.data ?? []).map((voice) => <article className="studio-list-row" key={voice.id}><span><b>{voice.name}</b><small>{voice.provider} · {voice.voice_id} · {voice.model_id} · {voice.language}</small><small>Stability {voice.stability ?? '—'} · Similarity {voice.similarity ?? '—'} · Speed {voice.speed ?? '—'} · {voice.character_limit ?? '—'} caracteres</small></span><select aria-label={`Status de ${voice.name}`} value={voice.status} disabled={action.busy} onChange={(event) => void updateStatus(voice, event.target.value)}><option value="draft">Rascunho</option><option value="active">Ativa</option><option value="disabled">Desativada</option></select></article>)}</div>}
      </div>
    </div>
  </PanelFrame>
}

function MediaPanel() {
  const assets = useRemote<MediaAsset[]>('/api/admin/platform/media')
  const templates = useRemote<Template[]>('/api/admin/platform/templates')
  const characters = useRemote<Character[]>('/api/admin/platform/characters')
  const action = useAction([assets.refresh, templates.refresh, characters.refresh])
  const [category, setCategory] = useState<string>('template_scene')
  const [templateId, setTemplateId] = useState('')
  const [characterId, setCharacterId] = useState('')
  const [preview, setPreview] = useState<{ url: string; type: string } | null>(null)
  const selectedTemplate = templates.data?.find((template) => template.id === templateId)
  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const target = event.currentTarget
    const form = new FormData(target)
    const file = form.get('file')
    if (!(file instanceof File) || !file.size) return
    const context: Record<string, string | number> = { category }
    if (category.startsWith('template_') && category !== 'marketing') {
      if (!selectedTemplate) throw new Error('Selecione um modelo rascunho.')
      context.templateId = selectedTemplate.id
      context.version = selectedTemplate.version
    }
    if (category === 'character_reference') {
      if (!characterId) throw new Error('Selecione um personagem rascunho.')
      context.characterId = characterId
    }
    await action.run(() => uploadAdminMedia(file, context), 'Arquivo enviado com política de acesso da categoria.')
    target.reset()
  }
  const showPreview = async (asset: MediaAsset) => {
    try {
      const result = await api<{ url?: string; temporaryUrl?: string }>(`/api/admin/platform/media/${asset.id}`)
      const url = result.temporaryUrl || result.url
      if (!url) throw new Error('URL de prévia indisponível.')
      setPreview({ url, type: asset.resource_type })
    } catch (previewError) {
      action.run(async () => { throw previewError }, '')
    }
  }
  return <PanelFrame title="Biblioteca de mídia" description="Uploads validados por assinatura de arquivo; cenas, referências e arquivos de pedido permanecem privados." refresh={() => void assets.refresh()}>
    <Feedback notice={action.notice} error={assets.error || templates.error || characters.error || action.error} />
    <form className="studio-card studio-upload" onSubmit={(event) => { void upload(event).catch((uploadError) => action.run(async () => { throw uploadError }, '')) }}>
      <Field label="Categoria"><select value={category} onChange={(event) => setCategory(event.target.value)}>{categoryOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      {category.startsWith('template_') && category !== 'marketing' && <Field label="Modelo rascunho"><select value={templateId} onChange={(event) => setTemplateId(event.target.value)}><option value="">Selecione</option>{(templates.data ?? []).filter((template) => template.status !== 'published').map((template) => <option key={template.id} value={template.id}>{template.name} · v{template.version}</option>)}</select></Field>}
      {category === 'character_reference' && <Field label="Personagem rascunho"><select value={characterId} onChange={(event) => setCharacterId(event.target.value)}><option value="">Selecione</option>{(characters.data ?? []).filter((character) => character.status !== 'published').map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}</select></Field>}
      <Field label="Arquivo"><input name="file" type="file" required accept={category.includes('audio') || category.includes('music') ? 'audio/mpeg,audio/mp4,audio/wav,audio/ogg' : category === 'template_scene' || category === 'template_demo' ? 'video/mp4,video/quicktime,video/webm' : 'image/jpeg,image/png,image/webp,video/mp4'} /></Field>
      <button className="button button-green" disabled={action.busy}><Upload size={15} /> Enviar arquivo</button>
    </form>
    {preview && <div className="studio-preview"><button className="studio-close" onClick={() => setPreview(null)} aria-label="Fechar prévia"><X size={17} /></button>{preview.type === 'video' ? <video src={preview.url} controls playsInline /> : preview.type === 'image' ? <img src={preview.url} alt="Prévia privada da mídia" /> : <audio src={preview.url} controls />}</div>}
    <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Categoria</th><th>Tipo</th><th>Acesso</th><th>Duração / tamanho</th><th>Prévia</th></tr></thead><tbody>{(assets.data ?? []).map((asset) => <tr key={asset.id}><td>{asset.category}<small>{asset.id}</small></td><td>{asset.resource_type} · {asset.format}</td><td>{asset.access_level}</td><td>{asset.duration_seconds ? `${asset.duration_seconds.toFixed(1)} s` : `${Math.round(asset.size_bytes / 1024)} KB`}</td><td><button className="studio-secondary" onClick={() => void showPreview(asset)}><Eye size={14} /> Abrir</button></td></tr>)}</tbody></table></div>
  </PanelFrame>
}

const defaultSchema: JsonObject = {
  fields: [{ name: 'childName', required: true, maxLength: 80 }, { name: 'age', required: false }],
  variables: ['nome', 'idade', 'mensagem', 'conquista', 'presente', 'cidade', 'interesse'],
  requiresParentalConsent: true,
}
const defaultRenderSettings: JsonObject = {
  aspectRatio: '9:16', outputFormat: 'mp4', requiredSceneCount: 1,
  watermark: { enabled: true, text: 'PRÉVIA · NOEL MÁGICO', position: 'top', fontSize: 42 },
}

function TemplatesPanel() {
  const templates = useRemote<Template[]>('/api/admin/platform/templates')
  const products = useRemote<Product[]>('/api/admin/platform/products')
  const characters = useRemote<Character[]>('/api/admin/platform/characters')
  const voices = useRemote<Voice[]>('/api/admin/platform/voices')
  const refreshers = [templates.refresh, products.refresh, characters.refresh, voices.refresh]
  const action = useAction(refreshers)
  const [selectedId, setSelectedId] = useState('')
  const [sceneId, setSceneId] = useState('')
  const [drafts, setDrafts] = useState<Record<string, {
    name: string; description: string; productId: string; characterId: string; voiceId: string
    renderSettings: JsonObject; personalizationSchema: JsonObject
  }>>({})
  const [storyboard, setStoryboard] = useState<Storyboard | null>(null)
  const template = templates.data?.find((item) => item.id === selectedId) ?? templates.data?.[0]
  const initialDraft = template ? {
    name: template.name,
    description: template.description,
    productId: template.product_id ?? '',
    characterId: template.character_id ?? '',
    voiceId: template.voice_id ?? '',
    renderSettings: template.render_settings ?? defaultRenderSettings,
    personalizationSchema: template.personalization_schema ?? defaultSchema,
  } : null
  const draft = template ? drafts[template.id] ?? initialDraft : null
  const scenes = [...(template?.scenes ?? [])].sort((a, b) => a.scene_order - b.scene_order)
  const scene = scenes.find((item) => item.id === sceneId) ?? scenes[0]
  const disabled = !template || template.status === 'published'
  const updateDraft = (fields: Partial<NonNullable<typeof draft>>) => {
    if (!template || !draft) return
    setDrafts((current) => ({ ...current, [template.id]: { ...draft, ...fields } }))
  }

  const createTemplate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const target = event.currentTarget
    const form = new FormData(target)
    const created = await api<Template>('/api/admin/platform/templates', {
      method: 'POST', body: JSON.stringify({
        slug: form.get('slug'), name: form.get('name'), description: form.get('description'), category: 'natal',
        productId: form.get('productId') || null, renderSettings: defaultRenderSettings, personalizationSchema: defaultSchema,
      }),
    })
    await action.run(async () => { await Promise.all(refreshers.map((refresh) => refresh())); setSelectedId(created.id) }, 'Modelo rascunho criado.')
    target.reset()
  }
  const saveTemplate = () => action.run(() => api(`/api/admin/platform/templates/${template?.id}`, {
    method: 'PATCH', body: JSON.stringify({ name: draft?.name, description: draft?.description, productId: draft?.productId || null, characterId: draft?.characterId || null, voiceId: draft?.voiceId || null, renderSettings: draft?.renderSettings, personalizationSchema: draft?.personalizationSchema }),
  }), 'Configuração do modelo salva.')
  const duplicateTemplate = () => action.run(async () => {
    const duplicate = await api<{ id: string }>(`/api/admin/platform/templates/${template?.id}/duplicate`, { method: 'POST', body: '{}' })
    await Promise.all(refreshers.map((refresh) => refresh()))
    setSelectedId(duplicate.id)
  }, 'Nova versão rascunho criada.')
  const addScene = () => action.run(async () => {
    const created = await api<Scene>(`/api/admin/platform/templates/${template?.id}/scenes`, {
      method: 'POST', body: JSON.stringify({ name: 'Nova cena', durationSeconds: 8, sceneKind: 'standard', customizationTypes: ['fixed'] }),
    })
    await Promise.all(refreshers.map((refresh) => refresh()))
    setSceneId(created.id)
  }, 'Espaço de cena criado como rascunho.')
  const removeScene = () => scene && action.run(() => api(`/api/admin/platform/scenes/${scene.id}`, { method: 'DELETE' }), 'Cena removida.')
  const moveScene = (direction: -1 | 1) => {
    if (!scene) return
    const index = scenes.findIndex((item) => item.id === scene.id)
    const target = index + direction
    if (target < 0 || target >= scenes.length) return
    const reordered = [...scenes]
    ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
    void action.run(() => api(`/api/admin/platform/templates/${template?.id}/reorder-scenes`, {
      method: 'POST', body: JSON.stringify({ sceneIds: reordered.map((item) => item.id) }),
    }), 'Ordem das cenas alterada.')
  }
  const openStoryboard = async () => {
    if (!template) return
    await action.run(async () => setStoryboard(await api<Storyboard>(`/api/admin/platform/templates/${template.id}/preview`)), 'Prévia em sequência carregada.')
  }
  const publish = () => template && action.run(() => api(`/api/admin/platform/templates/${template.id}/publish`, { method: 'POST', body: '{}' }), 'Modelo publicado após validação do servidor.')
  const toggleTemplateStatus = () => template && action.run(() => api(`/api/admin/platform/templates/${template.id}`, {
    method: 'PATCH', body: JSON.stringify({ status: template.status === 'published' ? 'disabled' : 'draft' }),
  }), template.status === 'published' ? 'Modelo desativado.' : 'Modelo reativado como rascunho.')

  const toggleVariable = (variable: string) => {
    const personalizationSchema = draft?.personalizationSchema ?? defaultSchema
    const current = Array.isArray(personalizationSchema.variables) ? personalizationSchema.variables as string[] : []
    const next = current.includes(variable) ? current.filter((item) => item !== variable) : [...current, variable]
    updateDraft({ personalizationSchema: { ...personalizationSchema, variables: next } })
  }

  return <PanelFrame title="Modelos de vídeo e editor de cenas" description="Crie e configure modelos no painel. Vídeos-base são enviados manualmente; modelos incompletos não podem ser publicados." refresh={() => void templates.refresh()}>
    <Feedback notice={action.notice} error={templates.error || products.error || characters.error || voices.error || action.error} />
    <div className="studio-grid two">
      <form className="studio-card studio-form" onSubmit={(event) => { void createTemplate(event).catch((createError) => action.run(async () => { throw createError }, '')) }}>
        <h3><Plus size={17} /> Criar modelo rascunho</h3>
        <Field label="Slug"><input name="slug" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="nova-casa-natal" /></Field>
        <Field label="Nome"><input name="name" required maxLength={160} placeholder="Novo modelo de Natal" /></Field>
        <Field label="Descrição"><textarea name="description" rows={2} maxLength={2000} /></Field>
        <Field label="Produto"><select name="productId"><option value="">Sem produto</option>{(products.data ?? []).map((product) => <option key={product.id} value={product.id}>{product.name} · {product.status}</option>)}</select></Field>
        <button className="button button-green" disabled={action.busy}>Criar rascunho</button>
      </form>
       <div className="studio-card"><h3>Modelos e versões</h3><div className="studio-list">{(templates.data ?? []).map((item) => <button className={item.id === template?.id ? 'studio-list-row selected' : 'studio-list-row'} type="button" key={item.id} onClick={() => { setSelectedId(item.id); setStoryboard(null) }}><span><b>{item.name}</b><small>{item.slug} · v{item.version} · {item.status}</small></span><span>{item.scenes?.length ?? 0} cenas</span></button>)}</div></div>
    </div>
    {template && <>
      <div className="studio-card studio-detail">
        <div className="studio-row"><div><h3>{template.name} · v{template.version}</h3><p>{template.status === 'published' ? 'Versão publicada; duplique para editar.' : template.status === 'disabled' ? 'Modelo desativado; reative como rascunho para publicar novamente.' : 'Edição segura em rascunho.'}</p></div><div className="studio-actions"><button className="studio-secondary" disabled={action.busy} onClick={() => void duplicateTemplate()}><CopyIcon /> Duplicar versão</button><button className="studio-secondary" disabled={disabled || action.busy} onClick={() => void publish()}>Validar e publicar</button><button className="studio-secondary" disabled={action.busy} onClick={() => void toggleTemplateStatus()}>{template.status === 'published' ? 'Desativar modelo' : 'Reativar como rascunho'}</button></div></div>
        <div className="studio-inline-form three">
          <Field label="Nome"><input value={draft?.name ?? ''} disabled={disabled} onChange={(event) => updateDraft({ name: event.target.value })} /></Field>
          <Field label="Descrição"><input value={draft?.description ?? ''} disabled={disabled} maxLength={2000} onChange={(event) => updateDraft({ description: event.target.value })} /></Field>
          <Field label="Produto"><select value={draft?.productId ?? ''} disabled={disabled} onChange={(event) => updateDraft({ productId: event.target.value })}><option value="">Sem produto</option>{(products.data ?? []).map((product) => <option key={product.id} value={product.id}>{product.name} · {product.status}</option>)}</select></Field>
          <Field label="Personagem"><select value={draft?.characterId ?? ''} disabled={disabled} onChange={(event) => updateDraft({ characterId: event.target.value })}><option value="">Sem personagem</option>{(characters.data ?? []).map((character) => <option key={character.id} value={character.id}>{character.name} · {character.status}</option>)}</select></Field>
          <Field label="Voz"><select value={draft?.voiceId ?? ''} disabled={disabled} onChange={(event) => updateDraft({ voiceId: event.target.value })}><option value="">Usar voz do personagem</option>{(voices.data ?? []).map((voice) => <option key={voice.id} value={voice.id}>{voice.name} · {voice.status}</option>)}</select></Field>
          <Field label="Proporção"><select disabled={disabled} value={String(draft?.renderSettings.aspectRatio ?? '9:16')} onChange={(event) => updateDraft({ renderSettings: { ...draft!.renderSettings, aspectRatio: event.target.value } })}><option>9:16</option><option>16:9</option><option>1:1</option></select></Field>
          <button className="studio-secondary" disabled={disabled || action.busy} onClick={() => void saveTemplate()}><Save size={14} /> Salvar configuração</button>
        </div>
        <div className="studio-subsection"><h4>Variáveis de personalização</h4><div className="studio-checks">{variables.map((variable) => <label key={variable}><input type="checkbox" checked={(draft?.personalizationSchema.variables as string[] | undefined)?.includes(variable) ?? false} disabled={disabled} onChange={() => toggleVariable(variable)} /> <code>{`{{${variable}}}`}</code></label>)}</div></div>
        <div className="studio-inline-form four">
          <Field label="Mínimo de cenas para publicar"><input type="number" min="1" max="100" value={Number(draft?.renderSettings.requiredSceneCount ?? 1)} disabled={disabled} onChange={(event) => updateDraft({ renderSettings: { ...draft!.renderSettings, requiredSceneCount: Number(event.target.value) } })} /></Field>
          <Field label="Marca-d’água da prévia"><input value={String(((draft?.renderSettings.watermark ?? {}) as JsonObject).text ?? '')} disabled={disabled} maxLength={120} onChange={(event) => updateDraft({ renderSettings: { ...draft!.renderSettings, watermark: { ...(draft!.renderSettings.watermark as JsonObject ?? {}), text: event.target.value } } })} /></Field>
          <Field label="Posição"><select value={String(((draft?.renderSettings.watermark ?? {}) as JsonObject).position ?? 'top')} disabled={disabled} onChange={(event) => updateDraft({ renderSettings: { ...draft!.renderSettings, watermark: { ...(draft!.renderSettings.watermark as JsonObject ?? {}), position: event.target.value } } })}><option value="top">Topo</option><option value="center">Centro</option><option value="bottom">Base</option></select></Field>
          <Field label="Tamanho"><input type="number" min="20" max="120" value={Number(((draft?.renderSettings.watermark ?? {}) as JsonObject).fontSize ?? 42)} disabled={disabled} onChange={(event) => updateDraft({ renderSettings: { ...draft!.renderSettings, watermark: { ...(draft!.renderSettings.watermark as JsonObject ?? {}), fontSize: Number(event.target.value) } } })} /></Field>
          <label className="studio-check"><input type="checkbox" checked={((draft?.renderSettings.watermark ?? {}) as JsonObject).enabled !== false} disabled={disabled} onChange={(event) => updateDraft({ renderSettings: { ...draft!.renderSettings, watermark: { ...(draft!.renderSettings.watermark as JsonObject ?? {}), enabled: event.target.checked } } })} /> Marca-d’água ativa</label>
        </div>
      </div>
      <div className="studio-card studio-detail">
        <div className="studio-row"><div><h3>Editor de cenas</h3><p>{scenes.length} cenas · {scenes.reduce((sum, item) => sum + Number(item.duration_seconds), 0)} s totais</p></div><div className="studio-actions"><button className="studio-secondary" disabled={disabled || action.busy} onClick={() => void addScene()}><Plus size={14} /> Adicionar cena</button><button className="studio-secondary" disabled={action.busy} onClick={() => void openStoryboard()}><Eye size={14} /> Prévia completa</button></div></div>
        <div className="studio-scene-layout"><div className="studio-list">{scenes.map((item, index) => <div className={item.id === scene?.id ? 'studio-scene-row selected' : 'studio-scene-row'} key={item.id}><button type="button" onClick={() => setSceneId(item.id)}><b>{index + 1}. {item.name}</b><small>{item.duration_seconds}s · {item.scene_kind} · {item.scene_status}</small></button><div><button aria-label="Mover cena para cima" disabled={disabled || index === 0 || action.busy} onClick={() => moveScene(-1)}><ArrowUp size={14} /></button><button aria-label="Mover cena para baixo" disabled={disabled || index === scenes.length - 1 || action.busy} onClick={() => moveScene(1)}><ArrowDown size={14} /></button></div></div>)}</div>
          {scene ? <SceneEditor key={scene.id} template={template} scene={scene} disabled={disabled} busy={action.busy} onSaved={action.run} refresh={templates.refresh} onDeleted={removeScene} /> : <p>Crie uma cena para começar.</p>}
        </div>
      </div>
    </>}
    {storyboard && <SequencePreview storyboard={storyboard} onClose={() => setStoryboard(null)} />}
  </PanelFrame>
}

function CopyIcon() { return <span aria-hidden="true">⧉</span> }

function SceneEditor({ template, scene, disabled, busy, onSaved, refresh, onDeleted }: {
  template: Template; scene: Scene; disabled: boolean; busy: boolean
  onSaved: (work: () => Promise<unknown>, success: string) => Promise<void>
  refresh: () => Promise<unknown>; onDeleted: () => void
}) {
  const [name, setName] = useState(scene.name)
  const [duration, setDuration] = useState(Number(scene.duration_seconds))
  const [kind, setKind] = useState(scene.scene_kind || 'standard')
  const [types, setTypes] = useState(scene.customization_types ?? ['fixed'])
  const [videoId, setVideoId] = useState(scene.video_base_asset_id ?? '')
  const [audioId, setAudioId] = useState(scene.fixed_audio_asset_id ?? '')
  const [musicId, setMusicId] = useState(String(scene.audio_settings?.music_asset_id ?? ''))
  const [fixedText, setFixedText] = useState(scene.fixed_text ?? '')
  const [dynamicText, setDynamicText] = useState(scene.dynamic_text_template ?? '')
  const [narrationTemplate, setNarrationTemplate] = useState(scene.narration_template ?? '')
  const [audioSettings, setAudioSettings] = useState<JsonObject>(scene.audio_settings ?? {})
  const [overlaySettings, setOverlaySettings] = useState<JsonObject>(scene.overlay_settings ?? {})
  const [transitionSettings, setTransitionSettings] = useState<JsonObject>(scene.transition_settings ?? {})
  const [previewUrl, setPreviewUrl] = useState('')
  const [localError, setLocalError] = useState('')

  const save = async (next: { videoBaseAssetId?: string; fixedAudioAssetId?: string; musicId?: string; audioSettings?: JsonObject } = {}) => {
    const selectedVideo = next.videoBaseAssetId ?? videoId
    const selectedAudio = next.fixedAudioAssetId ?? audioId
    const selectedMusic = next.musicId ?? musicId
    const audio = { ...(next.audioSettings ?? audioSettings), audioMode: kind === 'personalized_audio' ? 'personalized' : 'fixed', music_asset_id: selectedMusic || null }
    await onSaved(() => api(`/api/admin/platform/scenes/${scene.id}`, {
      method: 'PATCH', body: JSON.stringify({
        name, durationSeconds: duration, sceneKind: kind, customizationTypes: types,
        videoBaseAssetId: selectedVideo || null, fixedAudioAssetId: selectedAudio || null,
        fixedText: fixedText || null, dynamicTextTemplate: dynamicText || null,
        narrationTemplate: narrationTemplate || null,
        audioSettings: audio, overlaySettings, transitionSettings,
        sceneStatus: selectedVideo ? 'ready' : 'draft',
      }),
    }), 'Cena salva.')
    await refresh()
  }
  const uploadAsset = async (file: File, category: 'template_scene' | 'template_audio' | 'template_music') => {
    setLocalError('')
    try {
      const asset = await uploadAdminMedia(file, { category, templateId: template.id, version: template.version })
      if (category === 'template_scene') { setVideoId(asset.id); await save({ videoBaseAssetId: asset.id }) }
      else if (category === 'template_audio') {
        setAudioId(asset.id)
        const nextAudio = kind === 'personalized_audio' ? { ...audioSettings, narrationSource: 'uploaded' } : audioSettings
        setAudioSettings(nextAudio)
        await save({ fixedAudioAssetId: asset.id, audioSettings: nextAudio })
      }
      else { setMusicId(asset.id); await save({ musicId: asset.id }) }
    } catch (uploadError) {
      setLocalError(uploadError instanceof Error ? uploadError.message : 'Upload não concluído.')
    }
  }
  const preview = async () => {
    if (!videoId) return
    try {
      const response = await api<{ temporaryUrl?: string; url?: string }>(`/api/admin/platform/media/${videoId}`)
      setPreviewUrl(response.temporaryUrl || response.url || '')
    } catch (previewError) {
      setLocalError(previewError instanceof Error ? previewError.message : 'Prévia indisponível.')
    }
  }
  const toggleType = (type: string) => setTypes((current) => current.includes(type) ? current.filter((item) => item !== type) : [...current, type])
  const overlay = overlaySettings
  const audio = audioSettings
  const transition = transitionSettings
  const photo = (overlay.photo as JsonObject | undefined) ?? {}

  return <article className="studio-scene-editor">
    <div className="studio-row"><h4>{name || 'Cena'}</h4><div className="studio-actions"><button className="studio-secondary" disabled={!videoId || busy} onClick={() => void preview()}><Eye size={14} /> Prévia individual</button><button className="studio-danger" disabled={disabled || busy} onClick={onDeleted}>Excluir</button></div></div>
    <Feedback notice="" error={localError} />
    <div className="studio-inline-form three">
      <Field label="Nome"><input value={name} disabled={disabled} onChange={(event) => setName(event.target.value)} /></Field>
      <Field label="Duração (s)"><input type="number" min="0.1" max="3600" step="0.1" value={duration} disabled={disabled} onChange={(event) => setDuration(Number(event.target.value))} /></Field>
      <Field label="Tipo de cena"><select value={kind} disabled={disabled} onChange={(event) => setKind(event.target.value)}><option value="standard">Padrão</option><option value="fixed_audio">Áudio fixo</option><option value="personalized_audio">Áudio personalizado</option><option value="photo">Foto personalizada</option><option value="mixed">Mista</option></select></Field>
    </div>
    <div className="studio-subsection"><h4>Personalizações</h4><div className="studio-checks">{typeOptions.map((type) => <label key={type}><input type="checkbox" checked={types.includes(type)} disabled={disabled} onChange={() => toggleType(type)} /> {type}</label>)}</div></div>
    <div className="studio-inline-form three">
      <Field label="Vídeo-base privado"><input type="file" accept="video/mp4,video/quicktime,video/webm" disabled={disabled || busy} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void uploadAsset(file, 'template_scene') }} /></Field>
      <Field label="MP3 de narração / áudio fixo"><input type="file" accept="audio/mpeg,audio/mp4,audio/wav,audio/ogg" disabled={disabled || busy} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void uploadAsset(file, 'template_audio') }} /></Field>
      <Field label="Música ambiente privada"><input type="file" accept="audio/mpeg,audio/mp4,audio/wav,audio/ogg" disabled={disabled || busy} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void uploadAsset(file, 'template_music') }} /></Field>
    </div>
    <div className="studio-asset-ids"><span>Vídeo: <code>{videoId || 'pendente'}</code></span><span>Áudio: <code>{audioId || 'pendente'}</code></span><span>Música: <code>{musicId || 'opcional'}</code></span></div>
    <div className="studio-inline-form two">
      <Field label="Texto fixo"><textarea rows={2} maxLength={2000} value={fixedText} disabled={disabled} onChange={(event) => setFixedText(event.target.value)} /></Field>
      <Field label="Texto dinâmico · use {{nome}}, {{idade}}, {{mensagem}}, {{conquista}}, {{presente}}, {{cidade}}, {{interesse}}"><textarea rows={2} maxLength={1000} value={dynamicText} disabled={disabled} onChange={(event) => setDynamicText(event.target.value)} placeholder="Olá, {{nome}}!" /></Field>
    </div>
    <Field label="Texto da narração Begonsi · use {{nome}}, {{idade}}, {{mensagem}}, {{conquista}}, {{presente}}, {{cidade}}, {{interesse}}"><textarea rows={3} maxLength={2000} value={narrationTemplate} disabled={disabled} onChange={(event) => setNarrationTemplate(event.target.value)} placeholder="Ho, ho, ho, {{nome}}!" /></Field>
    <div className="studio-inline-form four">
      <Field label="Volume de fala"><input type="number" min="0" max="2" step="0.05" value={Number(audio.narrationVolume ?? 1)} disabled={disabled} onChange={(event) => setAudioSettings({ ...audio, narrationVolume: Number(event.target.value) })} /></Field>
      <Field label="Volume de música"><input type="number" min="0" max="1" step="0.05" value={Number(audio.musicVolume ?? 0.12)} disabled={disabled} onChange={(event) => setAudioSettings({ ...audio, musicVolume: Number(event.target.value) })} /></Field>
      <Field label="Posição do texto"><select value={String(overlay.textPosition ?? 'bottom')} disabled={disabled} onChange={(event) => setOverlaySettings({ ...overlay, textPosition: event.target.value })}><option value="top">Topo</option><option value="center">Centro</option><option value="bottom">Base</option></select></Field>
      <Field label="Alinhamento"><select value={String(overlay.textAlign ?? 'center')} disabled={disabled} onChange={(event) => setOverlaySettings({ ...overlay, textAlign: event.target.value })}><option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option></select></Field>
    </div>
    <div className="studio-inline-form four">
      <Field label="Fonte da narração"><select value={String(audio.narrationSource ?? 'elevenlabs')} disabled={disabled} onChange={(event) => setAudioSettings({ ...audio, narrationSource: event.target.value })}><option value="elevenlabs">Gerar com Begonsi</option><option value="uploaded">Usar MP3 enviado</option></select></Field>
      <Field label="Deslocamento da narração (s)"><input type="number" min="-30" max="30" step="0.05" value={Number(audio.audioOffsetSeconds ?? 0)} disabled={disabled} onChange={(event) => setAudioSettings({ ...audio, audioOffsetSeconds: Number(event.target.value) })} /></Field>
      <Field label="Volume do áudio original"><input type="number" min="0" max="2" step="0.05" value={Number(audio.originalAudioVolume ?? 1)} disabled={disabled} onChange={(event) => setAudioSettings({ ...audio, originalAudioVolume: Number(event.target.value) })} /></Field>
      <label className="studio-check"><input type="checkbox" checked={audio.removeOriginalAudio === true} disabled={disabled} onChange={(event) => setAudioSettings({ ...audio, removeOriginalAudio: event.target.checked })} /> Remover áudio original e substituir</label>
    </div>
    <div className="studio-inline-form four">
      <Field label="Tamanho do texto"><input type="number" min="20" max="120" value={Number(overlay.fontSize ?? 58)} disabled={disabled} onChange={(event) => setOverlaySettings({ ...overlay, fontSize: Number(event.target.value) })} /></Field>
      <Field label="Transição"><select value={String(transition.type ?? 'cut')} disabled={disabled} onChange={(event) => setTransitionSettings({ ...transition, type: event.target.value })}><option value="cut">Corte</option><option value="fade">Fade</option></select></Field>
      <Field label="Duração da transição"><input type="number" min="0.05" max="2" step="0.05" value={Number(transition.durationSeconds ?? 0.35)} disabled={disabled} onChange={(event) => setTransitionSettings({ ...transition, durationSeconds: Number(event.target.value) })} /></Field>
      <span className="studio-hint">Foto usa dynamic_photo e posição x/y no overlay_settings.</span>
    </div>
    <div className="studio-inline-form four">
      <Field label="Foto · X"><input type="number" min="0" max="1000" value={Number(photo.x ?? 320)} disabled={disabled} onChange={(event) => setOverlaySettings({ ...overlay, photo: { ...photo, x: Number(event.target.value) } })} /></Field>
      <Field label="Foto · Y"><input type="number" min="0" max="1700" value={Number(photo.y ?? 700)} disabled={disabled} onChange={(event) => setOverlaySettings({ ...overlay, photo: { ...photo, y: Number(event.target.value) } })} /></Field>
      <Field label="Foto · largura"><input type="number" min="80" max="900" value={Number(photo.width ?? 440)} disabled={disabled} onChange={(event) => setOverlaySettings({ ...overlay, photo: { ...photo, width: Number(event.target.value) } })} /></Field>
      <Field label="Foto · altura"><input type="number" min="80" max="1100" value={Number(photo.height ?? 560)} disabled={disabled} onChange={(event) => setOverlaySettings({ ...overlay, photo: { ...photo, height: Number(event.target.value) } })} /></Field>
    </div>
    <div className="studio-actions"><button className="button button-green" disabled={disabled || busy} onClick={() => void save()}><Save size={14} /> Salvar cena</button><span className="studio-hint">Publicação exige vídeo-base privado; áudio fixo e voz ativa quando aplicáveis.</span></div>
    {previewUrl && <div className="studio-preview"><button className="studio-close" onClick={() => setPreviewUrl('')} aria-label="Fechar prévia"><X size={17} /></button><video src={previewUrl} controls playsInline /></div>}
  </article>
}

function SequencePreview({ storyboard, onClose }: { storyboard: Storyboard; onClose: () => void }) {
  const [index, setIndex] = useState(0)
  const scene = storyboard.scenes[index]
  const watermark = storyboard.template.renderSettings.watermark as JsonObject | undefined
  if (!scene) return null
  const sampleText = sampleTemplate(scene.dynamicTextTemplate || scene.fixedText || '')
  return <div className="studio-preview-modal"><div className="studio-row"><div><h3>Storyboard · {storyboard.template.name} v{storyboard.template.version}</h3><p>Prévia sequencial no navegador; não substitui render FFmpeg nem arquivo final.</p></div><button className="studio-secondary" onClick={onClose}><X size={15} /> Fechar</button></div>
    <div className="studio-story-player"><video key={scene.id} src={scene.videoUrl} controls autoPlay playsInline onEnded={() => setIndex((current) => Math.min(current + 1, storyboard.scenes.length - 1))} />
      {sampleText && <div className={`studio-story-text ${String((scene.overlaySettings as JsonObject | undefined)?.textPosition ?? 'bottom')}`}>{sampleText}</div>}
      {watermark?.enabled !== false && <div className={`studio-watermark ${String(watermark?.position ?? 'top')}`}>{String(watermark?.text ?? 'PRÉVIA · NOEL MÁGICO')}</div>}
        {scene.narrationTemplate && <p className="studio-narration-preview">Roteiro: {sampleTemplate(scene.narrationTemplate)}</p>}
       {scene.audioUrl && <audio key={`audio-${scene.id}`} src={scene.audioUrl} controls autoPlay />}
      {scene.musicUrl && <audio key={`music-${scene.id}`} src={scene.musicUrl} controls />}
    </div>
    <div className="studio-story-controls"><button className="studio-secondary" disabled={index === 0} onClick={() => setIndex((current) => Math.max(0, current - 1))}>Anterior</button><span>{index + 1} / {storyboard.scenes.length} · {scene.name} · {scene.durationSeconds}s</span><button className="studio-secondary" disabled={index === storyboard.scenes.length - 1} onClick={() => setIndex((current) => Math.min(current + 1, storyboard.scenes.length - 1))}>Próxima</button></div>
  </div>
}

function sampleTemplate(template: string) {
  const values: Record<string, string> = {
    nome: 'Ana', idade: '5', mensagem: 'Feliz Natal!', conquista: 'uma grande conquista',
    presente: 'um presente especial', cidade: 'São Paulo', interesse: 'dinossauros',
  }
  return template.replace(/{{\s*([a-z]+)\s*}}/g, (_match, key: string) => values[key] ?? '')
}

function StoreVideoOrdersPanel() {
  const orders = useRemote<VideoOrder[]>('/api/admin/platform/store-orders?product=video')
  const action = useAction([orders.refresh])
  const [selectedCode, setSelectedCode] = useState('')
  const [media, setMedia] = useState<{ publicId: string; audio: OrderMedia[]; final: OrderMedia | null } | null>(null)
  const selected = orders.data?.find((order) => order.public_id === selectedCode) ?? orders.data?.[0]
  const selectedPublicId = selected?.public_id
  const selectedFinalAssetId = selected?.final_asset_id

  useEffect(() => {
    if (!selectedPublicId) return
    let active = true
    api<{ audio: OrderMedia[]; final: OrderMedia | null }>(`/api/admin/platform/store-orders/${selectedPublicId}/media`)
      .then((result) => { if (active) setMedia({ publicId: selectedPublicId, ...result }) })
      .catch(() => { if (active) setMedia({ publicId: selectedPublicId, audio: [], final: null }) })
    return () => { active = false }
  }, [selectedPublicId, selectedFinalAssetId])

  const retry = () => selected && action.run(async () => {
    await api(`/api/admin/platform/store-orders/${selected.public_id}/retry`, { method: 'POST', body: '{}' })
  }, 'Pedido enviado à fila persistente. A confirmação depende do worker.')
  const approve = () => selected && action.run(async () => {
    await api(`/api/admin/platform/store-orders/${selected.public_id}/approve`, { method: 'POST', body: '{}' })
  }, 'Entrega aprovada. Download privado liberado ao comprador desta sessão.')
  const uploadFinal = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const target = event.currentTarget
    if (!selected) return
    const form = new FormData(target)
    const file = form.get('file')
    if (!(file instanceof File) || !file.size) return
    await action.run(() => uploadAdminMedia(file, { category: 'order_final', storeOrderCode: selected.public_id }), 'MP4 privado enviado. Revise antes de aprovar.')
    target.reset()
  }
  const childName = String(selected?.personalization.childName ?? '—')
  const selectedMedia = media?.publicId === selectedPublicId ? media : null

  return <PanelFrame title="Pedidos de vídeo personalizados" description="Revise mídia e personalização. Resultados ficam privados até aprovação." refresh={() => void orders.refresh()}>
    <Feedback notice={action.notice} error={orders.error || action.error} />
    <div className="studio-video-orders">
      <div className="studio-card">
        <h3>Pedidos reais</h3>
        {orders.loading ? <p>Carregando pedidos…</p> : !orders.data?.length ? <p>Nenhum pedido pago de vídeo registrado.</p> : <div className="studio-list">
          {orders.data.map((order) => <button key={order.public_id} type="button" className={selected?.public_id === order.public_id ? 'studio-list-row selected' : 'studio-list-row'} onClick={() => setSelectedCode(order.public_id)}>
            <span><b>#{order.public_id}</b><small>{String(order.personalization.childName ?? 'Sem nome')} · {videoOrderStatusLabel(order.production_status)}</small></span>
            <span>{order.payment_status === 'completed' ? `${order.production_progress}%` : order.payment_status}</span>
          </button>)}
        </div>}
      </div>
      {selected && <div className="studio-card studio-video-order-detail">
        <div className="studio-row"><div><h3>Pedido #{selected.public_id}</h3><p>{selected.product_name} · {new Date(selected.created_at).toLocaleString('pt-BR')}</p></div><span className={`studio-status-pill ${selected.production_status}`}>{videoOrderStatusLabel(selected.production_status)}</span></div>
        <div className="studio-video-order-data"><span><b>Criança</b>{childName}</span><span><b>Idade</b>{String(selected.personalization.age ?? '—')}</span><span><b>Conquista</b>{String(selected.personalization.achievements || '—')}</span><span><b>Interesses</b>{String(selected.personalization.interests || '—')}</span><span><b>Mensagem</b>{String(selected.personalization.specialMessage || '—')}</span><span><b>Pronúncia</b>{String(selected.personalization.pronunciation || '—')}</span><span><b>Cenário</b>{String(selected.personalization.scenario || '—')}</span><span><b>Pagamento</b>{selected.payment_status} · {(selected.amount_cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span></div>
        {selected.production_error && <p className="studio-feedback error">Falha técnica: {selected.production_error}</p>}
        <p className="studio-hint">Etapa: {selected.production_stage || '—'} · Identificador de geração: {selected.generation_id}</p>
        {selectedMedia?.audio.map((asset) => <div className="studio-order-audio" key={asset.id}><span>Áudio da cena {String(asset.metadata.sceneId ?? '')}</span>{asset.temporaryUrl ? <audio src={asset.temporaryUrl} controls /> : <small>Áudio privado indisponível.</small>}</div>)}
        {selectedMedia?.final?.temporaryUrl && <div className="studio-order-video"><video src={selectedMedia.final.temporaryUrl} controls playsInline /></div>}
        <form className="studio-order-upload" onSubmit={(event) => { void uploadFinal(event).catch((uploadError) => action.run(async () => { throw uploadError }, '')) }}>
          <Field label="Enviar MP4 final privado"><input name="file" type="file" accept="video/mp4" required disabled={action.busy || selected.payment_status !== 'completed'} /></Field>
          <button className="studio-secondary" type="submit" disabled={action.busy || selected.payment_status !== 'completed'}><Upload size={14} /> Enviar resultado</button>
        </form>
        <div className="studio-actions">
          {['failed', 'received'].includes(selected.production_status) && !selected.final_asset_id && <button className="studio-secondary" type="button" disabled={action.busy || selected.payment_status !== 'completed'} onClick={() => void retry()}><RefreshCw size={14} /> Reprocessar</button>}
          {selected.production_status === 'awaiting_review' && selected.final_asset_id && <button className="button button-green" type="button" disabled={action.busy} onClick={() => void approve()}><Check size={14} /> Aprovar e liberar</button>}
        </div>
      </div>}
    </div>
  </PanelFrame>
}

function videoOrderStatusLabel(status: string) {
  const labels: Record<string, string> = {
    awaiting_payment: 'Aguardando pagamento', received: 'Pedido recebido', preparing: 'Preparando vídeo',
    awaiting_review: 'Aguardando revisão', completed: 'Concluído', failed: 'Falhou',
  }
  return labels[status] ?? status
}

function VideosPanel() {
  return <><StoreVideoOrdersPanel /><TemplatesPanel /></>
}

function DataPanel({ section }: { section: 'orders' | 'production' | 'costs' }) {
  const path = section === 'orders' ? '/api/admin/platform/orders'
    : section === 'production' ? '/api/admin/platform/queue' : '/api/admin/platform/costs'
  const remote = useRemote<Order[] | QueueJob[] | CostResponse>(path)
  const title = section === 'orders' ? 'Pedidos' : section === 'production' ? 'Fila de produção' : 'Custos de produção'
  const description = section === 'orders' ? 'Status e valores dos pedidos; dados pessoais de crianças não aparecem nesta lista.'
    : section === 'production' ? 'Jobs PostgreSQL, tentativas e progresso persistido do worker FFmpeg.'
      : 'Custos estimados e realizados agregados por moeda.'
  const rows = Array.isArray(remote.data) ? remote.data : []
  const costData = !Array.isArray(remote.data) && remote.data ? remote.data as CostResponse : null
  return <PanelFrame title={title} description={description} refresh={() => void remote.refresh()}>
    <Feedback notice="" error={remote.error} />
    {remote.loading ? <p>Carregando…</p> : section === 'costs' ? <>
      <div className="studio-grid three">{Object.entries(costData?.totals ?? {}).map(([currency, total]) => <article className="admin-metric" key={currency}><div className="admin-metric-top"><span>Total {currency}</span><CircleDollarIcon /></div><strong>{Number(total).toFixed(4)}</strong><small>Estimado ou realizado</small></article>)}</div>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Serviço</th><th>Modelo</th><th>Pedido</th><th>Qtd.</th><th>Estimado</th><th>Real</th><th>Moeda</th></tr></thead><tbody>{(costData?.items ?? []).map((cost) => <tr key={cost.id}><td>{cost.service}</td><td>{cost.model || '—'}</td><td>{cost.order_id}</td><td>{cost.quantity} {cost.billing_unit}</td><td>{cost.estimated_cost}</td><td>{cost.actual_cost ?? '—'}</td><td>{cost.currency}</td></tr>)}</tbody></table></div>
    </> : section === 'orders' ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Pedido</th><th>Produto / modelo</th><th>Produção</th><th>Pagamento</th><th>Valor</th><th>Criado</th></tr></thead><tbody>{(rows as Order[]).map((order) => <tr key={order.id}><td><b>{order.public_id}</b><small>{order.id}</small></td><td>{order.product_id}<small>{order.template_id ? `v${order.template_version}` : 'sem modelo'}</small></td><td>{order.production_status}</td><td>{order.payment_status}</td><td>{(order.amount_cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td><td>{new Date(order.created_at).toLocaleString('pt-BR')}</td></tr>)}</tbody></table></div>
      : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Job</th><th>Tipo</th><th>Status</th><th>Etapa</th><th>Progresso</th><th>Tentativas</th><th>Erro</th></tr></thead><tbody>{(rows as QueueJob[]).map((job) => <tr key={job.id}><td>{job.id}<small>{job.order_id}</small></td><td>{job.job_type}</td><td>{job.status}</td><td>{job.current_stage}</td><td><progress max="100" value={job.progress} /> {job.progress}%</td><td>{job.attempts}/{job.max_attempts}</td><td>{job.error_message ?? '—'}</td></tr>)}</tbody></table></div>}
  </PanelFrame>
}

function CircleDollarIcon() { return <span aria-hidden="true">$</span> }

export function AdminStudio({ section }: { section: StudioSection }) {
  if (section === 'videos') return <VideosPanel />
  if (section === 'characters') return <CharactersPanel />
  if (section === 'voices') return <VoicesPanel />
  if (section === 'media') return <MediaPanel />
  if (section === 'templates') return <TemplatesPanel />
  return <DataPanel section={section} />
}
