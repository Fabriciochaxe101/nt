import { createHash, randomBytes } from 'node:crypto'
import { getSupabaseClient } from './supabase.mjs'
import { createSyncPayClient } from './syncpay.mjs'
import { createMediaService } from './media.mjs'

const products = new Map([
  ['video-papai-noel', { name: 'Vídeo personalizado do Papai Noel', amountCents: 2490 }],
  ['carta-do-papai-noel', { name: 'Carta personalizada em PDF', amountCents: 790 }],
  ['certificado-de-bom-comportamento', { name: 'Certificado personalizado', amountCents: 490 }],
  ['combo-natal-magico', { name: 'Combo Natal Mágico', amountCents: 3990 }],
])

const visitorCookie = 'noel_checkout_session'
const visitorMaxAgeSeconds = 60 * 60 * 24 * 30
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const publicIdPattern = /^[0-9a-f]{32}$/i
const webhookStatuses = new Set([
  'pending', 'completed', 'failed', 'refused', 'three_ds_failed',
  'refunding', 'refunded', 'chargeback', 'med',
])
const rateLimits = new Map()

function parseCookies(request) {
  return Object.fromEntries((request.headers.cookie ?? '').split(';').map((part) => {
    const separator = part.indexOf('=')
    if (separator < 0) return ['', '']
    return [part.slice(0, separator).trim(), part.slice(separator + 1).trim()]
  }).filter(([name]) => name))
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
  const recent = (rateLimits.get(key) ?? []).filter((timestamp) => timestamp > now - windowMs)
  if (recent.length >= limit) {
    rateLimits.set(key, recent)
    return false
  }
  recent.push(now)
  rateLimits.set(key, recent)
  return true
}

function cleanText(value, maxLength, { required = false } = {}) {
  if (typeof value !== 'string') throw Object.assign(new Error('Dados inválidos.'), { statusCode: 400 })
  const result = [...value].filter((character) => {
    const code = character.codePointAt(0)
    return !(code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127)
  }).join('').trim()
  if ((required && !result) || result.length > maxLength) throw Object.assign(new Error('Dados inválidos.'), { statusCode: 400 })
  return result
}

function isValidCpf(value) {
  const cpf = typeof value === 'string' ? value.replace(/\D/g, '') : ''
  if (cpf.length !== 11 || /^([\d])\1{10}$/.test(cpf)) return false

  for (let length = 9; length < 11; length += 1) {
    const sum = Array.from(cpf.slice(0, length)).reduce((total, digit, index) => total + Number(digit) * (length + 1 - index), 0)
    const checkDigit = (sum * 10) % 11 % 10
    if (checkDigit !== Number(cpf[length])) return false
  }
  return true
}

function validOrigin(env) {
  try {
    const origin = new URL(env.PUBLIC_ORIGIN)
    return origin.protocol === 'https:' && origin.origin === env.PUBLIC_ORIGIN.replace(/\/$/, '')
  } catch {
    return false
  }
}

function checkoutIsEnabled(env, syncPay) {
  return env.SYNCPAY_ENABLED === 'true'
    && syncPay.isConfigured
    && Boolean(env.SUPABASE_URL?.trim())
    && Boolean(env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim())
    && validOrigin(env)
}

async function readRawBody(request, limit = 32 * 1024) {
  let size = 0
  const chunks = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw Object.assign(new Error('Requisição muito grande.'), { statusCode: 413 })
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function validatePersonalization(body) {
  if (body.parentalConsent !== true) throw Object.assign(new Error('Confirme que você é adulto responsável.'), { statusCode: 400 })
  const source = body.personalization
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw Object.assign(new Error('Personalização inválida.'), { statusCode: 400 })
  }

  const scenarios = new Set(['sala decorada', 'perto da árvore', 'cantinho aconchegante', 'oficina do Papai Noel'])
  const scenario = cleanText(source.scenario ?? '', 40)
  if (scenario && !scenarios.has(scenario)) throw Object.assign(new Error('Cenário inválido.'), { statusCode: 400 })
  const age = source.age === '' || source.age === null || source.age === undefined ? null : Number(source.age)
  if (age !== null && (!Number.isSafeInteger(age) || age < 0)) {
    throw Object.assign(new Error('Idade inválida.'), { statusCode: 400 })
  }

  return {
    childName: cleanText(source.childName, 40),
    pronunciation: cleanText(source.pronunciation ?? '', 60),
    age,
    achievements: cleanText(source.achievements ?? '', 220),
    interests: cleanText(source.interests ?? '', 220),
    specialMessage: cleanText(source.specialMessage ?? '', 220),
    scenario,
  }
}

