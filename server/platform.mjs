import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import Busboy from 'busboy'
import { createMediaService } from './media.mjs'
import { getSupabaseClient, getSupabaseConfigurationStatus } from './supabase.mjs'
import { ElevenLabsProvider } from './voice.mjs'

const visitorCookie = 'noel_visitor_session'
const visitorMaxAgeSeconds = 60 * 60 * 24 * 30
const consentVersionDefault = '2026-11-v1'
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const publicIdPattern = /^[0-9a-f]{32}$/i
const templateMediaCategories = new Set([
  'template_cover', 'template_scene', 'template_audio', 'template_music', 'template_demo',
])
const adminMediaCategories = new Set([
  'character_reference', 'template_cover', 'template_scene', 'template_audio',
  'template_music', 'template_demo', 'marketing', 'test', 'order_audio', 'order_final',
])
const storeOrderMediaCategories = new Set(['order_audio', 'order_final'])
const customizationTypes = new Set(['fixed', 'dynamic_audio', 'dynamic_text', 'dynamic_photo'])
const sceneKinds = new Set(['standard', 'fixed_audio', 'personalized_audio', 'photo', 'mixed'])
const templateVariables = new Set(['nome', 'idade', 'mensagem', 'conquista', 'presente', 'cidade', 'interesse'])
const officialVoice = { provider: 'elevenlabs', voiceId: 'zJ72ys7tsUtDi2rbhNPg', modelId: 'eleven_v4' }
const platformRateLimits = new Map()

function parseCookies(request) {
  return Object.fromEntries((request.headers.cookie ?? '').split(';').map((part) => {
    const separator = part.indexOf('=')
    if (separator < 0) return ['', '']
    return [part.slice(0, separator).trim(), part.slice(separator + 1).trim()]
  }).filter(([name]) => name))
}

function cleanText(value, maxLength, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) throw Object.assign(new Error('Campo obrigatório.'), { statusCode: 400 })
    return ''
  }
  if (typeof value !== 'string') throw Object.assign(new Error('Campo inválido.'), { statusCode: 400 })
  const cleaned = [...value].filter((character) => {
    const code = character.codePointAt(0)
    return !(code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127)
  }).join('').trim()
  if ((required && !cleaned) || cleaned.length > maxLength) {
    throw Object.assign(new Error('Campo inválido.'), { statusCode: 400 })
  }
  return cleaned
}

function validObject(value, maxBytes = 4096) {
  if (value === undefined || value === null) return {}
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw Object.assign(new Error('Objeto inválido.'), { statusCode: 400 })
  }
  const entries = Object.entries(value)
  if (entries.length > 20 || Buffer.byteLength(JSON.stringify(value), 'utf8') > maxBytes) {
    throw Object.assign(new Error('Objeto excede o limite.'), { statusCode: 400 })
  }
  return value
}

function validateRenderSettings(value) {
  const settings = validObject(value, 8192)
  const watermark = settings.watermark ?? {}
  if (typeof watermark !== 'object' || Array.isArray(watermark)
      || (watermark.enabled !== undefined && typeof watermark.enabled !== 'boolean')
      || (watermark.text !== undefined && (typeof watermark.text !== 'string' || watermark.text.length > 120))
      || (watermark.position !== undefined && !['top', 'center', 'bottom'].includes(watermark.position))
      || (watermark.fontSize !== undefined && (!Number.isInteger(watermark.fontSize) || watermark.fontSize < 20 || watermark.fontSize > 120))) {
    throw Object.assign(new Error('Configuração de marca-d’água inválida.'), { statusCode: 400 })
  }
  if (settings.aspectRatio !== undefined && !['9:16', '16:9', '1:1'].includes(settings.aspectRatio)) {
    throw Object.assign(new Error('Proporção de vídeo inválida.'), { statusCode: 400 })
  }
  if (settings.outputFormat !== undefined && settings.outputFormat !== 'mp4') {
    throw Object.assign(new Error('Formato de saída indisponível.'), { statusCode: 400 })
  }
  if (settings.requiredSceneCount !== undefined
      && (!Number.isInteger(settings.requiredSceneCount) || settings.requiredSceneCount < 1 || settings.requiredSceneCount > 100)) {
    throw Object.assign(new Error('Quantidade mínima de cenas inválida.'), { statusCode: 400 })
  }
  return settings
}

function validateAudioSettings(value) {
  const settings = validObject(value)
  for (const [key, minimum, maximum] of [
    ['narrationVolume', 0, 2], ['originalAudioVolume', 0, 2], ['musicVolume', 0, 1],
    ['audioOffsetSeconds', -30, 30],
  ]) {
    if (settings[key] !== undefined && (typeof settings[key] !== 'number'
        || !Number.isFinite(settings[key]) || settings[key] < minimum || settings[key] > maximum)) {
      throw Object.assign(new Error('Configuração de áudio inválida.'), { statusCode: 400 })
    }
  }
  if (settings.removeOriginalAudio !== undefined && typeof settings.removeOriginalAudio !== 'boolean') {
    throw Object.assign(new Error('Configuração de áudio inválida.'), { statusCode: 400 })
  }
  if (settings.narrationSource !== undefined && !['elevenlabs', 'uploaded'].includes(settings.narrationSource)) {
    throw Object.assign(new Error('Fonte de narração inválida.'), { statusCode: 400 })
  }
  return settings
}

function visitorSession(request, response, isProduction) {
  const token = parseCookies(request)[visitorCookie]
  if (token && /^[a-f0-9]{64}$/i.test(token)) return token.toLowerCase()
  const nextToken = randomBytes(32).toString('hex')
  response.setHeader('Set-Cookie', `${visitorCookie}=${nextToken}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${visitorMaxAgeSeconds}${isProduction ? '; Secure' : ''}`)
  return nextToken
}

function hashSession(token) {
  return createHash('sha256').update(token).digest('hex')
}

function allowRateLimit(key, limit, windowMs) {
  const now = Date.now()
  const recent = (platformRateLimits.get(key) ?? []).filter((timestamp) => timestamp > now - windowMs)
  if (recent.length >= limit) {
    platformRateLimits.set(key, recent)
    return false
  }
  recent.push(now)
  platformRateLimits.set(key, recent)
  if (platformRateLimits.size > 10000) {
    for (const [candidate, timestamps] of platformRateLimits) {
      if (!timestamps.length || timestamps[timestamps.length - 1] <= now - 24 * 60 * 60 * 1000) platformRateLimits.delete(candidate)
      if (platformRateLimits.size <= 8000) break
    }
  }
  return true
}

function sendRedirect(response, location) {
  response.writeHead(302, {
    'Cache-Control': 'no-store',
    Location: location,
    'X-Content-Type-Options': 'nosniff',
  })
  response.end()
}

function responseError(error) {
  const message = error?.message ?? ''
  if (/generation_disabled|checkout_disabled/.test(message)) {
    return [503, 'Geração e checkout ainda não estão habilitados.']
  }
  if (/budget_reached/.test(message)) return [429, 'Limite de geração atingido. Tente novamente mais tarde.']
  if (/visitor_daily_generation_limit/.test(message)) return [429, 'Limite diário de geração atingido.']
  if (/product_not_available|template_not_available|template_has_no_ready_scenes/.test(message)) {
    return [409, 'Produto ou modelo não está disponível.']
  }
  if (/invalid_|too_long|required/.test(message)) return [400, 'Dados inválidos ou incompletos.']
  return [503, 'Serviço temporariamente indisponível.']
}

async function parseMultipartFile(request, maxBytes, allowedFields) {
  const directory = await mkdtemp(join(tmpdir(), 'noel-magico-upload-'))
  const filePath = join(directory, randomUUID())
  let fileCount = 0
  let parserError
  const fields = {}
  const tasks = []

  try {
    const parsed = await new Promise((resolve, reject) => {
      let parser
      try {
        parser = Busboy({
          headers: request.headers,
          limits: { fileSize: maxBytes, files: 1, fields: allowedFields.length, fieldSize: 4096 },
        })
      } catch {
        reject(Object.assign(new Error('Multipart inválido.'), { statusCode: 415 }))
        return
      }

      parser.on('file', (fieldName, stream) => {
        fileCount += 1
        if (fileCount !== 1 || fieldName !== 'file') {
          parserError ??= Object.assign(new Error('Arquivo inválido.'), { statusCode: 400 })
          stream.resume()
          return
        }
        stream.once('limit', () => {
          parserError ??= Object.assign(new Error('Arquivo excede o limite.'), { statusCode: 413 })
        })
        tasks.push(pipeline(stream, createWriteStream(filePath, { flags: 'wx' })).catch((error) => {
          parserError ??= error
        }))
      })

      parser.on('field', (name, value, info) => {
        if (!allowedFields.includes(name) || info.valueTruncated) {
          parserError ??= Object.assign(new Error('Campo multipart inválido.'), { statusCode: 400 })
          return
        }
        fields[name] = value
      })
      parser.on('filesLimit', () => {
        parserError ??= Object.assign(new Error('Um arquivo por envio.'), { statusCode: 400 })
      })
      parser.on('fieldsLimit', () => {
        parserError ??= Object.assign(new Error('Muitos campos.'), { statusCode: 400 })
      })
      parser.on('error', (error) => { parserError ??= error })
      request.on('error', (error) => { parserError ??= error })
      parser.on('finish', async () => {
        await Promise.all(tasks)
        if (parserError) reject(parserError)
        else if (fileCount !== 1) reject(Object.assign(new Error('Arquivo obrigatório.'), { statusCode: 400 }))
        else resolve({ fields, filePath, directory })
      })
      request.pipe(parser)
    })
    return { ...parsed, cleanup: () => rm(directory, { recursive: true, force: true }) }
  } catch (error) {
    await Promise.allSettled(tasks)
    await rm(directory, { recursive: true, force: true })
    throw error
  }
}

function mediaInsertRecord(asset, extras = {}) {
  return {
    cloudinary_public_id: asset.publicId,
    cloudinary_asset_id: asset.assetId,
    resource_type: asset.resourceType,
    delivery_type: asset.deliveryType,
    access_level: asset.accessLevel,
    format: asset.format,
    size_bytes: asset.sizeBytes,
    width: asset.width,
    height: asset.height,
    duration_seconds: asset.durationSeconds,
    cloudinary_version: asset.version,
    category: asset.category,
    order_id: extras.orderId ?? null,
    template_id: extras.templateId ?? null,
    owner_session_hash: extras.ownerSessionHash ?? null,
    expires_at: extras.expiresAt ?? null,
    metadata: asset.metadata,
  }
}

function validateTextTemplate(value, maxLength = 1000) {
  if (typeof value !== 'string' || value.length > maxLength) return false
  const placeholders = [...value.matchAll(/{{\s*([a-z]+)\s*}}/g)].map((match) => match[1])
  const stripped = value.replace(/{{\s*[a-z]+\s*}}/g, '')
  return !/[{}]/.test(stripped) && placeholders.every((key) => templateVariables.has(key))
}

export function createPlatformRouter({ sendJson, readJson, verifyOrigin, getAdminSession, isProduction, isCheckoutEnabled = () => false, isCheckoutDatabaseReady = async () => false, env = process.env }) {
  const media = createMediaService(env)
  const voice = new ElevenLabsProvider(env)

  function requireAdmin(request, response) {
    if (getAdminSession(request)) return true
    sendJson(response, 401, { error: 'Autenticação administrativa necessária.' })
    return false
  }

  function requireOrigin(request, response) {
    if (verifyOrigin(request)) return true
    sendJson(response, 403, { error: 'Origem não autorizada.' })
    return false
  }

  async function database(response) {
    try {
      return getSupabaseClient(env)
    } catch {
      sendJson(response, 503, { error: 'Banco de dados indisponível ou credenciais incompatíveis.' })
      return null
    }
  }

  async function getMediaRecord(db, id) {
    const { data, error } = await db.from('media_assets')
      .select('id,cloudinary_public_id,resource_type,delivery_type,access_level,format,category,order_id,template_id')
      .eq('id', id).maybeSingle()
    if (error) throw error
    return data
  }

  async function validateTemplateAsset(db, assetId, templateId, category) {
    if (!assetId) return null
    if (!uuidPattern.test(assetId)) throw Object.assign(new Error('invalid_asset_id'), { statusCode: 400 })
    const asset = await getMediaRecord(db, assetId)
    let linkedToTemplate = asset?.template_id === templateId
    if (asset && !linkedToTemplate) {
      const { data: link, error } = await db.from('template_media_assets').select('media_asset_id')
        .eq('template_id', templateId).eq('media_asset_id', assetId).maybeSingle()
      if (error) throw error
      linkedToTemplate = Boolean(link)
    }
    if (!asset || !linkedToTemplate || asset.category !== category) {
      throw Object.assign(new Error('invalid_template_asset'), { statusCode: 400 })
    }
    return asset
  }

  async function resolveAdminMediaContext(db, fields) {
    const category = fields.category
    if (!adminMediaCategories.has(category)) throw Object.assign(new Error('Categoria não permitida.'), { statusCode: 400 })
    const context = { category, templateId: null, version: null, characterId: null, orderId: null, sceneId: null, storeOrder: null }
    if (templateMediaCategories.has(category)) {
      context.templateId = fields.templateId || null
      context.version = fields.version ? Number(fields.version) : null
      if (!uuidPattern.test(context.templateId ?? '') || !Number.isInteger(context.version) || context.version < 1) {
        throw Object.assign(new Error('Modelo e versão são obrigatórios.'), { statusCode: 400 })
      }
      const { data: template } = await db.from('templates').select('id,status,version').eq('id', context.templateId).maybeSingle()
      if (!template || template.status === 'published' || template.version !== context.version) {
        throw Object.assign(new Error('Carregue arquivos em versão rascunho.'), { statusCode: 409 })
      }
    }
    if (category === 'character_reference') {
      context.characterId = fields.characterId || null
      if (!uuidPattern.test(context.characterId ?? '')) throw Object.assign(new Error('Personagem é obrigatório para referências.'), { statusCode: 400 })
      const { data: character } = await db.from('characters').select('id,status').eq('id', context.characterId).maybeSingle()
      if (!character || character.status === 'published') throw Object.assign(new Error('Referências exigem personagem ainda não publicado.'), { statusCode: 409 })
    }
    if (storeOrderMediaCategories.has(category)) {
      const storeOrderCode = fields.storeOrderCode || ''
      if (!publicIdPattern.test(storeOrderCode)) throw Object.assign(new Error('Código do pedido inválido.'), { statusCode: 400 })
      const { data: storeOrder } = await db.from('store_orders')
        .select('id,public_id,payment_status,generation_order_id,production_status')
        .eq('public_id', storeOrderCode.toLowerCase()).maybeSingle()
      if (!storeOrder || storeOrder.payment_status !== 'completed' || !storeOrder.generation_order_id) {
        throw Object.assign(new Error('Pedido pago e vinculado à produção é obrigatório.'), { statusCode: 409 })
      }
      if (['order_audio', 'order_final'].includes(category)
          && !['received', 'failed', 'awaiting_review'].includes(storeOrder.production_status)) {
        throw Object.assign(new Error('Aguarde a fila parar antes de enviar arquivo manual.'), { statusCode: 409 })
      }
      const { data: order } = await db.from('orders').select('id,template_id,payment_status')
        .eq('id', storeOrder.generation_order_id).maybeSingle()
      if (!order || order.payment_status !== 'paid') throw Object.assign(new Error('Pedido não está liberado para produção.'), { statusCode: 409 })
      context.orderId = order.id
      context.storeOrder = storeOrder
      if (category === 'order_audio') {
        context.sceneId = fields.sceneId || null
        if (!uuidPattern.test(context.sceneId ?? '') || !order.template_id) {
          throw Object.assign(new Error('Selecione cena válida para o áudio.'), { statusCode: 400 })
        }
        const { data: scene } = await db.from('template_scenes').select('id')
          .eq('id', context.sceneId).eq('template_id', order.template_id).maybeSingle()
        if (!scene) throw Object.assign(new Error('Cena não pertence ao modelo do pedido.'), { statusCode: 400 })
      }
    }
    return context
  }

  async function registerAdminMedia(db, asset, context, metadata = {}) {
    if (context.category === 'order_final' && asset.format !== 'mp4') {
      throw Object.assign(new Error('Entrega final exige arquivo MP4.'), { statusCode: 400 })
    }
    const storedMetadata = { ...asset.metadata, ...metadata, ...(context.sceneId ? { sceneId: context.sceneId } : {}) }
    let expiresAt = null
    if (context.orderId && ['order_audio', 'order_final'].includes(context.category)) {
      const { data: retention } = await db.from('app_settings').select('value')
        .eq('setting_key', 'paid_media_retention_days').maybeSingle()
      const configuredDays = Number(retention?.value ?? 30)
      const days = Number.isSafeInteger(configuredDays) ? Math.max(1, Math.min(3650, configuredDays)) : 30
      expiresAt = new Date(Date.now() + days * 86400000).toISOString()
    }
    const { data, error } = await db.from('media_assets').insert(mediaInsertRecord({ ...asset, metadata: storedMetadata }, {
      orderId: context.orderId,
      templateId: context.templateId,
      expiresAt,
    })).select('id,category,resource_type,delivery_type,access_level,format,size_bytes,width,height,duration_seconds,created_at').single()
    if (error) throw Object.assign(new Error('Biblioteca de mídia indisponível.'), { statusCode: 503 })
    if (context.templateId) {
      const { error: linkError } = await db.from('template_media_assets').insert({ template_id: context.templateId, media_asset_id: data.id })
      if (linkError) {
        await db.from('media_assets').delete().eq('id', data.id)
        throw Object.assign(new Error('Associação da mídia ao modelo falhou.'), { statusCode: 503 })
      }
    }
    if (context.category === 'order_final') {
      const { error: orderUpdateError } = await db.from('store_orders').update({
        final_asset_id: data.id,
        production_status: 'awaiting_review',
        production_progress: 95,
        production_stage: 'admin_review',
        production_error: null,
      }).eq('id', context.storeOrder.id).eq('payment_status', 'completed')
      if (orderUpdateError) {
        await db.from('media_assets').delete().eq('id', data.id)
        throw Object.assign(new Error('Resultado não foi associado ao pedido.'), { statusCode: 503 })
      }
    }
    return data
  }

  async function handleCatalog(response) {
    const db = await database(response)
    if (!db) return true
    const [productsResult, templatesResult] = await Promise.all([
      db.from('products').select('id,slug,name,short_name,description,category,details,product_type,price_cents,promotional_price_cents,cover_media_id,cover_image_url')
        .eq('status', 'published').order('name'),
      db.from('templates').select('id,slug,name,description,category,product_id,cover_media_id,demo_media_id,duration_seconds,aspect_ratio,version,personalization_schema')
        .eq('status', 'published').order('name'),
    ])
    if (productsResult.error || templatesResult.error) {
      sendJson(response, 503, { error: 'Catálogo indisponível.' })
      return true
    }

    const mediaIds = [...new Set([
      ...productsResult.data.map((item) => item.cover_media_id),
      ...templatesResult.data.flatMap((item) => [item.cover_media_id, item.demo_media_id]),
    ].filter(Boolean))]
    const urls = new Map()
    if (mediaIds.length && media.isConfigured) {
      const { data, error } = await db.from('media_assets')
        .select('id,cloudinary_public_id,resource_type,delivery_type,access_level,format')
        .in('id', mediaIds).eq('access_level', 'public')
      if (error) {
        sendJson(response, 503, { error: 'Mídia do catálogo indisponível.' })
        return true
      }
      for (const asset of data) {
        try { urls.set(asset.id, media.createPublicUrl({ ...asset, publicId: asset.cloudinary_public_id, resourceType: asset.resource_type, deliveryType: asset.delivery_type, accessLevel: asset.access_level })) } catch {}
      }
    }

    sendJson(response, 200, {
      products: productsResult.data.map((item) => ({ ...item, cover_url: urls.get(item.cover_media_id) ?? item.cover_image_url })),
      templates: templatesResult.data.map((item) => ({
        ...item,
        cover_url: urls.get(item.cover_media_id) ?? null,
        demo_url: urls.get(item.demo_media_id) ?? null,
      })),
    })
    return true
  }

  async function handleCreateOrder(request, response) {
    if (!requireOrigin(request, response)) return true
    const db = await database(response)
    if (!db) return true
    const visitor = visitorSession(request, response, isProduction)
    const ip = request.socket.remoteAddress ?? 'unknown'
    if (!allowRateLimit(`order-session:${hashSession(visitor)}`, 5, 24 * 60 * 60 * 1000)
        || !allowRateLimit(`order-ip:${ip}`, 20, 60 * 60 * 1000)) {
      sendJson(response, 429, { error: 'Limite de pedidos atingido. Tente novamente mais tarde.' })
      return true
    }
    try {
      const body = await readJson(request)
      if (body.parentalConsent !== true) throw Object.assign(new Error('parental_consent_required'), { statusCode: 400 })
      if (!uuidPattern.test(body.productId ?? '') || !uuidPattern.test(body.templateId ?? '')) {
        throw Object.assign(new Error('invalid_catalog_selection'), { statusCode: 400 })
      }
      if (!/^[A-Za-z0-9:_-]{8,200}$/.test(body.idempotencyKey ?? '')) {
        throw Object.assign(new Error('invalid_idempotency_key'), { statusCode: 400 })
      }
      const childName = cleanText(body.childName, 80, { required: true })
      const age = body.age === '' || body.age === null || body.age === undefined ? null : Number(body.age)
      if (age !== null && (!Number.isInteger(age) || age < 0 || age > 18)) {
        throw Object.assign(new Error('invalid_age'), { statusCode: 400 })
      }
      const additional = validObject(body.additionalInformation, 2048)
      const safeAdditional = {}
      for (const [key, value] of Object.entries(additional)) {
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(key) || typeof value !== 'string' || value.length > 200) {
          throw Object.assign(new Error('invalid_additional_information'), { statusCode: 400 })
        }
        safeAdditional[key] = cleanText(value, 200)
      }
      const photoId = body.photoMediaId || null
      if (photoId && !uuidPattern.test(photoId)) throw Object.assign(new Error('invalid_photo_asset'), { statusCode: 400 })

      const { data, error } = await db.rpc('create_visitor_order', {
        p_session_hash: hashSession(visitor),
        p_idempotency_key: body.idempotencyKey,
        p_product_id: body.productId,
        p_template_id: body.templateId,
        p_child_name: childName,
        p_age: age,
        p_message: cleanText(body.message, 1000),
        p_achievements: cleanText(body.achievements, 1000),
        p_interests: cleanText(body.interests, 1000),
        p_additional_information: safeAdditional,
        p_photo_media_id: photoId,
        p_consent_text_version: env.PARENTAL_CONSENT_TEXT_VERSION || consentVersionDefault,
      })
      if (error) {
        const [status, message] = responseError(error)
        sendJson(response, status, { error: message })
        return true
      }
      sendJson(response, 202, {
        orderId: data.public_id,
        status: 'queued',
        replayed: data.replayed,
      })
    } catch (error) {
      const status = error.statusCode ?? 400
      sendJson(response, status, { error: error.statusCode ? error.message : 'Requisição inválida.' })
    }
    return true
  }

  async function handleVisitorPhoto(request, response) {
    if (!requireOrigin(request, response)) return true
    const db = await database(response)
    if (!db) return true
    const visitor = visitorSession(request, response, isProduction)
    const ip = request.socket.remoteAddress ?? 'unknown'
    if (!allowRateLimit(`photo-session:${hashSession(visitor)}`, 5, 60 * 60 * 1000)
        || !allowRateLimit(`photo-ip:${ip}`, 20, 60 * 60 * 1000)) {
      sendJson(response, 429, { error: 'Limite de uploads atingido. Tente novamente mais tarde.' })
      return true
    }
    let upload
    let asset
    try {
      upload = await parseMultipartFile(request, 10 * 1024 * 1024, [])
      asset = await media.uploadFile({ path: upload.filePath, category: 'order_photo', orderId: randomUUID() })
      const { data: ttlSetting } = await db.from('app_settings').select('value')
        .eq('setting_key', 'photo_staging_ttl_minutes').maybeSingle()
      const ttlMinutes = Math.max(5, Math.min(1440, Number(ttlSetting?.value ?? 60)))
      const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString()
      const { data, error } = await db.from('media_assets').insert(mediaInsertRecord(asset, {
        ownerSessionHash: hashSession(visitor),
        expiresAt,
      })).select('id,width,height,size_bytes').single()
      if (error) {
        await media.deleteAsset({ ...asset, accessLevel: asset.accessLevel })
        sendJson(response, 503, { error: 'Upload temporariamente indisponível.' })
        return true
      }
      sendJson(response, 201, { photoId: data.id, width: data.width, height: data.height, sizeBytes: data.size_bytes })
    } catch (error) {
      if (asset) {
        try { await media.deleteAsset(asset) } catch {}
      }
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Arquivo não aceito.' })
    } finally {
      if (upload) await upload.cleanup()
    }
    return true
  }

  async function handleOrderStatus(request, response, publicId) {
    if (!publicIdPattern.test(publicId)) {
      sendJson(response, 404, { error: 'Pedido não encontrado.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const visitor = parseCookies(request)[visitorCookie]
    if (!visitor || !/^[a-f0-9]{64}$/i.test(visitor)) {
      sendJson(response, 404, { error: 'Pedido não encontrado.' })
      return true
    }
    const { data: order, error } = await db.from('orders')
      .select('id,public_id,production_status,payment_status,expires_at')
      .eq('public_id', publicId.toLowerCase())
      .eq('visitor_session_hash', hashSession(visitor.toLowerCase()))
      .maybeSingle()
    if (error || !order) {
      sendJson(response, 404, { error: 'Pedido não encontrado.' })
      return true
    }
    const { data: jobs } = await db.from('generation_jobs')
      .select('status,progress,current_stage,job_type')
      .eq('order_id', order.id).order('created_at', { ascending: false }).limit(3)
    sendJson(response, 200, {
      orderId: order.public_id,
      productionStatus: order.production_status,
      paymentStatus: order.payment_status,
      expiresAt: order.expires_at,
      jobs: jobs ?? [],
    })
    return true
  }

  async function handleDownload(request, response, publicId) {
    if (!publicIdPattern.test(publicId)) {
      sendJson(response, 404, { error: 'Arquivo não encontrado.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const visitor = parseCookies(request)[visitorCookie]
    if (!visitor || !/^[a-f0-9]{64}$/i.test(visitor)) {
      sendJson(response, 404, { error: 'Arquivo não encontrado.' })
      return true
    }
    const { data: order, error } = await db.from('orders')
      .select('id,production_status,payment_status')
      .eq('public_id', publicId.toLowerCase())
      .eq('visitor_session_hash', hashSession(visitor.toLowerCase()))
      .maybeSingle()
    if (error || !order) {
      sendJson(response, 404, { error: 'Arquivo não encontrado.' })
      return true
    }
    if (order.payment_status !== 'paid' || order.production_status !== 'completed') {
      sendJson(response, 403, { error: 'Download disponível após confirmação do pagamento.' })
      return true
    }
    const { data: finalAsset, error: assetError } = await db.from('media_assets')
      .select('cloudinary_public_id,resource_type,delivery_type,access_level,format')
      .eq('order_id', order.id).eq('category', 'order_final').eq('access_level', 'private').maybeSingle()
    if (assetError || !finalAsset) {
      sendJson(response, 404, { error: 'Arquivo final não encontrado.' })
      return true
    }
    try {
      const downloadUrl = media.createTemporaryUrl({
        publicId: finalAsset.cloudinary_public_id,
        resourceType: finalAsset.resource_type,
        deliveryType: finalAsset.delivery_type,
        accessLevel: finalAsset.access_level,
        format: finalAsset.format,
      }, 120, true)
      sendRedirect(response, downloadUrl)
    } catch {
      sendJson(response, 503, { error: 'Download temporariamente indisponível.' })
    }
    return true
  }

  async function handlePreview(request, response, publicId) {
    if (!publicIdPattern.test(publicId)) {
      sendJson(response, 404, { error: 'Prévia não encontrada.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const visitor = parseCookies(request)[visitorCookie]
    if (!visitor || !/^[a-f0-9]{64}$/i.test(visitor)) {
      sendJson(response, 404, { error: 'Prévia não encontrada.' })
      return true
    }
    const { data: order, error } = await db.from('orders').select('id,production_status')
      .eq('public_id', publicId.toLowerCase())
      .eq('visitor_session_hash', hashSession(visitor.toLowerCase()))
      .maybeSingle()
    if (error || !order) {
      sendJson(response, 404, { error: 'Prévia não encontrada.' })
      return true
    }
    if (!['preview_ready', 'paid', 'completed'].includes(order.production_status)) {
      sendJson(response, 409, { error: 'Prévia ainda está sendo produzida.' })
      return true
    }
    const { data: preview, error: previewError } = await db.from('media_assets')
      .select('cloudinary_public_id,resource_type,delivery_type,access_level,format')
      .eq('order_id', order.id).eq('category', 'order_preview').eq('access_level', 'private').maybeSingle()
    if (previewError || !preview) {
      sendJson(response, 404, { error: 'Prévia não encontrada.' })
      return true
    }
    try {
      const previewUrl = media.createTemporaryUrl({
        publicId: preview.cloudinary_public_id,
        resourceType: preview.resource_type,
        deliveryType: preview.delivery_type,
        accessLevel: preview.access_level,
        format: preview.format,
      }, 300)
      sendRedirect(response, previewUrl)
    } catch {
      sendJson(response, 503, { error: 'Prévia temporariamente indisponível.' })
    }
    return true
  }

  async function handleAdminDashboard(response) {
    const db = await database(response)
    if (!db) return true
    const { data, error } = await db.rpc('admin_dashboard_metrics')
    if (error) sendJson(response, 503, { error: 'Métricas indisponíveis.' })
    else sendJson(response, 200, data)
    return true
  }

  async function handleAdminCharacters(response) {
    const db = await database(response)
    if (!db) return true
    const { data: characters, error } = await db.from('characters').select('*').order('name')
    if (error) {
      sendJson(response, 503, { error: 'Personagens indisponíveis.' })
      return true
    }
    const ids = characters.map((character) => character.id)
    const voiceIds = [...new Set(characters.map((character) => character.voice_id).filter(Boolean))]
    const [referencesResult, voicesResult] = await Promise.all([
      ids.length ? db.from('character_reference_assets').select('character_id,media_asset_id,sort_order').in('character_id', ids).order('sort_order') : { data: [], error: null },
      voiceIds.length ? db.from('voices').select('id,name,provider,voice_id,model_id,language,status').in('id', voiceIds) : { data: [], error: null },
    ])
    if (referencesResult.error || voicesResult.error) {
      sendJson(response, 503, { error: 'Referências de personagem indisponíveis.' })
      return true
    }
    sendJson(response, 200, characters.map((character) => ({
      ...character,
      references: referencesResult.data.filter((reference) => reference.character_id === character.id),
      voice: voicesResult.data.find((voice) => voice.id === character.voice_id) ?? null,
    })))
    return true
  }

  async function handleCreateCharacter(request, response) {
    const db = await database(response)
    if (!db) return true
    try {
      const body = await readJson(request)
      const slug = cleanText(body.slug, 100, { required: true })
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw Object.assign(new Error('Slug inválido.'), { statusCode: 400 })
      if (body.voiceId && !uuidPattern.test(body.voiceId)) throw Object.assign(new Error('Voz inválida.'), { statusCode: 400 })
      const { data, error } = await db.from('characters').insert({
        slug,
        name: cleanText(body.name, 120, { required: true }),
        description: cleanText(body.description, 2000),
        visual_settings: validObject(body.visualSettings),
        voice_id: body.voiceId || null,
        status: 'draft',
      }).select('*').single()
      if (error) sendJson(response, error.code === '23505' ? 409 : 400, { error: 'Não foi possível criar o personagem.' })
      else sendJson(response, 201, data)
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Dados inválidos.' })
    }
    return true
  }

  async function handleUpdateCharacter(request, response, characterId) {
    if (!uuidPattern.test(characterId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data: current } = await db.from('characters').select('*').eq('id', characterId).maybeSingle()
    if (!current) {
      sendJson(response, 404, { error: 'Personagem não encontrado.' })
      return true
    }
    try {
      const body = await readJson(request)
      const update = {}
      if (body.name !== undefined) update.name = cleanText(body.name, 120, { required: true })
      if (body.description !== undefined) update.description = cleanText(body.description, 2000)
      if (body.visualSettings !== undefined) update.visual_settings = validObject(body.visualSettings)
      if (body.voiceId !== undefined) {
        if (body.voiceId !== null && !uuidPattern.test(body.voiceId)) throw Object.assign(new Error('Voz inválida.'), { statusCode: 400 })
        update.voice_id = body.voiceId
      }
      if (body.status !== undefined) {
        if (!['draft', 'published', 'disabled'].includes(body.status)) throw Object.assign(new Error('Status inválido.'), { statusCode: 400 })
        if (body.status === 'published') {
          const [references, voice] = await Promise.all([
            db.from('character_reference_assets').select('media_asset_id').eq('character_id', characterId).limit(1),
            db.from('voices').select('id,status').eq('id', update.voice_id ?? current.voice_id).maybeSingle(),
          ])
          const reference = references.data?.[0]
          const { data: referenceAsset } = reference
            ? await db.from('media_assets').select('category,resource_type,access_level').eq('id', reference.media_asset_id).maybeSingle()
            : { data: null }
          if (references.error || voice.error || !referenceAsset
              || referenceAsset.category !== 'character_reference' || referenceAsset.resource_type !== 'image'
              || referenceAsset.access_level !== 'private' || voice.data?.status !== 'active') {
            throw Object.assign(new Error('Personagem exige referências privadas e voz ativa.'), { statusCode: 409 })
          }
        }
        update.status = body.status
      }
      const { data, error } = await db.from('characters').update(update).eq('id', characterId).select('*').single()
      if (error) sendJson(response, 400, { error: 'Não foi possível atualizar o personagem.' })
      else sendJson(response, 200, data)
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Dados inválidos.' })
    }
    return true
  }

  async function handleAddCharacterReference(request, response, characterId) {
    if (!uuidPattern.test(characterId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    try {
      const body = await readJson(request)
      if (!uuidPattern.test(body.mediaId ?? '')) throw Object.assign(new Error('Mídia inválida.'), { statusCode: 400 })
      const { data: character } = await db.from('characters').select('id,status').eq('id', characterId).maybeSingle()
      const { data: asset } = await db.from('media_assets').select('id,category,resource_type,access_level')
        .eq('id', body.mediaId).maybeSingle()
      if (!character || character.status === 'published' || !asset || asset.category !== 'character_reference'
          || asset.resource_type !== 'image' || asset.access_level !== 'private') {
        throw Object.assign(new Error('Use imagem privada em personagem não publicado.'), { statusCode: 409 })
      }
      const { data: last } = await db.from('character_reference_assets').select('sort_order')
        .eq('character_id', characterId).order('sort_order', { ascending: false }).limit(1).maybeSingle()
      const { error } = await db.from('character_reference_assets').insert({
        character_id: characterId,
        media_asset_id: body.mediaId,
        sort_order: (last?.sort_order ?? -1) + 1,
      })
      if (error) sendJson(response, error.code === '23505' ? 409 : 400, { error: 'Referência não foi associada.' })
      else sendJson(response, 201, { attached: true })
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Dados inválidos.' })
    }
    return true
  }

  async function handleAdminVoices(response) {
    const db = await database(response)
    if (!db) return true
    const { data, error } = await db.from('voices').select('*').order('name')
    if (error) sendJson(response, 503, { error: 'Vozes indisponíveis.' })
    else sendJson(response, 200, data.map((voice) => ({ ...voice, apiKeyConfigured: Boolean(env.ELEVENLABS_API_KEY?.trim()) })))
    return true
  }

  async function handleCreateVoice(request, response) {
    const db = await database(response)
    if (!db) return true
    try {
      const body = await readJson(request)
      const voiceId = cleanText(body.voiceId, 120, { required: true })
      const modelId = cleanText(body.modelId, 120, { required: true })
      if (!/^[A-Za-z0-9_-]+$/.test(voiceId) || !/^[A-Za-z0-9_-]+$/.test(modelId)) {
        throw Object.assign(new Error('Voice ID ou modelo inválido.'), { statusCode: 400 })
      }
      const numeric = (value, fallback, minimum, maximum) => {
        const result = value === undefined ? fallback : Number(value)
        if (!Number.isFinite(result) || result < minimum || result > maximum) {
          throw Object.assign(new Error('Parâmetro de voz inválido.'), { statusCode: 400 })
        }
        return result
      }
      const { data, error } = await db.from('voices').insert({
        name: cleanText(body.name, 120, { required: true }),
        provider: 'elevenlabs',
        voice_id: voiceId,
        model_id: modelId,
        language: cleanText(body.language, 24) || 'pt-BR',
        stability: numeric(body.stability, 0.5, 0, 1),
        similarity: numeric(body.similarity, 0.75, 0, 1),
        speed: numeric(body.speed, 1, 0.5, 2),
        style_settings: validObject(body.styleSettings),
        character_limit: numeric(body.characterLimit, 500, 1, 5000),
        status: 'draft',
      }).select('*').single()
      if (error) sendJson(response, error.code === '23505' ? 409 : 400, { error: 'Não foi possível cadastrar a voz.' })
      else sendJson(response, 201, { ...data, generationEnabled: false })
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Dados inválidos.' })
    }
    return true
  }

  async function handleUpdateVoice(request, response, voiceId) {
    if (!uuidPattern.test(voiceId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    try {
      const body = await readJson(request)
      const update = {}
      const numeric = (value, minimum, maximum) => {
        const result = Number(value)
        if (!Number.isFinite(result) || result < minimum || result > maximum) {
          throw Object.assign(new Error('Parâmetro de voz inválido.'), { statusCode: 400 })
        }
        return result
      }
      if (body.name !== undefined) update.name = cleanText(body.name, 120, { required: true })
      if (body.voiceId !== undefined) update.voice_id = cleanText(body.voiceId, 120, { required: true })
      if (body.modelId !== undefined) update.model_id = cleanText(body.modelId, 120, { required: true })
      if (body.language !== undefined) update.language = cleanText(body.language, 24, { required: true })
      if (body.stability !== undefined) update.stability = numeric(body.stability, 0, 1)
      if (body.similarity !== undefined) update.similarity = numeric(body.similarity, 0, 1)
      if (body.speed !== undefined) update.speed = numeric(body.speed, 0.5, 2)
      if (body.characterLimit !== undefined) update.character_limit = numeric(body.characterLimit, 1, 5000)
      if (body.styleSettings !== undefined) update.style_settings = validObject(body.styleSettings)
      if (body.status !== undefined) {
        if (!['draft', 'active', 'disabled'].includes(body.status)) throw Object.assign(new Error('Status inválido.'), { statusCode: 400 })
        update.status = body.status
      }
      if (update.voice_id && !/^[A-Za-z0-9_-]+$/.test(update.voice_id)) throw Object.assign(new Error('Voice ID inválido.'), { statusCode: 400 })
      if (update.model_id && !/^[A-Za-z0-9_-]+$/.test(update.model_id)) throw Object.assign(new Error('Modelo inválido.'), { statusCode: 400 })
      const { data, error } = await db.from('voices').update(update).eq('id', voiceId).select('*').single()
      if (error) sendJson(response, 400, { error: 'Não foi possível atualizar a voz.' })
      else sendJson(response, 200, { ...data, generationEnabled: false })
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Dados inválidos.' })
    }
    return true
  }

  async function handleAdminQueue(response) {
    const db = await database(response)
    if (!db) return true
    const { data, error } = await db.from('generation_jobs')
      .select('id,order_id,job_type,status,progress,current_stage,attempts,max_attempts,available_at,started_at,completed_at,error_message,created_at')
      .order('created_at', { ascending: false }).limit(200)
    if (error) sendJson(response, 503, { error: 'Fila indisponível.' })
    else sendJson(response, 200, data)
    return true
  }

  async function handleAdminCosts(response, url) {
    const db = await database(response)
    if (!db) return true
    const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit') || 100)))
    const { data, error } = await db.from('generation_costs')
      .select('id,order_id,service,model,quantity,billing_unit,estimated_cost,actual_cost,currency,metadata,created_at')
      .order('created_at', { ascending: false }).limit(limit)
    if (error) {
      sendJson(response, 503, { error: 'Custos indisponíveis.' })
      return true
    }
    const totals = data.reduce((result, cost) => {
      const amount = Number(cost.actual_cost ?? cost.estimated_cost ?? 0)
      const key = cost.currency
      result[key] = (result[key] ?? 0) + amount
      return result
    }, {})
    sendJson(response, 200, { totals, items: data })
    return true
  }

  async function handleAdminProducts(response) {
    const db = await database(response)
    if (!db) return true
    const { data, error } = await db.from('products').select('*').order('name')
    if (error) sendJson(response, 503, { error: 'Produtos indisponíveis.' })
    else sendJson(response, 200, data)
    return true
  }

  async function handleUpdateProduct(request, response, productId) {
    if (!uuidPattern.test(productId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data: current } = await db.from('products').select('*').eq('id', productId).maybeSingle()
    if (!current) {
      sendJson(response, 404, { error: 'Produto não encontrado.' })
      return true
    }
    try {
      const body = await readJson(request)
      const update = {}
      if (body.name !== undefined) update.name = cleanText(body.name, 160, { required: true })
      if (body.shortName !== undefined) update.short_name = cleanText(body.shortName, 120, { required: true })
      if (body.description !== undefined) update.description = cleanText(body.description, 2000)
      if (body.category !== undefined) update.category = cleanText(body.category, 80)
      if (body.details !== undefined) {
        if (!Array.isArray(body.details) || body.details.length > 20
            || body.details.some((detail) => typeof detail !== 'string' || detail.length > 300)) {
          throw Object.assign(new Error('Detalhes inválidos.'), { statusCode: 400 })
        }
        update.details = body.details.map((detail) => cleanText(detail, 300))
      }
      if (body.priceCents !== undefined) {
        if (!Number.isSafeInteger(body.priceCents) || body.priceCents < 0) throw Object.assign(new Error('Preço inválido.'), { statusCode: 400 })
        update.price_cents = body.priceCents
      }
      if (body.promotionalPriceCents !== undefined) {
        if (body.promotionalPriceCents !== null
            && (!Number.isSafeInteger(body.promotionalPriceCents) || body.promotionalPriceCents < 0)) {
          throw Object.assign(new Error('Preço promocional inválido.'), { statusCode: 400 })
        }
        update.promotional_price_cents = body.promotionalPriceCents
      }
      const targetPrice = update.price_cents ?? current.price_cents
      const promoPrice = update.promotional_price_cents === undefined ? current.promotional_price_cents : update.promotional_price_cents
      if (promoPrice !== null && promoPrice > targetPrice) throw Object.assign(new Error('Preço promocional acima do preço.'), { statusCode: 400 })
      if (body.coverMediaId !== undefined) {
        if (body.coverMediaId !== null && !uuidPattern.test(body.coverMediaId)) throw Object.assign(new Error('Capa inválida.'), { statusCode: 400 })
        if (body.coverMediaId) {
          const { data: cover } = await db.from('media_assets').select('id,category,access_level,resource_type')
            .eq('id', body.coverMediaId).maybeSingle()
          if (!cover || !['template_cover', 'marketing'].includes(cover.category)
              || cover.access_level !== 'public' || cover.resource_type !== 'image') {
            throw Object.assign(new Error('Capa pública inválida.'), { statusCode: 400 })
          }
        }
        update.cover_media_id = body.coverMediaId
      }
      if (body.personalizationSchema !== undefined) update.personalization_schema = validObject(body.personalizationSchema)
      if (body.funnelMode !== undefined) {
        if (!['full_preview_before_payment', 'partial_preview_before_payment', 'demo_then_generate', 'personalized_audio_demo'].includes(body.funnelMode)) {
          throw Object.assign(new Error('Modo de funil inválido.'), { statusCode: 400 })
        }
        update.funnel_mode = body.funnelMode
      }
      if (body.status !== undefined) {
        if (!['draft', 'published', 'archived'].includes(body.status)) throw Object.assign(new Error('Status inválido.'), { statusCode: 400 })
        if (body.status === 'published') {
          if (current.product_type !== 'video') throw Object.assign(new Error('Este formato ainda não possui processamento ativo.'), { statusCode: 409 })
          const { data: template } = await db.from('templates').select('id')
            .eq('product_id', productId).eq('status', 'published').limit(1).maybeSingle()
          if (!template) throw Object.assign(new Error('Publique modelo pronto antes do produto.'), { statusCode: 409 })
        }
        update.status = body.status
      }
      const { data, error } = await db.from('products').update(update).eq('id', productId).select('*').single()
      if (error) sendJson(response, 400, { error: 'Não foi possível atualizar o produto.' })
      else sendJson(response, 200, data)
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Dados inválidos.' })
    }
    return true
  }

  async function handleAdminMediaList(response, url) {
    const db = await database(response)
    if (!db) return true
    let query = db.from('media_assets').select('id,category,resource_type,delivery_type,access_level,format,size_bytes,width,height,duration_seconds,order_id,template_id,created_at')
      .order('created_at', { ascending: false }).limit(100)
    const category = url.searchParams.get('category')
    if (category) {
      if (!new Set([...adminMediaCategories, 'order_photo', 'order_audio', 'order_preview', 'order_thumbnail', 'order_final']).has(category)) {
        sendJson(response, 400, { error: 'Filtro inválido.' })
        return true
      }
      query = query.eq('category', category)
    }
    const type = url.searchParams.get('type')
    if (type) {
      if (!['image', 'video', 'raw'].includes(type)) {
        sendJson(response, 400, { error: 'Filtro inválido.' })
        return true
      }
      query = query.eq('resource_type', type)
    }
    const { data, error } = await query
    if (error) sendJson(response, 503, { error: 'Biblioteca indisponível.' })
    else sendJson(response, 200, data)
    return true
  }

  async function handleAdminOrders(response, url) {
    const db = await database(response)
    if (!db) return true
    let query = db.from('orders').select('id,public_id,product_id,template_id,template_version,amount_cents,production_status,payment_status,expires_at,created_at')
      .order('created_at', { ascending: false }).limit(100)
    const productionStatus = url.searchParams.get('productionStatus')
    if (productionStatus) {
      if (!['draft', 'queued', 'processing', 'preview_ready', 'paid', 'completed', 'failed', 'cancelled', 'expired'].includes(productionStatus)) {
        sendJson(response, 400, { error: 'Filtro inválido.' })
        return true
      }
      query = query.eq('production_status', productionStatus)
    }
    const { data, error } = await query
    if (error) sendJson(response, 503, { error: 'Pedidos indisponíveis.' })
    else sendJson(response, 200, data)
    return true
  }

  async function handleAdminStoreOrders(response, url) {
    const db = await database(response)
    if (!db) return true
    let query = db.from('store_orders')
      .select('id,public_id,generation_id,generation_order_id,product_name,amount_cents,payment_status,production_status,production_progress,production_stage,production_error,final_asset_id,syncpay_reference_id,customer_email,personalization,created_at')
      .order('created_at', { ascending: false }).limit(200)
    if (url.searchParams.get('product') === 'video') query = query.eq('product_slug', 'video-papai-noel')
    const { data, error } = await query
    if (error) sendJson(response, 503, { error: 'Pedidos de venda indisponíveis.' })
    else sendJson(response, 200, data)
    return true
  }

  async function handleAdminStoreOrderMedia(response, publicId) {
    if (!publicIdPattern.test(publicId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data: order, error: orderError } = await db.from('store_orders')
      .select('id,generation_order_id,final_asset_id').eq('public_id', publicId.toLowerCase()).maybeSingle()
    if (orderError || !order) {
      sendJson(response, 404, { error: 'Pedido não encontrado.' })
      return true
    }
    if (!order.generation_order_id) {
      sendJson(response, 200, { audio: [], final: null })
      return true
    }
    const { data: assets, error } = await db.from('media_assets')
      .select('id,category,format,metadata,created_at,cloudinary_public_id,resource_type,delivery_type,access_level')
      .eq('order_id', order.generation_order_id).in('category', ['order_audio', 'order_final'])
      .order('created_at', { ascending: true })
    if (error) {
      sendJson(response, 503, { error: 'Arquivos do pedido indisponíveis.' })
      return true
    }
    const withUrl = (asset) => {
      try {
        return { ...asset, temporaryUrl: media.createTemporaryUrl({
          publicId: asset.cloudinary_public_id,
          resourceType: asset.resource_type,
          deliveryType: asset.delivery_type,
          accessLevel: asset.access_level,
          format: asset.format,
        }, 900) }
      } catch {
        return { ...asset, temporaryUrl: null }
      }
    }
    const final = assets.find((asset) => asset.id === order.final_asset_id && asset.category === 'order_final')
    sendJson(response, 200, {
      audio: assets.filter((asset) => asset.category === 'order_audio').map(withUrl),
      final: final ? withUrl(final) : null,
    })
    return true
  }

  async function handleRetryStoreVideo(response, publicId) {
    if (!publicIdPattern.test(publicId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data: order } = await db.from('store_orders')
      .select('id,payment_status,production_status,final_asset_id').eq('public_id', publicId.toLowerCase()).maybeSingle()
    if (!order || order.payment_status !== 'completed') {
      sendJson(response, 404, { error: 'Pedido pago não encontrado.' })
      return true
    }
    if (!['failed', 'received'].includes(order.production_status) || order.final_asset_id) {
      sendJson(response, 409, { error: 'Reprocessamento seguro indisponível neste estado.' })
      return true
    }
    const { data: heartbeat } = await db.from('app_settings').select('value,updated_at')
      .eq('setting_key', 'render_worker_heartbeat').maybeSingle()
    const heartbeatAt = Date.parse(heartbeat?.updated_at ?? '')
    if (!Number.isFinite(heartbeatAt) || Date.now() - heartbeatAt > 45_000
        || typeof heartbeat?.value?.workerId !== 'string') {
      sendJson(response, 409, { error: 'Worker FFmpeg offline. Envie arquivo final manualmente ou tente depois.' })
      return true
    }
    const { data, error } = await db.rpc('enqueue_store_video_generation', { p_store_order_id: order.id })
    if (error) {
      const knownError = /published_video_template_required|video_template_scenes_not_ready/.test(error.message ?? '')
      sendJson(response, knownError ? 409 : 503, {
        error: knownError ? 'Publique modelo com quatro cenas e mídias prontas antes de reprocessar.' : 'Pedido não entrou na fila de produção.',
      })
      return true
    }
    sendJson(response, 200, data)
    return true
  }

  async function handleApproveStoreVideo(response, publicId) {
    if (!publicIdPattern.test(publicId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data: order } = await db.from('store_orders').select('id,payment_status,final_asset_id')
      .eq('public_id', publicId.toLowerCase()).maybeSingle()
    if (!order || order.payment_status !== 'completed' || !order.final_asset_id) {
      sendJson(response, 409, { error: 'Envie um MP4 final antes de aprovar a entrega.' })
      return true
    }
    const { data, error } = await db.rpc('approve_store_video_delivery', { p_store_order_id: order.id })
    if (error) sendJson(response, 409, { error: 'Aprovação não concluída. Confira arquivo privado e pagamento.' })
    else sendJson(response, 200, data)
    return true
  }

  async function handleSettings(request, response, method) {
    const db = await database(response)
    if (!db) return true
    if (method === 'GET') {
      const { data, error } = await db.from('app_settings').select('setting_key,value,is_public,updated_at').order('setting_key')
      if (error) sendJson(response, 503, { error: 'Configurações indisponíveis.' })
      else sendJson(response, 200, data)
      return true
    }

    try {
      const body = await readJson(request)
      const allowedNumbers = {
        daily_budget_cents: [0, 100000000],
        monthly_budget_cents: [0, 1000000000],
        daily_generations_per_visitor: [1, 20],
        preview_generation_estimate_usd: [0, 10000],
        preview_ttl_hours: [1, 168],
        unpaid_output_ttl_hours: [1, 720],
        paid_media_retention_days: [1, 3650],
        photo_staging_ttl_minutes: [5, 1440],
      }
      const updates = []
      for (const [key, value] of Object.entries(body)) {
        if (key === 'generation_enabled' || key === 'checkout_enabled') {
          if (value !== false) throw Object.assign(new Error(`${key} cannot be enabled before integrations are validated.`), { statusCode: 409 })
          updates.push([key, false])
          continue
        }
        if (key === 'maintenance_mode') {
          if (typeof value !== 'boolean') throw Object.assign(new Error('Valor de manutenção inválido.'), { statusCode: 400 })
          updates.push([key, value])
          continue
        }
        const limits = allowedNumbers[key]
        if (!limits || typeof value !== 'number' || !Number.isFinite(value) || value < limits[0] || value > limits[1]) {
          throw Object.assign(new Error('Configuração inválida.'), { statusCode: 400 })
        }
        updates.push([key, value])
      }
      if (!updates.length) throw Object.assign(new Error('Nenhuma configuração válida.'), { statusCode: 400 })
      const results = await Promise.all(updates.map(([setting_key, value]) => db.from('app_settings')
        .update({ value, updated_at: new Date().toISOString() }).eq('setting_key', setting_key)))
      if (results.some((result) => result.error)) sendJson(response, 503, { error: 'Configurações não foram salvas.' })
      else sendJson(response, 200, { updated: updates.map(([key]) => key) })
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Dados inválidos.' })
    }
    return true
  }

  async function handleAdminTemplates(response) {
    const db = await database(response)
    if (!db) return true
    const { data: templates, error } = await db.from('templates').select('*').order('slug').order('version', { ascending: false })
    if (error) {
      sendJson(response, 503, { error: 'Modelos indisponíveis.' })
      return true
    }
    const ids = templates.map((template) => template.id)
    let scenes = []
    if (ids.length) {
      const result = await db.from('template_scenes').select('*').in('template_id', ids).order('scene_order')
      if (result.error) {
        sendJson(response, 503, { error: 'Cenas indisponíveis.' })
        return true
      }
      scenes = result.data
    }
    sendJson(response, 200, templates.map((template) => ({
      ...template,
      scenes: scenes.filter((scene) => scene.template_id === template.id),
    })))
    return true
  }

  async function handleTemplatePreview(response, templateId) {
    if (!uuidPattern.test(templateId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data: template, error: templateError } = await db.from('templates').select('*').eq('id', templateId).maybeSingle()
    if (templateError || !template) {
      sendJson(response, 404, { error: 'Modelo não encontrado.' })
      return true
    }
    const { data: scenes, error } = await db.from('template_scenes').select('*').eq('template_id', templateId).order('scene_order')
    if (error || !scenes?.length) {
      sendJson(response, 409, { error: 'Modelo ainda não tem cenas para prévia.' })
      return true
    }
    try {
      const previewScenes = []
      for (const scene of scenes) {
        const video = await validateTemplateAsset(db, scene.video_base_asset_id, templateId, 'template_scene')
        if (!video || video.resource_type !== 'video' || video.access_level !== 'private') {
          throw Object.assign(new Error('Vídeo-base privado obrigatório para prévia.'), { statusCode: 409 })
        }
        const sceneResult = {
          id: scene.id,
          name: scene.name,
          sceneKind: scene.scene_kind,
          durationSeconds: scene.duration_seconds,
          videoUrl: media.createTemporaryUrl({
            publicId: video.cloudinary_public_id,
            resourceType: video.resource_type,
            deliveryType: video.delivery_type,
            accessLevel: video.access_level,
            format: video.format,
          }, 180),
          dynamicTextTemplate: scene.dynamic_text_template,
          narrationTemplate: scene.narration_template ?? null,
          fixedText: scene.fixed_text,
          overlaySettings: scene.overlay_settings,
          transitionSettings: scene.transition_settings,
        }
        if (scene.fixed_audio_asset_id) {
          const audio = await validateTemplateAsset(db, scene.fixed_audio_asset_id, templateId, 'template_audio')
          if (!audio || audio.access_level !== 'private' || audio.resource_type !== 'video') {
            throw Object.assign(new Error('Áudio fixo privado inválido.'), { statusCode: 409 })
          }
          sceneResult.audioUrl = media.createTemporaryUrl({
            publicId: audio.cloudinary_public_id,
            resourceType: audio.resource_type,
            deliveryType: audio.delivery_type,
            accessLevel: audio.access_level,
            format: audio.format,
          }, 180)
        }
        const musicId = scene.audio_settings?.music_asset_id
        if (musicId) {
          const music = await validateTemplateAsset(db, musicId, templateId, 'template_music')
          if (!music || music.access_level !== 'private' || music.resource_type !== 'video') {
            throw Object.assign(new Error('Música privada inválida.'), { statusCode: 409 })
          }
          sceneResult.musicUrl = media.createTemporaryUrl({
            publicId: music.cloudinary_public_id,
            resourceType: music.resource_type,
            deliveryType: music.delivery_type,
            accessLevel: music.access_level,
            format: music.format,
          }, 180)
        }
        previewScenes.push(sceneResult)
      }
      sendJson(response, 200, {
        template: { id: template.id, name: template.name, version: template.version, renderSettings: template.render_settings ?? {} },
        scenes: previewScenes,
        previewMode: 'browser_storyboard_not_final_render',
        expiresInSeconds: 180,
      })
    } catch (previewError) {
      sendJson(response, previewError.statusCode ?? 503, {
        error: previewError.statusCode ? previewError.message : 'Prévia temporariamente indisponível.',
      })
    }
    return true
  }

  async function handleCreateTemplate(request, response) {
    const db = await database(response)
    if (!db) return true
    try {
      const body = await readJson(request)
      const slug = cleanText(body.slug, 100, { required: true })
      const name = cleanText(body.name, 160, { required: true })
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw Object.assign(new Error('Slug inválido.'), { statusCode: 400 })
      const row = {
        slug,
        name,
        description: cleanText(body.description, 2000),
        category: cleanText(body.category, 80) || 'seasonal',
        product_id: body.productId && uuidPattern.test(body.productId) ? body.productId : null,
        character_id: body.characterId && uuidPattern.test(body.characterId) ? body.characterId : null,
        voice_id: body.voiceId && uuidPattern.test(body.voiceId) ? body.voiceId : null,
        status: 'draft',
        version: 1,
        personalization_schema: validObject(body.personalizationSchema),
        render_settings: validateRenderSettings(body.renderSettings ?? {}),
      }
      if (body.productId && !row.product_id) throw Object.assign(new Error('Produto inválido.'), { statusCode: 400 })
      const { data, error } = await db.from('templates').insert(row).select('*').single()
      if (error) {
        sendJson(response, error.code === '23505' ? 409 : 400, { error: 'Não foi possível criar o modelo.' })
      } else sendJson(response, 201, data)
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Dados inválidos.' })
    }
    return true
  }

  async function handleDuplicateTemplate(response, templateId) {
    if (!uuidPattern.test(templateId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data, error } = await db.rpc('duplicate_template_version', { p_template_id: templateId })
    if (error) sendJson(response, 409, { error: 'Não foi possível duplicar o modelo.' })
    else sendJson(response, 201, data)
    return true
  }

  async function handleUpdateTemplate(request, response, templateId) {
    if (!uuidPattern.test(templateId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data: current, error: currentError } = await db.from('templates').select('*').eq('id', templateId).maybeSingle()
    if (currentError || !current) {
      sendJson(response, 404, { error: 'Modelo não encontrado.' })
      return true
    }
    try {
      const body = await readJson(request)
      if (current.status === 'published') {
        if (body.status !== 'disabled' || Object.keys(body).some((key) => key !== 'status')) {
          sendJson(response, 409, { error: 'Duplique modelo publicado para criar uma nova versão.' })
          return true
        }
        const { data, error } = await db.from('templates').update({ status: 'disabled' })
          .eq('id', templateId).select('*').single()
        if (error) sendJson(response, 503, { error: 'Modelo não foi desativado.' })
        else sendJson(response, 200, data)
        return true
      }
      const update = {}
      if (body.name !== undefined) update.name = cleanText(body.name, 160, { required: true })
      if (body.description !== undefined) update.description = cleanText(body.description, 2000)
      if (body.category !== undefined) update.category = cleanText(body.category, 80, { required: true })
      if (body.productId !== undefined) update.product_id = body.productId === null ? null : body.productId
      if (body.characterId !== undefined) update.character_id = body.characterId === null ? null : body.characterId
      if (body.voiceId !== undefined) update.voice_id = body.voiceId === null ? null : body.voiceId
      if (body.coverMediaId !== undefined) update.cover_media_id = body.coverMediaId
      if (body.demoMediaId !== undefined) update.demo_media_id = body.demoMediaId
      if (body.personalizationSchema !== undefined) update.personalization_schema = validObject(body.personalizationSchema)
      if (body.renderSettings !== undefined) update.render_settings = validateRenderSettings(body.renderSettings)
      if (body.status !== undefined) {
        if (!['draft', 'disabled'].includes(body.status)) throw Object.assign(new Error('Status inválido.'), { statusCode: 400 })
        update.status = body.status
      }
      for (const key of ['product_id', 'character_id', 'voice_id', 'cover_media_id', 'demo_media_id']) {
        if (update[key] !== undefined && update[key] !== null && !uuidPattern.test(update[key])) {
          throw Object.assign(new Error('Referência inválida.'), { statusCode: 400 })
        }
      }
      if (update.cover_media_id) {
        const cover = await validateTemplateAsset(db, update.cover_media_id, templateId, 'template_cover')
        if (cover.access_level !== 'public' || cover.resource_type !== 'image') {
          throw Object.assign(new Error('Capa inválida.'), { statusCode: 400 })
        }
      }
      if (update.demo_media_id) {
        const demo = await validateTemplateAsset(db, update.demo_media_id, templateId, 'template_demo')
        if (demo.access_level !== 'public' || demo.resource_type !== 'video') {
          throw Object.assign(new Error('Demonstração inválida.'), { statusCode: 400 })
        }
      }
      const { data, error } = await db.from('templates').update(update).eq('id', templateId).select('*').single()
      if (error) sendJson(response, 400, { error: 'Não foi possível atualizar o modelo.' })
      else sendJson(response, 200, data)
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Dados inválidos.' })
    }
    return true
  }

  async function handlePublishTemplate(response, templateId) {
    if (!uuidPattern.test(templateId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data: template, error: templateError } = await db.from('templates').select('*').eq('id', templateId).maybeSingle()
    if (templateError || !template) {
      sendJson(response, 404, { error: 'Modelo não encontrado.' })
      return true
    }
    if (!template.product_id) {
      sendJson(response, 409, { error: 'Associe produto antes de publicar.' })
      return true
    }
    const { data: product } = await db.from('products').select('id').eq('id', template.product_id).maybeSingle()
    const { data: scenes, error: sceneError } = await db.from('template_scenes').select('*').eq('template_id', templateId).order('scene_order')
    const requiredSceneCount = Number(template.render_settings?.requiredSceneCount ?? 1)
    if (!product || sceneError || !scenes?.length || !Number.isInteger(requiredSceneCount)
        || scenes.length < requiredSceneCount
        || scenes.some((scene) => scene.scene_status !== 'ready' || !scene.video_base_asset_id)) {
      sendJson(response, 409, { error: 'Modelo exige produto associado, mínimo de cenas configurado e mídia obrigatória pronta.' })
      return true
    }
    let character = null
    if (template.character_id) {
      const { data, error } = await db.from('characters').select('id,voice_id,status').eq('id', template.character_id).maybeSingle()
      character = data
      if (error || character?.status !== 'published') {
        sendJson(response, 409, { error: 'Personagem associado precisa estar publicado com referência privada e voz ativa.' })
        return true
      }
    }
    let requiresPersonalizedVoice = false
    for (const scene of scenes) {
      if (scene.customization_types.includes('lip_sync')) {
        sendJson(response, 409, { error: 'Sincronização labial automática não está implementada.' })
        return true
      }
      const asset = await validateTemplateAsset(db, scene.video_base_asset_id, templateId, 'template_scene')
      if (!asset || asset.resource_type !== 'video' || asset.access_level !== 'private') {
        sendJson(response, 409, { error: 'Cada cena precisa de vídeo-base privado válido.' })
        return true
      }
      if (scene.dynamic_text_template && !validateTextTemplate(scene.dynamic_text_template)) {
        sendJson(response, 409, { error: 'Variáveis de texto inválidas em uma cena.' })
        return true
      }
      const uploadedNarration = scene.customization_types.includes('dynamic_audio')
        && scene.audio_settings?.narrationSource === 'uploaded'
      if (scene.customization_types.includes('dynamic_audio') && !uploadedNarration
          && (!scene.narration_template || !validateTextTemplate(scene.narration_template, 2000)
            || !/{{\s*nome\s*}}/.test(scene.narration_template))) {
        sendJson(response, 409, { error: `Cena “${scene.name}” precisa de texto válido com {{nome}} para narração personalizada.` })
        return true
      }
      if (scene.scene_kind === 'fixed_audio' || uploadedNarration) {
        const fixedAudio = await validateTemplateAsset(db, scene.fixed_audio_asset_id, templateId, 'template_audio')
        if (!fixedAudio || fixedAudio.resource_type !== 'video' || fixedAudio.access_level !== 'private') {
          sendJson(response, 409, { error: `Cena “${scene.name}” exige MP3 privado para narração enviada.` })
          return true
        }
      }
      if (scene.customization_types.includes('dynamic_audio') && !uploadedNarration) {
        requiresPersonalizedVoice = true
      }
      const musicId = scene.audio_settings?.music_asset_id
      if (musicId) {
        const music = await validateTemplateAsset(db, musicId, templateId, 'template_music')
        if (!music || music.resource_type !== 'video' || music.access_level !== 'private') {
          sendJson(response, 409, { error: `Cena “${scene.name}” usa música inválida.` })
          return true
        }
      }
    }
    if (requiresPersonalizedVoice) {
      let voiceId = template.voice_id
      if (!voiceId && character) voiceId = character.voice_id
      const { data: voice } = voiceId
        ? await db.from('voices').select('id,status,provider,voice_id,model_id').eq('id', voiceId).maybeSingle()
        : { data: null }
      if (!voice || voice.status !== 'active' || voice.provider !== officialVoice.provider
          || voice.voice_id !== officialVoice.voiceId || voice.model_id !== officialVoice.modelId) {
        sendJson(response, 409, { error: 'Use a voz oficial Begonsi com o modelo eleven_v4.' })
        return true
      }
    }
    const totalDuration = scenes.reduce((sum, scene) => sum + Number(scene.duration_seconds), 0)
    const { data, error } = await db.from('templates').update({
      status: 'published', duration_seconds: totalDuration,
    }).eq('id', templateId).select('*').single()
    if (error) sendJson(response, 503, { error: 'Publicação não concluída.' })
    else sendJson(response, 200, data)
    return true
  }

  async function handleCreateScene(request, response, templateId) {
    if (!uuidPattern.test(templateId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data: template } = await db.from('templates').select('id,status').eq('id', templateId).maybeSingle()
    if (!template || template.status === 'published') {
      sendJson(response, template ? 409 : 404, { error: 'Modelo não pode ser editado.' })
      return true
    }
    try {
      const body = await readJson(request)
      const name = cleanText(body.name, 120, { required: true })
      const duration = Number(body.durationSeconds)
      const trimStart = Number(body.trimStartSeconds ?? 0)
      const trimEnd = body.trimEndSeconds === null || body.trimEndSeconds === undefined ? null : Number(body.trimEndSeconds)
      const types = Array.isArray(body.customizationTypes) ? body.customizationTypes : ['fixed']
      const sceneKind = body.sceneKind ?? (types.includes('dynamic_audio') ? 'personalized_audio' : 'standard')
      if (!Number.isFinite(duration) || duration <= 0 || duration > 3600 || !Number.isFinite(trimStart) || trimStart < 0
          || (trimEnd !== null && (!Number.isFinite(trimEnd) || trimEnd <= trimStart))
          || !types.length || types.some((type) => !customizationTypes.has(type)) || !sceneKinds.has(sceneKind)) {
        throw Object.assign(new Error('Cena inválida.'), { statusCode: 400 })
      }
      const video = await validateTemplateAsset(db, body.videoBaseAssetId, templateId, 'template_scene')
      const audio = await validateTemplateAsset(db, body.fixedAudioAssetId, templateId,
        ['template_audio', 'template_music'].includes(body.audioCategory) ? body.audioCategory : 'template_audio')
      const sceneStatus = body.sceneStatus === 'ready' && video?.resource_type === 'video' ? 'ready' : 'draft'
      const { data: lastScene } = await db.from('template_scenes').select('scene_order').eq('template_id', templateId)
        .order('scene_order', { ascending: false }).limit(1).maybeSingle()
      const row = {
        template_id: templateId,
        scene_order: (lastScene?.scene_order ?? -1) + 1,
        name,
        scene_kind: sceneKind,
        duration_seconds: duration,
        trim_start_seconds: trimStart,
        trim_end_seconds: trimEnd,
        customization_types: types,
        video_base_asset_id: video?.id ?? null,
        fixed_text: body.fixedText === undefined ? null : cleanText(body.fixedText, 2000),
        dynamic_text_template: body.dynamicTextTemplate === undefined ? null : cleanText(body.dynamicTextTemplate, 1000),
        narration_template: body.narrationTemplate === undefined ? null : cleanText(body.narrationTemplate, 2000),
        fixed_audio_asset_id: audio?.id ?? null,
        audio_settings: validateAudioSettings(body.audioSettings),
        overlay_settings: validObject(body.overlaySettings),
        transition_settings: validObject(body.transitionSettings),
        scene_status: sceneStatus,
      }
      if (row.dynamic_text_template && !validateTextTemplate(row.dynamic_text_template)) {
        throw Object.assign(new Error('Template de texto inválido.'), { statusCode: 400 })
      }
      if (row.narration_template && !validateTextTemplate(row.narration_template, 2000)) {
        throw Object.assign(new Error('Texto de narração inválido.'), { statusCode: 400 })
      }
      const { data, error } = await db.from('template_scenes').insert(row).select('*').single()
      if (error) sendJson(response, 400, { error: 'Não foi possível criar a cena.' })
      else sendJson(response, 201, data)
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Dados inválidos.' })
    }
    return true
  }

  async function handleReorderScenes(request, response, templateId) {
    if (!uuidPattern.test(templateId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data: template } = await db.from('templates').select('status').eq('id', templateId).maybeSingle()
    if (!template || template.status === 'published') {
      sendJson(response, template ? 409 : 404, { error: 'Modelo não pode ser editado.' })
      return true
    }
    try {
      const body = await readJson(request)
      if (!Array.isArray(body.sceneIds) || body.sceneIds.length > 100
          || body.sceneIds.some((id) => !uuidPattern.test(id))) {
        throw Object.assign(new Error('Ordem de cenas inválida.'), { statusCode: 400 })
      }
      const { error } = await db.rpc('reorder_template_scenes', {
        p_template_id: templateId,
        p_scene_ids: body.sceneIds,
      })
      if (error) sendJson(response, 409, { error: 'Ordem não foi alterada.' })
      else sendJson(response, 204, {})
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Dados inválidos.' })
    }
    return true
  }

  async function handleUpdateScene(request, response, sceneId) {
    if (!uuidPattern.test(sceneId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data: current } = await db.from('template_scenes').select('*').eq('id', sceneId).maybeSingle()
    if (!current) {
      sendJson(response, 404, { error: 'Cena não encontrada.' })
      return true
    }
    const { data: template } = await db.from('templates').select('status').eq('id', current.template_id).maybeSingle()
    if (!template || template.status === 'published') {
      sendJson(response, 409, { error: 'Duplique modelo publicado para editar cenas.' })
      return true
    }

    try {
      const body = await readJson(request)
      const update = {}
      if (body.name !== undefined) update.name = cleanText(body.name, 120, { required: true })
      if (body.durationSeconds !== undefined) {
        const duration = Number(body.durationSeconds)
        if (!Number.isFinite(duration) || duration <= 0 || duration > 3600) throw Object.assign(new Error('Duração inválida.'), { statusCode: 400 })
        update.duration_seconds = duration
      }
      if (body.trimStartSeconds !== undefined) {
        const trimStart = Number(body.trimStartSeconds)
        if (!Number.isFinite(trimStart) || trimStart < 0) throw Object.assign(new Error('Corte inválido.'), { statusCode: 400 })
        update.trim_start_seconds = trimStart
      }
      if (body.trimEndSeconds !== undefined) {
        const trimEnd = body.trimEndSeconds === null ? null : Number(body.trimEndSeconds)
        if (trimEnd !== null && (!Number.isFinite(trimEnd) || trimEnd <= (update.trim_start_seconds ?? current.trim_start_seconds))) {
          throw Object.assign(new Error('Corte inválido.'), { statusCode: 400 })
        }
        update.trim_end_seconds = trimEnd
      }
      if (body.customizationTypes !== undefined) {
        if (!Array.isArray(body.customizationTypes) || !body.customizationTypes.length
            || body.customizationTypes.some((type) => !customizationTypes.has(type))) {
          throw Object.assign(new Error('Tipo de personalização inválido.'), { statusCode: 400 })
        }
        update.customization_types = body.customizationTypes
      }
      if (body.sceneKind !== undefined) {
        if (!sceneKinds.has(body.sceneKind)) throw Object.assign(new Error('Tipo de cena inválido.'), { statusCode: 400 })
        update.scene_kind = body.sceneKind
      }
      const videoId = body.videoBaseAssetId === undefined ? current.video_base_asset_id : body.videoBaseAssetId
      if (videoId !== null) {
        const video = await validateTemplateAsset(db, videoId, current.template_id, 'template_scene')
        if (video.resource_type !== 'video' || video.access_level !== 'private') throw Object.assign(new Error('Vídeo inválido.'), { statusCode: 400 })
      }
      if (body.videoBaseAssetId !== undefined) update.video_base_asset_id = videoId

      const audioId = body.fixedAudioAssetId === undefined ? current.fixed_audio_asset_id : body.fixedAudioAssetId
      if (audioId !== null) {
        if (!uuidPattern.test(audioId)) throw Object.assign(new Error('Áudio inválido.'), { statusCode: 400 })
        const audio = await getMediaRecord(db, audioId)
        if (!audio || audio.template_id !== current.template_id
            || !['template_audio', 'template_music'].includes(audio.category)
            || audio.resource_type !== 'video' || audio.access_level !== 'private') {
          throw Object.assign(new Error('Áudio inválido.'), { statusCode: 400 })
        }
      }
      if (body.fixedAudioAssetId !== undefined) update.fixed_audio_asset_id = audioId

      if (body.fixedText !== undefined) update.fixed_text = body.fixedText === null ? null : cleanText(body.fixedText, 2000)
      if (body.dynamicTextTemplate !== undefined) {
        update.dynamic_text_template = body.dynamicTextTemplate === null ? null : cleanText(body.dynamicTextTemplate, 1000)
        if (update.dynamic_text_template && !validateTextTemplate(update.dynamic_text_template)) {
          throw Object.assign(new Error('Template de texto inválido.'), { statusCode: 400 })
        }
      }
      if (body.narrationTemplate !== undefined) {
        update.narration_template = body.narrationTemplate === null ? null : cleanText(body.narrationTemplate, 2000)
        if (update.narration_template && !validateTextTemplate(update.narration_template, 2000)) {
          throw Object.assign(new Error('Texto de narração inválido.'), { statusCode: 400 })
        }
      }
      if (body.audioSettings !== undefined) update.audio_settings = validateAudioSettings(body.audioSettings)
      if (body.overlaySettings !== undefined) update.overlay_settings = validObject(body.overlaySettings)
      if (body.transitionSettings !== undefined) update.transition_settings = validObject(body.transitionSettings)
      if (body.sceneStatus !== undefined) {
        if (!['draft', 'ready', 'disabled'].includes(body.sceneStatus)) throw Object.assign(new Error('Status inválido.'), { statusCode: 400 })
        if (body.sceneStatus === 'ready' && !videoId) throw Object.assign(new Error('Vídeo-base obrigatório.'), { statusCode: 400 })
        update.scene_status = body.sceneStatus
      }

      const { data, error } = await db.from('template_scenes').update(update).eq('id', sceneId).select('*').single()
      if (error) sendJson(response, 400, { error: 'Não foi possível atualizar a cena.' })
      else sendJson(response, 200, data)
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Dados inválidos.' })
    }
    return true
  }

  async function handleDeleteScene(response, sceneId) {
    if (!uuidPattern.test(sceneId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data: scene } = await db.from('template_scenes').select('id,template_id').eq('id', sceneId).maybeSingle()
    if (!scene) {
      sendJson(response, 404, { error: 'Cena não encontrada.' })
      return true
    }
    const { data: template } = await db.from('templates').select('status').eq('id', scene.template_id).maybeSingle()
    if (!template || template.status === 'published') {
      sendJson(response, 409, { error: 'Duplique modelo publicado para remover cenas.' })
      return true
    }
    const { error } = await db.from('template_scenes').delete().eq('id', sceneId)
    if (error) sendJson(response, 409, { error: 'Cena não foi removida.' })
    else sendJson(response, 200, { deleted: true })
    return true
  }

  async function handleAdminMediaSignature(request, response) {
    const adminIp = request.socket.remoteAddress ?? 'unknown'
    if (!allowRateLimit(`admin-signature:${adminIp}`, 200, 60 * 60 * 1000)) {
      sendJson(response, 429, { error: 'Limite de assinaturas de upload atingido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    try {
      const body = await readJson(request)
      const context = await resolveAdminMediaContext(db, body)
      const signature = media.createSignedUpload({
        category: context.category,
        orderId: context.orderId,
        templateId: context.templateId,
        version: context.version,
        sceneId: context.sceneId,
      })
      sendJson(response, 200, signature)
    } catch (error) {
      sendJson(response, error.statusCode ?? 503, { error: error.statusCode ? error.message : 'Assinatura de upload indisponível.' })
    }
    return true
  }

  async function handleAdminMediaComplete(request, response) {
    const adminIp = request.socket.remoteAddress ?? 'unknown'
    if (!allowRateLimit(`admin-upload-complete:${adminIp}`, 200, 60 * 60 * 1000)) {
      sendJson(response, 429, { error: 'Limite de uploads administrativos atingido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    let cloudAsset
    try {
      const body = await readJson(request)
      if (typeof body.publicId !== 'string' || body.publicId.length > 300
          || !/^(?:[a-z0-9_-]+\/)*[a-f\d-]{36}$/i.test(body.publicId)) {
        throw Object.assign(new Error('Identificador de upload inválido.'), { statusCode: 400 })
      }
      const context = await resolveAdminMediaContext(db, body)
      cloudAsset = await media.inspectSignedUpload({
        publicId: body.publicId,
        category: context.category,
        orderId: context.orderId,
        templateId: context.templateId,
        version: context.version,
        metadata: context.sceneId ? { sceneId: context.sceneId } : {},
      })
      const data = await registerAdminMedia(db, cloudAsset, context)
      sendJson(response, 201, { ...data, publicUrl: cloudAsset.publicUrl })
    } catch (error) {
      if (cloudAsset) {
        try { await media.deleteAsset(cloudAsset) } catch {}
      }
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Upload do Cloudinary não foi validado.' })
    }
    return true
  }

  async function handleAdminMediaUpload(request, response) {
    const db = await database(response)
    if (!db) return true
    const adminIp = request.socket.remoteAddress ?? 'unknown'
    if (!allowRateLimit(`admin-media:${adminIp}`, 20, 60 * 60 * 1000)) {
      sendJson(response, 429, { error: 'Limite de uploads administrativos atingido.' })
      return true
    }
    let upload
    let cloudAsset
    try {
      upload = await parseMultipartFile(request, Number(env.MEDIA_MAX_UPLOAD_BYTES ?? 262144000), [
        'category', 'templateId', 'version', 'characterId', 'storeOrderCode', 'sceneId',
      ])
      const context = await resolveAdminMediaContext(db, upload.fields)
      cloudAsset = await media.uploadFile({
        path: upload.filePath,
        category: context.category,
        orderId: context.orderId,
        templateId: context.templateId,
        version: context.version,
        metadata: context.sceneId ? { sceneId: context.sceneId } : {},
      })
      const data = await registerAdminMedia(db, cloudAsset, context)
      if (context.characterId) {
        const { data: lastReference } = await db.from('character_reference_assets').select('sort_order')
          .eq('character_id', context.characterId).order('sort_order', { ascending: false }).limit(1).maybeSingle()
        const { error: referenceError } = await db.from('character_reference_assets').insert({
          character_id: context.characterId,
          media_asset_id: data.id,
          sort_order: (lastReference?.sort_order ?? -1) + 1,
        })
        if (referenceError) {
          await db.from('media_assets').delete().eq('id', data.id)
          await media.deleteAsset(cloudAsset)
          sendJson(response, 503, { error: 'Referência não foi associada ao personagem.' })
          return true
        }
      }
      sendJson(response, 201, { ...data, publicUrl: cloudAsset.publicUrl })
    } catch (error) {
      if (cloudAsset) {
        try { await media.deleteAsset(cloudAsset) } catch {}
      }
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Arquivo não aceito.' })
    } finally {
      if (upload) await upload.cleanup()
    }
    return true
  }

  async function handleAdminMediaMetadata(response, assetId) {
    if (!uuidPattern.test(assetId)) {
      sendJson(response, 400, { error: 'Identificador inválido.' })
      return true
    }
    const db = await database(response)
    if (!db) return true
    const { data: row, error } = await db.from('media_assets').select('*').eq('id', assetId).maybeSingle()
    if (error || !row) {
      sendJson(response, 404, { error: 'Arquivo não encontrado.' })
      return true
    }
    try {
      const metadata = await media.getMetadata({
        publicId: row.cloudinary_public_id,
        resourceType: row.resource_type,
        deliveryType: row.delivery_type,
      })
      const responseBody = {
        id: row.id,
        category: row.category,
        accessLevel: row.access_level,
        format: metadata.format,
        sizeBytes: metadata.bytes,
        width: metadata.width ?? null,
        height: metadata.height ?? null,
        durationSeconds: metadata.duration ?? null,
      }
      if (row.access_level === 'public') {
        responseBody.url = media.createPublicUrl({
          publicId: row.cloudinary_public_id,
          resourceType: row.resource_type,
          deliveryType: row.delivery_type,
          accessLevel: row.access_level,
          format: row.format,
        })
      } else {
        responseBody.temporaryUrl = media.createTemporaryUrl({
          publicId: row.cloudinary_public_id,
          resourceType: row.resource_type,
          deliveryType: row.delivery_type,
          accessLevel: row.access_level,
          format: row.format,
        })
      }
      sendJson(response, 200, responseBody)
    } catch {
      sendJson(response, 503, { error: 'Metadados de mídia indisponíveis.' })
    }
    return true
  }

  async function handle(request, response, url) {
    const { pathname } = url
    if (pathname === '/api/catalog' && request.method === 'GET') return handleCatalog(response)
    if (pathname === '/api/orders' && request.method === 'POST') return handleCreateOrder(request, response)
    if (pathname === '/api/uploads/photo' && request.method === 'POST') return handleVisitorPhoto(request, response)
    const statusMatch = pathname.match(/^\/api\/orders\/([a-f\d]{32})\/status$/i)
    if (statusMatch && request.method === 'GET') return handleOrderStatus(request, response, statusMatch[1])
    const downloadMatch = pathname.match(/^\/api\/orders\/([a-f\d]{32})\/download$/i)
    if (downloadMatch && request.method === 'GET') return handleDownload(request, response, downloadMatch[1])
    const previewMatch = pathname.match(/^\/api\/orders\/([a-f\d]{32})\/preview$/i)
    if (previewMatch && request.method === 'GET') return handlePreview(request, response, previewMatch[1])

    if (pathname.startsWith('/api/admin/platform/')) {
      if (!requireAdmin(request, response)) return true
      if (pathname === '/api/admin/platform/status' && request.method === 'GET') {
        const databaseReady = await isCheckoutDatabaseReady()
        let renderWorkerOnline = false
        let videoFulfillmentReady = false
        try {
          const db = getSupabaseClient(env)
          const [{ error: schemaError }, { data: heartbeat, error: heartbeatError }] = await Promise.all([
            db.from('store_orders').select('generation_id,generation_order_id,production_status,production_progress,production_stage,production_error,final_asset_id').limit(0),
            db.from('app_settings').select('value,updated_at')
              .eq('setting_key', 'render_worker_heartbeat').maybeSingle(),
          ])
          const updatedAt = Date.parse(heartbeat?.updated_at ?? '')
          videoFulfillmentReady = !schemaError && !heartbeatError && Boolean(heartbeat)
          renderWorkerOnline = typeof heartbeat?.value?.workerId === 'string'
            && Number.isFinite(updatedAt) && Date.now() - updatedAt <= 45_000
        } catch {}
        sendJson(response, 200, {
          supabase: { ...getSupabaseConfigurationStatus(env), databaseReady },
          cloudinary: media.isConfigured,
          elevenlabsCredentials: Boolean(env.ELEVENLABS_API_KEY?.trim()),
          voiceGeneration: voice.status,
          checkout: isCheckoutEnabled() && databaseReady ? 'syncpay_pix' : 'disabled',
          renderWorkerOnline,
          videoFulfillmentReady,
        })
        return true
      }
      if (pathname === '/api/admin/platform/dashboard' && request.method === 'GET') return handleAdminDashboard(response)
      if (pathname === '/api/admin/platform/products' && request.method === 'GET') return handleAdminProducts(response)
      if (pathname === '/api/admin/platform/characters' && request.method === 'GET') return handleAdminCharacters(response)
      if (pathname === '/api/admin/platform/characters' && request.method === 'POST') {
        if (!requireOrigin(request, response)) return true
        return handleCreateCharacter(request, response)
      }
      if (pathname === '/api/admin/platform/voices' && request.method === 'GET') return handleAdminVoices(response)
      if (pathname === '/api/admin/platform/voices' && request.method === 'POST') {
        if (!requireOrigin(request, response)) return true
        return handleCreateVoice(request, response)
      }
      if (pathname === '/api/admin/platform/queue' && request.method === 'GET') return handleAdminQueue(response)
      if (pathname === '/api/admin/platform/costs' && request.method === 'GET') return handleAdminCosts(response, url)
      if (pathname === '/api/admin/platform/settings' && request.method === 'GET') return handleSettings(request, response, 'GET')
      if (pathname === '/api/admin/platform/settings' && request.method === 'PATCH') {
        if (!requireOrigin(request, response)) return true
        return handleSettings(request, response, 'PATCH')
      }
      if (pathname === '/api/admin/platform/orders' && request.method === 'GET') return handleAdminOrders(response, url)
      if (pathname === '/api/admin/platform/store-orders' && request.method === 'GET') return handleAdminStoreOrders(response, url)
      const storeOrderMatch = pathname.match(/^\/api\/admin\/platform\/store-orders\/([a-f\d]{32})(?:\/(media|retry|approve))?$/i)
      if (storeOrderMatch && request.method === 'GET' && storeOrderMatch[2] === 'media') {
        return handleAdminStoreOrderMedia(response, storeOrderMatch[1])
      }
      if (storeOrderMatch && request.method === 'POST' && ['retry', 'approve'].includes(storeOrderMatch[2])) {
        if (!requireOrigin(request, response)) return true
        return storeOrderMatch[2] === 'retry'
          ? handleRetryStoreVideo(response, storeOrderMatch[1])
          : handleApproveStoreVideo(response, storeOrderMatch[1])
      }
      if (pathname === '/api/admin/platform/templates' && request.method === 'GET') return handleAdminTemplates(response)
      if (pathname === '/api/admin/platform/templates' && request.method === 'POST') {
        if (!requireOrigin(request, response)) return true
        return handleCreateTemplate(request, response)
      }
      if (pathname === '/api/admin/platform/media') {
        if (request.method === 'GET') return handleAdminMediaList(response, url)
        if (request.method === 'POST') {
          if (!requireOrigin(request, response)) return true
          return handleAdminMediaUpload(request, response)
        }
      }
      if (pathname === '/api/admin/platform/media/sign' && request.method === 'POST') {
        if (!requireOrigin(request, response)) return true
        return handleAdminMediaSignature(request, response)
      }
      if (pathname === '/api/admin/platform/media/complete' && request.method === 'POST') {
        if (!requireOrigin(request, response)) return true
        return handleAdminMediaComplete(request, response)
      }
      const productMatch = pathname.match(/^\/api\/admin\/platform\/products\/([0-9a-f-]+)$/i)
      if (productMatch && request.method === 'PATCH') {
        if (!requireOrigin(request, response)) return true
        return handleUpdateProduct(request, response, productMatch[1])
      }
      const characterReferencesMatch = pathname.match(/^\/api\/admin\/platform\/characters\/([0-9a-f-]+)\/references$/i)
      if (characterReferencesMatch && request.method === 'POST') {
        if (!requireOrigin(request, response)) return true
        return handleAddCharacterReference(request, response, characterReferencesMatch[1])
      }
      const characterMatch = pathname.match(/^\/api\/admin\/platform\/characters\/([0-9a-f-]+)$/i)
      if (characterMatch && request.method === 'PATCH') {
        if (!requireOrigin(request, response)) return true
        return handleUpdateCharacter(request, response, characterMatch[1])
      }
      const voiceMatch = pathname.match(/^\/api\/admin\/platform\/voices\/([0-9a-f-]+)$/i)
      if (voiceMatch && request.method === 'PATCH') {
        if (!requireOrigin(request, response)) return true
        return handleUpdateVoice(request, response, voiceMatch[1])
      }
      const mediaMatch = pathname.match(/^\/api\/admin\/platform\/media\/([0-9a-f-]+)$/i)
      if (mediaMatch && request.method === 'GET') return handleAdminMediaMetadata(response, mediaMatch[1])
      const duplicateMatch = pathname.match(/^\/api\/admin\/platform\/templates\/([0-9a-f-]+)\/duplicate$/i)
      if (duplicateMatch && request.method === 'POST') {
        if (!requireOrigin(request, response)) return true
        return handleDuplicateTemplate(response, duplicateMatch[1])
      }
      const publishMatch = pathname.match(/^\/api\/admin\/platform\/templates\/([0-9a-f-]+)\/publish$/i)
      if (publishMatch && request.method === 'POST') {
        if (!requireOrigin(request, response)) return true
        return handlePublishTemplate(response, publishMatch[1])
      }
      const templatePreviewMatch = pathname.match(/^\/api\/admin\/platform\/templates\/([0-9a-f-]+)\/preview$/i)
      if (templatePreviewMatch && request.method === 'GET') {
        return handleTemplatePreview(response, templatePreviewMatch[1])
      }
      const scenesMatch = pathname.match(/^\/api\/admin\/platform\/templates\/([0-9a-f-]+)\/scenes$/i)
      if (scenesMatch && request.method === 'POST') {
        if (!requireOrigin(request, response)) return true
        return handleCreateScene(request, response, scenesMatch[1])
      }
      const reorderMatch = pathname.match(/^\/api\/admin\/platform\/templates\/([0-9a-f-]+)\/reorder-scenes$/i)
      if (reorderMatch && request.method === 'POST') {
        if (!requireOrigin(request, response)) return true
        return handleReorderScenes(request, response, reorderMatch[1])
      }
      const sceneMatch = pathname.match(/^\/api\/admin\/platform\/scenes\/([0-9a-f-]+)$/i)
      if (sceneMatch && request.method === 'PATCH') {
        if (!requireOrigin(request, response)) return true
        return handleUpdateScene(request, response, sceneMatch[1])
      }
      if (sceneMatch && request.method === 'DELETE') {
        if (!requireOrigin(request, response)) return true
        return handleDeleteScene(response, sceneMatch[1])
      }
      const templateMatch = pathname.match(/^\/api\/admin\/platform\/templates\/([0-9a-f-]+)$/i)
      if (templateMatch && request.method === 'PATCH') {
        if (!requireOrigin(request, response)) return true
        return handleUpdateTemplate(request, response, templateMatch[1])
      }
      return false
    }
    return false
  }

  return { handle }
}