export function createCheckoutRouter({ sendJson, readJson, verifyOrigin, isProduction, env = process.env, getDatabase = getSupabaseClient, syncPayClient = createSyncPayClient(env) }) {
  const syncPay = syncPayClient
  const media = createMediaService(env)

  async function queuePaidOrderWhenWorkerIsOnline(db, referenceId) {
    try {
      const [{ data: heartbeat }, { data: order }] = await Promise.all([
        db.from('app_settings').select('value,updated_at').eq('setting_key', 'render_worker_heartbeat').maybeSingle(),
        db.from('store_orders').select('id,production_status').eq('syncpay_reference_id', referenceId).maybeSingle(),
      ])
      const updatedAt = Date.parse(heartbeat?.updated_at ?? '')
      if (!order || order.production_status !== 'received' || !Number.isFinite(updatedAt)
          || Date.now() - updatedAt > 45_000 || typeof heartbeat.value?.workerId !== 'string') return
      await db.rpc('enqueue_store_video_generation', { p_store_order_id: order.id })
    } catch {}
  }

  function requireOrigin(request, response) {
    if (verifyOrigin(request)) return true
    sendJson(response, 403, { error: 'Origem não autorizada.' })
    return false
  }

  function database(response) {
    try {
      return getDatabase(env)
    } catch {
      sendJson(response, 503, { error: 'Checkout temporariamente indisponível.' })
      return null
    }
  }

  async function checkoutTablesReady() {
    let timeout
    try {
      const db = getDatabase(env)
      const check = Promise.all([
        db.from('store_orders').select('id').limit(0),
        db.from('syncpay_store_events').select('event_id').limit(0),
      ]).then((results) => results.every(({ error }) => !error))
      return await Promise.race([
        check,
        new Promise((resolve) => { timeout = setTimeout(() => resolve(false), 4_000) }),
      ])
    } catch {
      return false
    } finally {
      clearTimeout(timeout)
    }
  }

  async function videoFulfillmentReady(db = getSupabaseClient(env)) {
    let timeout
    try {
      const check = Promise.all([
        db.from('store_orders').select('generation_id,generation_order_id,production_status,production_progress,production_stage,production_error,final_asset_id').limit(0),
        db.from('app_settings').select('setting_key').eq('setting_key', 'render_worker_heartbeat').maybeSingle(),
      ]).then(([{ error: schemaError }, { data: heartbeat, error: heartbeatError }]) =>
        !schemaError && !heartbeatError && Boolean(heartbeat))
      return await Promise.race([
        check,
        new Promise((resolve) => { timeout = setTimeout(() => resolve(false), 4_000) }),
      ])
    } catch {
      return false
    } finally {
      clearTimeout(timeout)
    }
  }

  async function handleCreatePix(request, response) {
    if (!requireOrigin(request, response)) return true
    if (!checkoutIsEnabled(env, syncPay)) {
      sendJson(response, 503, { error: 'Checkout Pix ainda não está habilitado.' })
      return true
    }

    const visitor = visitorSession(request, response, isProduction)
    const sessionHash = hashSession(visitor)
    const ip = request.socket.remoteAddress ?? 'unknown'
    if (!allowRateLimit(`checkout-session:${sessionHash}`, 3, 60 * 60 * 1000)
        || !allowRateLimit(`checkout-ip:${ip}`, 10, 60 * 60 * 1000)) {
      sendJson(response, 429, { error: 'Muitas tentativas. Tente novamente mais tarde.' })
      return true
    }

    let body
    let product
    let personalization
    let customer
    try {
      body = await readJson(request)
      if (!uuidPattern.test(body.idempotencyKey ?? '')) throw Object.assign(new Error('Chave de pedido inválida.'), { statusCode: 400 })
      product = products.get(body.productSlug)
      if (!product) throw Object.assign(new Error('Experiência inválida.'), { statusCode: 400 })
      personalization = validatePersonalization(body)

      const document = typeof body.customer?.document === 'string' ? body.customer.document.replace(/\D/g, '') : ''
      const email = cleanText(body.customer?.email ?? '', 254).toLowerCase()
      const name = cleanText(body.customer?.name ?? '', 160, { required: true })
      const phoneInput = cleanText(body.customer?.phone ?? '', 20)
      const phone = phoneInput.replace(/\D/g, '')
      if ((email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
          || !isValidCpf(document) || (phoneInput && !/^\d{10,13}$/.test(phone))) {
        throw Object.assign(new Error('Confira CPF e os dados de contato informados.'), { statusCode: 400 })
      }
      customer = { name, document }
      if (email) customer.email = email
      if (phone) customer.phone = phone
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Dados inválidos.' })
      return true
    }

    const db = database(response)
    if (!db) return true
    if (body.productSlug === 'video-papai-noel' && !await videoFulfillmentReady(db)) {
      sendJson(response, 503, { error: 'Pedidos de vídeo ainda não estão habilitados. A migration de produção precisa ser aplicada.' })
      return true
    }

    const { data: existing, error: lookupError } = await db.from('store_orders')
      .select('public_id,product_slug,amount_cents,payment_status,syncpay_reference_id,pix_code')
      .eq('visitor_session_hash', sessionHash)
      .eq('idempotency_key', body.idempotencyKey)
      .maybeSingle()
    if (lookupError) {
      sendJson(response, 503, { error: 'Não foi possível consultar o pedido.' })
      return true
    }
    if (existing) {
      if (existing.product_slug !== body.productSlug || existing.amount_cents !== product.amountCents) {
        sendJson(response, 409, { error: 'Esta chave já pertence a outro pedido.' })
        return true
      }
      if (existing.syncpay_reference_id && existing.pix_code) {
        sendJson(response, 200, {
          orderId: existing.public_id,
          amountCents: existing.amount_cents,
          paymentStatus: existing.payment_status,
          pixCode: existing.pix_code,
        })
      } else {
        sendJson(response, 409, { error: 'Pedido em processamento. Atualize o status antes de tentar novamente.' })
      }
      return true
    }

    const { data: order, error: insertError } = await db.from('store_orders').insert({
      visitor_session_hash: sessionHash,
      idempotency_key: body.idempotencyKey,
      product_slug: body.productSlug,
      product_name: product.name,
      amount_cents: product.amountCents,
      payment_status: 'creating',
      customer_email: null,
      personalization,
      parental_consent: true,
    }).select('id,public_id').single()
    if (insertError || !order) {
      sendJson(response, 503, { error: 'Não foi possível registrar o pedido.' })
      return true
    }

    let charge
    try {
      const webhookUrl = new URL(`/api/webhooks/syncpay/cashin/${order.public_id}`, env.PUBLIC_ORIGIN).toString()
      charge = await syncPay.createPixCharge({
        amountCents: product.amountCents,
        description: `${product.name} · Pedido ${order.public_id}`,
        customer,
        webhookUrl,
      })
    } catch (error) {
      if (error.statusCode === 422) {
        await db.from('store_orders').update({ payment_status: 'failed' }).eq('id', order.id)
      }
      sendJson(response, error.statusCode ?? 503, { error: error.message ?? 'Não foi possível criar a cobrança Pix.' })
      return true
    }

    if (!uuidPattern.test(charge.identifier) || charge.pixCode.length > 4096) {
      sendJson(response, 502, { error: 'Resposta inválida da SyncPay.' })
      return true
    }

    const { data: updatedOrder, error: updateError } = await db.from('store_orders').update({
      syncpay_reference_id: charge.identifier,
      pix_code: charge.pixCode,
      payment_status: 'pending',
    }).eq('id', order.id).eq('payment_status', 'creating').select('id').maybeSingle()
    if (updateError) {
      sendJson(response, 503, { error: 'Cobrança criada, mas o pedido não foi atualizado. Entre em contato com o suporte.' })
      return true
    }
    let paymentStatus = 'pending'
    if (!updatedOrder) {
      const { data: linkedOrder, error: linkError } = await db.from('store_orders')
        .update({ syncpay_reference_id: charge.identifier, pix_code: charge.pixCode })
        .eq('id', order.id).is('syncpay_reference_id', null).select('id').maybeSingle()
      if (linkError) {
        sendJson(response, 503, { error: 'Cobrança criada, mas o pedido não foi atualizado. Entre em contato com o suporte.' })
        return true
      }
      if (!linkedOrder) {
        const { data: currentOrder, error: currentError } = await db.from('store_orders')
          .select('syncpay_reference_id').eq('id', order.id).maybeSingle()
        if (currentError || currentOrder?.syncpay_reference_id !== charge.identifier) {
          sendJson(response, 503, { error: 'Cobrança criada, mas o pedido não foi atualizado. Entre em contato com o suporte.' })
          return true
        }
        const { error: pixCodeError } = await db.from('store_orders').update({ pix_code: charge.pixCode })
          .eq('id', order.id).eq('syncpay_reference_id', charge.identifier)
        if (pixCodeError) {
          sendJson(response, 503, { error: 'Cobrança criada, mas o pedido não foi atualizado. Entre em contato com o suporte.' })
          return true
        }
      }
      const { data: currentOrder, error: currentError } = await db.from('store_orders')
        .select('syncpay_reference_id,payment_status').eq('id', order.id).maybeSingle()
      if (currentError || currentOrder?.syncpay_reference_id !== charge.identifier) {
        sendJson(response, 503, { error: 'Cobrança criada, mas o pedido não foi atualizado. Entre em contato com o suporte.' })
        return true
      }
      paymentStatus = currentOrder.payment_status
    }

    sendJson(response, 201, {
      orderId: order.public_id,
      amountCents: product.amountCents,
      paymentStatus,
      pixCode: charge.pixCode,
    })
    return true
  }

  async function handleOrderStatus(request, response, publicId) {
    if (!publicIdPattern.test(publicId)) {
      sendJson(response, 404, { error: 'Pedido não encontrado.' })
      return true
    }
    const visitor = parseCookies(request)[visitorCookie]
    if (!visitor || !/^[a-f0-9]{64}$/i.test(visitor)) {
      sendJson(response, 404, { error: 'Pedido não encontrado.' })
      return true
    }
    const sessionHash = hashSession(visitor.toLowerCase())
    const ip = request.socket.remoteAddress ?? 'unknown'
    if (!allowRateLimit(`checkout-status-session:${sessionHash}`, 300, 60 * 60 * 1000)
        || !allowRateLimit(`checkout-status-ip:${ip}`, 1000, 60 * 60 * 1000)) {
      sendJson(response, 429, { error: 'Muitas consultas. Tente novamente mais tarde.' })
      return true
    }

    const db = database(response)
    if (!db) return true
    const { data, error } = await db.from('store_orders')
      .select('public_id,product_slug,payment_status,pix_code,amount_cents,generation_id,generation_order_id,production_status,production_progress,production_stage,production_error,final_asset_id')
      .eq('public_id', publicId.toLowerCase())
      .eq('visitor_session_hash', sessionHash)
      .maybeSingle()
    if (error || !data) {
      sendJson(response, 404, { error: 'Pedido não encontrado.' })
      return true
    }
    let generationJob = null
    if (data.generation_order_id) {
      const { data: job } = await db.from('generation_jobs')
        .select('status,progress,current_stage,error_message')
        .eq('order_id', data.generation_order_id).eq('job_type', 'final')
        .order('created_at', { ascending: false }).limit(1).maybeSingle()
      generationJob = job
    }
    const { data: heartbeat } = await db.from('app_settings').select('value,updated_at')
      .eq('setting_key', 'render_worker_heartbeat').maybeSingle()
    const heartbeatAt = Date.parse(heartbeat?.updated_at ?? '')
    const workerOnline = Number.isFinite(heartbeatAt) && Date.now() - heartbeatAt <= 45_000
    sendJson(response, 200, {
      orderId: data.public_id,
      paymentStatus: data.payment_status,
      pixCode: data.pix_code,
      productSlug: data.product_slug,
      amountCents: data.amount_cents,
      generationId: data.generation_id,
      productionStatus: data.production_status,
      productionProgress: data.production_status === 'completed' ? 100
        : Math.min(95, generationJob?.progress ?? data.production_progress ?? 0),
      productionStage: data.production_status === 'completed' || data.production_status === 'awaiting_review'
        ? data.production_stage : generationJob?.current_stage ?? data.production_stage,
      productionError: data.production_error ?? generationJob?.error_message ?? null,
      generationJobStatus: generationJob?.status ?? null,
      videoReady: data.production_status === 'completed' && Boolean(data.final_asset_id),
      workerOnline,
    })
    return true
  }

  async function handleRetryOrder(request, response, publicId) {
    if (!requireOrigin(request, response)) return true
    if (!publicIdPattern.test(publicId)) {
      sendJson(response, 404, { error: 'Pedido não encontrado.' })
      return true
    }
    const visitor = parseCookies(request)[visitorCookie]
    if (!visitor || !/^[a-f0-9]{64}$/i.test(visitor)) {
      sendJson(response, 404, { error: 'Pedido não encontrado.' })
      return true
    }
    const sessionHash = hashSession(visitor.toLowerCase())
    if (!allowRateLimit(`checkout-retry-session:${sessionHash}`, 3, 60 * 60 * 1000)) {
      sendJson(response, 429, { error: 'Limite de novas tentativas atingido.' })
      return true
    }
    const db = database(response)
    if (!db) return true
    const { data: order } = await db.from('store_orders')
      .select('id,product_slug,payment_status,production_status,final_asset_id')
      .eq('public_id', publicId.toLowerCase()).eq('visitor_session_hash', sessionHash).maybeSingle()
    if (!order || order.product_slug !== 'video-papai-noel' || order.payment_status !== 'completed') {
      sendJson(response, 404, { error: 'Pedido pago de vídeo não encontrado.' })
      return true
    }
    if (!['failed', 'received'].includes(order.production_status) || order.final_asset_id) {
      sendJson(response, 409, { error: 'Nova tentativa indisponível neste estado.' })
      return true
    }
    const { data: heartbeat } = await db.from('app_settings').select('value,updated_at')
      .eq('setting_key', 'render_worker_heartbeat').maybeSingle()
    const heartbeatAt = Date.parse(heartbeat?.updated_at ?? '')
    if (!Number.isFinite(heartbeatAt) || Date.now() - heartbeatAt > 45_000) {
      sendJson(response, 409, { error: 'A produção automática está offline. A equipe pode concluir o pedido manualmente.' })
      return true
    }
    const { data, error } = await db.rpc('enqueue_store_video_generation', { p_store_order_id: order.id })
    if (error) sendJson(response, 409, { error: 'Não foi possível reenviar o pedido à fila segura.' })
    else sendJson(response, 200, data)
    return true
  }

  async function handleStoreOrderMedia(request, response, publicId, attachment) {
    if (!publicIdPattern.test(publicId)) {
      sendJson(response, 404, { error: 'Vídeo não encontrado.' })
      return true
    }
    const visitor = parseCookies(request)[visitorCookie]
    if (!visitor || !/^[a-f0-9]{64}$/i.test(visitor)) {
      sendJson(response, 404, { error: 'Vídeo não encontrado.' })
      return true
    }
    const db = getDatabase(env)
    const { data: order, error } = await db.from('store_orders')
      .select('id,generation_order_id,payment_status,production_status,final_asset_id')
      .eq('public_id', publicId.toLowerCase())
      .eq('visitor_session_hash', hashSession(visitor.toLowerCase()))
      .maybeSingle()
    if (error || !order || order.payment_status !== 'completed' || order.production_status !== 'completed'
        || !order.generation_order_id || !order.final_asset_id) {
      sendJson(response, 404, { error: 'Vídeo não encontrado.' })
      return true
    }
    const { data: asset, error: assetError } = await db.from('media_assets')
      .select('cloudinary_public_id,resource_type,delivery_type,access_level,format')
      .eq('id', order.final_asset_id).eq('order_id', order.generation_order_id)
      .eq('category', 'order_final').eq('access_level', 'private').maybeSingle()
    if (assetError || !asset || !media.isConfigured) {
      sendJson(response, 404, { error: 'Vídeo não encontrado.' })
      return true
    }
    try {
      const url = media.createTemporaryUrl({
        publicId: asset.cloudinary_public_id,
        resourceType: asset.resource_type,
        deliveryType: asset.delivery_type,
        accessLevel: asset.access_level,
        format: asset.format,
      }, 900, attachment)
      response.writeHead(302, { 'Cache-Control': 'no-store', Location: url, 'X-Content-Type-Options': 'nosniff' })
      response.end()
    } catch {
      sendJson(response, 503, { error: 'Vídeo temporariamente indisponível.' })
    }
    return true
  }

  async function handleWebhook(request, response) {
    if (!env.SYNCPAY_WEBHOOK_SECRET?.trim()) {
      sendJson(response, 503, { error: 'Webhook não configurado.' })
      return true
    }

    let rawBody
    try {
      rawBody = await readRawBody(request)
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.message })
      return true
    }
    const signature = request.headers['x-syncpay-signature']
    if (!syncPay.verifyWebhookSignature(rawBody, signature)) {
      sendJson(response, 401, { error: 'Assinatura do webhook inválida.' })
      return true
    }

    let event
    try {
      event = JSON.parse(rawBody.toString('utf8'))
    } catch {
      sendJson(response, 400, { error: 'Evento inválido.' })
      return true
    }
    const transaction = event?.transaction
    const amount = Number(transaction?.amount)
    const occurredAt = Date.parse(event?.occurred_at)
    if (!['transaction.created', 'transaction.updated'].includes(event?.event)
        || typeof event.event_id !== 'string' || event.event_id.length > 200
        || !uuidPattern.test(transaction?.reference_id ?? '')
        || !webhookStatuses.has(transaction?.status)
        || !Number.isFinite(amount) || amount < 0
        || transaction?.currency !== 'BRL'
        || !Number.isFinite(occurredAt)) {
      sendJson(response, 400, { error: 'Evento inválido.' })
      return true
    }

    const db = database(response)
    if (!db) return true
    const { data, error } = await db.rpc('apply_syncpay_store_event', {
      p_event_id: event.event_id,
      p_reference_id: transaction.reference_id,
      p_status: transaction.status,
      p_amount_cents: Math.round(amount * 100),
      p_currency: transaction.currency,
      p_occurred_at: new Date(occurredAt).toISOString(),
    })
    if (error) {
      sendJson(response, 503, { error: 'Não foi possível registrar o evento.' })
      return true
    }
    if (!data) {
      sendJson(response, 503, { error: 'Pedido ainda não foi sincronizado. A SyncPay pode reenviar o evento.' })
      return true
    }
    if (transaction.status === 'completed') await queuePaidOrderWhenWorkerIsOnline(db, transaction.reference_id)
    sendJson(response, 200, { received: true })
    return true
  }

  async function handlePerChargeWebhook(request, response, publicId) {
    if (!publicIdPattern.test(publicId)) {
      sendJson(response, 404, { error: 'Pedido não encontrado.' })
      return true
    }
    let event
    try {
      event = JSON.parse((await readRawBody(request)).toString('utf8'))
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: 'Notificação inválida.' })
      return true
    }
    const referenceId = event?.id
    if (!uuidPattern.test(referenceId ?? '')) {
      sendJson(response, 400, { error: 'Identificador da transação inválido.' })
      return true
    }

    const ip = request.socket.remoteAddress ?? 'unknown'
    if (!allowRateLimit(`syncpay-cashin-ip:${ip}`, 120, 60 * 1000)) {
      sendJson(response, 429, { error: 'Muitas notificações. Tente novamente mais tarde.' })
      return true
    }
    const db = database(response)
    if (!db) return true
    const { data: order, error: orderError } = await db.from('store_orders')
      .select('id,public_id,product_name,amount_cents,syncpay_reference_id')
      .eq('public_id', publicId.toLowerCase()).maybeSingle()
    if (orderError || !order) {
      sendJson(response, 404, { error: 'Pedido não encontrado.' })
      return true
    }
    if (order.syncpay_reference_id && order.syncpay_reference_id !== referenceId) {
      sendJson(response, 409, { error: 'A transação não corresponde ao pedido.' })
      return true
    }

    // Per-charge callbacks use the legacy payload; trust only the authenticated transaction lookup.
    let transaction
    try {
      transaction = await syncPay.getTransaction(referenceId)
    } catch {
      sendJson(response, 503, { error: 'Não foi possível validar a transação na SyncPay.' })
      return true
    }
    const amountCents = Math.round(transaction.amount * 100)
    const occurredAt = Date.parse(transaction.transactionDate)
    const expectedDescription = `${order.product_name} · Pedido ${order.public_id}`
    if (transaction.referenceId !== referenceId || transaction.currency !== 'BRL'
        || amountCents !== order.amount_cents || transaction.description !== expectedDescription
        || !webhookStatuses.has(transaction.status) || !Number.isFinite(occurredAt)) {
      sendJson(response, 409, { error: 'Os dados da transação não correspondem ao pedido.' })
      return true
    }

    if (!order.syncpay_reference_id) {
      const { data: linkedOrder, error: linkError } = await db.from('store_orders')
        .update({ syncpay_reference_id: referenceId }).eq('id', order.id)
        .is('syncpay_reference_id', null).select('id').maybeSingle()
      if (linkError) {
        sendJson(response, 503, { error: 'Não foi possível associar a transação ao pedido.' })
        return true
      }
      if (!linkedOrder) {
        const { data: currentOrder, error: currentError } = await db.from('store_orders')
          .select('syncpay_reference_id').eq('id', order.id).maybeSingle()
        if (currentError || currentOrder?.syncpay_reference_id !== referenceId) {
          sendJson(response, 409, { error: 'A transação não corresponde ao pedido.' })
          return true
        }
      }
    }

    const { data: applied, error: applyError } = await db.rpc('apply_syncpay_store_event', {
      p_event_id: `cashin:${referenceId}:${transaction.status}`,
      p_reference_id: referenceId,
      p_status: transaction.status,
      p_amount_cents: amountCents,
      p_currency: transaction.currency,
      p_occurred_at: new Date(occurredAt).toISOString(),
    })
    if (applyError || !applied) {
      sendJson(response, 503, { error: 'Não foi possível registrar o status do pagamento.' })
      return true
    }
    if (transaction.status === 'completed') await queuePaidOrderWhenWorkerIsOnline(db, referenceId)
    sendJson(response, 200, { received: true })
    return true
  }

  async function handle(request, response, url) {
    const { pathname } = url
    if (pathname === '/api/checkout/status' && request.method === 'GET') {
      const configured = checkoutIsEnabled(env, syncPay)
      const databaseReady = configured ? await checkoutTablesReady() : null
      const videoReady = configured && databaseReady === true ? await videoFulfillmentReady() : false
      sendJson(response, 200, {
        enabled: configured && databaseReady === true,
        paymentMethod: 'pix',
        databaseReady,
        videoFulfillmentReady: videoReady,
      })
      return true
    }
    if (pathname === '/api/checkout/pix' && request.method === 'POST') return handleCreatePix(request, response)
    if (pathname === '/api/webhooks/syncpay' && request.method === 'POST') return handleWebhook(request, response)
    const cashinWebhookMatch = pathname.match(/^\/api\/webhooks\/syncpay\/cashin\/([a-f\d]{32})$/i)
    if (cashinWebhookMatch && request.method === 'POST') return handlePerChargeWebhook(request, response, cashinWebhookMatch[1])
    const orderMatch = pathname.match(/^\/api\/checkout\/orders\/([a-f\d]{32})$/i)
    if (orderMatch && request.method === 'GET') return handleOrderStatus(request, response, orderMatch[1])
    const orderRetryMatch = pathname.match(/^\/api\/checkout\/orders\/([a-f\d]{32})\/retry$/i)
    if (orderRetryMatch && request.method === 'POST') return handleRetryOrder(request, response, orderRetryMatch[1])
    const storeVideoMatch = pathname.match(/^\/api\/checkout\/orders\/([a-f\d]{32})\/(video|download)$/i)
    if (storeVideoMatch && request.method === 'GET') {
      return handleStoreOrderMedia(request, response, storeVideoMatch[1], storeVideoMatch[2] === 'download')
    }
    return false
  }

  return {
    handle,
    isEnabled: () => checkoutIsEnabled(env, syncPay),
    isDatabaseReady: checkoutTablesReady,
  }
}
