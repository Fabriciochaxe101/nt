import { randomUUID } from 'node:crypto'
import { createWriteStream, readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMediaService } from '../server/media.mjs'
import { getSupabaseClient } from '../server/supabase.mjs'
import { ElevenLabsProvider, renderVoiceTemplate } from '../server/voice.mjs'
import { probeMedia, renderSequence } from './render.mjs'
import { runRetentionCleanup } from './retention.mjs'

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const shuttingDown = { value: false }
let nextRetentionCleanupAt = 0
let retentionCleanupPromise

function loadEnvironment(path) {
  let contents
  try { contents = readFileSync(path, 'utf8') } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_][A-Z\d_]*)\s*=\s*(.*)\s*$/i)
    if (!match || process.env[match[1]] !== undefined) continue
    process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2')
  }
}

loadEnvironment(join(projectRoot, '.env'))

const db = getSupabaseClient()
const media = createMediaService()
const voiceProvider = new ElevenLabsProvider()
const workerId = `${process.env.WORKER_NAME?.trim() || 'noel-worker'}-${randomUUID()}`.slice(0, 120)
const concurrency = boundedInt(process.env.WORKER_CONCURRENCY, 1, 1, 8)
const leaseSeconds = boundedInt(process.env.WORKER_LEASE_SECONDS, 120, 30, 900)
const pollIntervalMs = boundedInt(process.env.WORKER_POLL_INTERVAL_MS, 3000, 500, 60000)
const maxMediaBytes = boundedInt(process.env.WORKER_MAX_MEDIA_BYTES, 524288000, 1048576, 2147483647)
const tempRoot = process.env.WORKER_TEMP_DIR?.trim() || tmpdir()

function boundedInt(value, fallback, minimum, maximum) {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? Math.max(minimum, Math.min(maximum, parsed)) : fallback
}

async function retentionSetting(key, fallback, minimum, maximum) {
  const { data, error } = await db.from('app_settings').select('value').eq('setting_key', key).maybeSingle()
  if (error || data?.value === undefined) return fallback
  const parsed = Number(data.value)
  return Number.isFinite(parsed) ? Math.max(minimum, Math.min(maximum, parsed)) : fallback
}

function assetFromRow(row) {
  return {
    id: row.id,
    publicId: row.cloudinary_public_id,
    resourceType: row.resource_type,
    deliveryType: row.delivery_type,
    accessLevel: row.access_level,
    format: row.format,
    category: row.category,
    orderId: row.order_id,
    templateId: row.template_id,
    sizeBytes: row.size_bytes,
  }
}

function mediaInsertRecord(asset, expiresAt, orderId) {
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
    order_id: orderId,
    expires_at: expiresAt,
    metadata: asset.metadata,
  }
}

async function downloadAsset(asset, destination, signal) {
  if (!asset || asset.accessLevel !== 'private' || asset.deliveryType === 'upload') {
    throw new Error('Asset is not private.')
  }
  if (Number(asset.sizeBytes) > maxMediaBytes) throw new Error('Asset exceeds worker download limit.')
  const url = media.createTemporaryUrl(asset, 900)
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(300000)]) })
  if (!response.ok || !response.body) throw new Error(`Private media download failed (${response.status}).`)
  let bytes = 0
  const limit = new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length
      if (bytes > maxMediaBytes) callback(new Error('Asset exceeds worker download limit.'))
      else callback(null, chunk)
    },
  })
  await pipeline(Readable.fromWeb(response.body), limit, createWriteStream(destination, { flags: 'wx' }), { signal })
  return destination
}

async function updateJob(job, workerIdValue, values) {
  const { data, error } = await db.from('generation_jobs').update({ ...values, updated_at: new Date().toISOString() })
    .eq('id', job.id).eq('worker_id', workerIdValue).eq('status', 'processing').select('id').maybeSingle()
  if (error || !data) throw new Error('Worker lost job lease.')
}

async function progressUpdater(job, controller) {
  let lastProgress = job.progress ?? 0
  let lastUpdatedAt = 0
  let updateChain = Promise.resolve()
  const checkpoints = { ...(job.checkpoints ?? {}) }
  return (progress, stage, extraCheckpoint) => {
    updateChain = updateChain.then(async () => {
      if (controller.signal.aborted) throw new Error('Processing cancelled.')
      const now = Date.now()
      const nextProgress = Math.max(lastProgress, Math.min(98, Math.round(progress)))
      if (extraCheckpoint) Object.assign(checkpoints, extraCheckpoint)
      if (nextProgress - lastProgress < 2 && now - lastUpdatedAt < 5000 && stage === job.current_stage) return
      await updateJob(job, workerId, {
        progress: nextProgress,
        current_stage: stage,
        checkpoints,
        lease_expires_at: new Date(now + leaseSeconds * 1000).toISOString(),
      })
      try {
        await db.from('store_orders').update({
          production_status: 'preparing',
          production_progress: Math.min(95, nextProgress),
          production_stage: stage,
          production_error: null,
        }).eq('generation_order_id', job.order_id).neq('production_status', 'completed')
      } catch {}
      lastProgress = nextProgress
      lastUpdatedAt = now
      job.current_stage = stage
    })
    return updateChain
  }
}

async function getRequiredRow(table, selection, id) {
  const column = table === 'personalizations' ? 'order_id' : 'id'
  const query = db.from(table).select(selection).eq(column, id)
  const { data, error } = await query.maybeSingle()
  if (error || !data) throw new Error(`Required ${table} record is unavailable.`)
  return data
}

async function assetLinkedToTemplate(asset, templateId) {
  if (asset.templateId === templateId) return true
  const { data, error } = await db.from('template_media_assets').select('media_asset_id')
    .eq('template_id', templateId).eq('media_asset_id', asset.id).maybeSingle()
  if (error) throw new Error('Template media link lookup failed.')
  return Boolean(data)
}

async function loadJobData(job) {
  const order = await getRequiredRow('orders', 'id,public_id,product_id,template_id,template_version,production_status,payment_status,expires_at,store_order_id', job.order_id)
  if (!order.template_id || !order.template_version) throw new Error('Order has no template snapshot.')
  if (job.job_type === 'final' && order.payment_status !== 'paid') throw new Error('Final generation requires confirmed payment.')
  const personalization = await getRequiredRow(
    'personalizations', 'order_id,child_name,age,message,achievements,interests,additional_information,photo_media_id,chosen_settings',
    job.order_id,
  )
  const { data: template } = await db.from('templates').select('id,slug,version,status,aspect_ratio,render_settings,voice_id')
    .eq('id', order.template_id).eq('version', order.template_version).maybeSingle()
  if (!template) throw new Error('Order template version is unavailable.')
  const { data: scenes, error: scenesError } = await db.from('template_scenes').select('*')
    .eq('template_id', template.id).order('scene_order')
  if (scenesError || !scenes?.length) throw new Error('Template scenes are unavailable.')
  if (scenes.some((scene) => scene.scene_status !== 'ready' || !scene.video_base_asset_id)) {
    throw new Error('Template contains an unready scene.')
  }

  const { data: orderAudio, error: audioError } = await db.from('media_assets').select('*')
    .eq('order_id', order.id).eq('category', 'order_audio').order('created_at').limit(40)
  if (audioError) throw new Error('Personalized audio lookup failed.')
  const orderAudioByScene = new Map((orderAudio ?? [])
    .filter((asset) => typeof asset.metadata?.sceneId === 'string')
    .map((asset) => [asset.metadata.sceneId, asset]))
  const audioScenes = scenes.filter((scene) => scene.customization_types.includes('dynamic_audio'))
  const scenesNeedingVoice = audioScenes.filter((scene) => scene.audio_settings?.narrationSource !== 'uploaded'
    && !orderAudioByScene.has(scene.id))
  if (job.job_type === 'final' && scenesNeedingVoice.some((scene) => !scene.narration_template)) {
    throw new Error('Personalized narration is not configured for every scene.')
  }
  let voice = null
  if (job.job_type === 'final' && scenesNeedingVoice.length) {
    const { data, error } = template.voice_id
      ? await db.from('voices').select('provider,voice_id,model_id,language,stability,similarity,speed,status').eq('id', template.voice_id).maybeSingle()
      : { data: null, error: null }
    if (error || !data || data.status !== 'active' || data.provider !== 'elevenlabs'
        || data.voice_id !== 'zJ72ys7tsUtDi2rbhNPg' || data.model_id !== 'eleven_v4') {
      throw new Error('Official Begonsi voice configuration is unavailable.')
    }
    voice = data
  }

  const assetIds = new Set()
  for (const scene of scenes) {
    assetIds.add(scene.video_base_asset_id)
    if (scene.fixed_audio_asset_id) assetIds.add(scene.fixed_audio_asset_id)
    const musicId = scene.audio_settings?.music_asset_id
    if (musicId) assetIds.add(musicId)
  }
  if (personalization.photo_media_id) assetIds.add(personalization.photo_media_id)
  for (const asset of orderAudio ?? []) assetIds.add(asset.id)

  const { data: assets, error: assetsError } = await db.from('media_assets').select('*').in('id', [...assetIds])
  if (assetsError || assets?.length !== assetIds.size) throw new Error('Required media asset is unavailable.')
  const byId = new Map(assets.map((asset) => [asset.id, assetFromRow(asset)]))
  for (const scene of scenes) {
    const base = byId.get(scene.video_base_asset_id)
    if (!base || !await assetLinkedToTemplate(base, template.id)
        || base.category !== 'template_scene' || base.resourceType !== 'video') {
      throw new Error('Scene base asset failed validation.')
    }
    if (scene.fixed_audio_asset_id) {
      const audio = byId.get(scene.fixed_audio_asset_id)
      if (!audio || !await assetLinkedToTemplate(audio, template.id)
          || !['template_audio', 'template_music'].includes(audio.category)) {
        throw new Error('Scene audio asset failed validation.')
      }
    }
    if (scene.audio_settings?.music_asset_id) {
      const music = byId.get(scene.audio_settings.music_asset_id)
      if (!music || !await assetLinkedToTemplate(music, template.id) || music.category !== 'template_music') {
        throw new Error('Scene music asset failed validation.')
      }
    }
    if (scene.customization_types.includes('dynamic_photo') && !personalization.photo_media_id) {
      throw new Error('This scene requires a customer photo.')
    }
  }
  if (personalization.photo_media_id) {
    const photo = byId.get(personalization.photo_media_id)
    if (!photo || photo.orderId !== order.id || photo.category !== 'order_photo') throw new Error('Customer photo failed validation.')
  }
  for (const asset of orderAudio ?? []) {
    const audio = byId.get(asset.id)
    if (!audio || audio.orderId !== order.id || audio.category !== 'order_audio') throw new Error('Personalized audio failed validation.')
  }
  return { order, template, personalization, scenes, assets: byId, orderAudio: orderAudio ?? [], orderAudioByScene, voice }
}

async function processJob(job) {
  const controller = new AbortController()
  const reportProgress = await progressUpdater(job, controller)
  let heartbeatBusy = false
  const heartbeat = setInterval(async () => {
    if (heartbeatBusy || controller.signal.aborted) return
    heartbeatBusy = true
    try {
      const { data, error } = await db.from('generation_jobs').update({
        lease_expires_at: new Date(Date.now() + leaseSeconds * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      }).eq('id', job.id).eq('worker_id', workerId).eq('status', 'processing').select('id').maybeSingle()
      if (error || !data) controller.abort()
    } catch {
      controller.abort()
    } finally {
      heartbeatBusy = false
    }
  }, Math.max(10000, Math.floor(leaseSeconds * 1000 / 3)))
  heartbeat.unref?.()

  let workingDirectory
  let uploadedAssets = []
  const insertedAssetIds = []
  try {
    await reportProgress(5, 'loading_order')
    const { order, template, personalization, scenes, assets, orderAudioByScene, voice } = await loadJobData(job)
    const root = resolve(tempRoot)
    workingDirectory = await mkdtemp(join(root, 'noel-magico-worker-'))
    const localMedia = new Map()
    const narrationFiles = new Map()
    let fileIndex = 0

    for (const asset of assets.values()) {
      if (controller.signal.aborted) throw new Error('Processing cancelled.')
      const destination = join(workingDirectory, `asset-${fileIndex++}.${asset.format.replace(/[^a-z0-9]/gi, '') || 'bin'}`)
      await downloadAsset(asset, destination, controller.signal)
      localMedia.set(asset.id, destination)
      await reportProgress(10 + Math.round(localMedia.size / assets.size * 12), 'downloading_assets')
    }

    const personalizationValues = {
      nome: personalization.child_name || 'meu querido',
      idade: personalization.age === null || personalization.age === undefined ? '' : String(personalization.age),
      mensagem: personalization.message?.trim() || 'muita alegria e carinho',
      conquista: personalization.achievements?.trim() || 'todas as coisas incríveis que você faz',
      presente: personalization.chosen_settings?.presente || 'uma surpresa especial',
      cidade: personalization.chosen_settings?.cidade || 'sua casa',
      interesse: personalization.interests?.trim() || 'tudo o que você ama',
    }
    const audioScenes = scenes.filter((scene) => scene.customization_types.includes('dynamic_audio'))
    const paidDays = job.job_type === 'final'
      ? await retentionSetting('paid_media_retention_days', 30, 1, 3650) : null
    const narrationExpiresAt = paidDays === null ? null
      : new Date(Date.now() + paidDays * 86400000).toISOString()
    for (let index = 0; index < audioScenes.length; index += 1) {
      const scene = audioScenes[index]
      const manualAudio = orderAudioByScene.get(scene.id)
      if (manualAudio) {
        const audioPath = localMedia.get(manualAudio.id)
        if (!audioPath) throw new Error('Uploaded scene narration is unavailable.')
        const probe = await probeMedia(audioPath)
        const offset = Number(scene.audio_settings?.audioOffsetSeconds ?? 0)
        const effectiveDuration = probe.duration - Math.max(0, -offset)
        const availableDuration = Number(scene.duration_seconds) - Math.max(0, offset)
        if (!probe.hasAudio || effectiveDuration > availableDuration + 0.05) {
          throw new Error('Personalized speech exceeds scene duration; shorten narration or adjust its audio offset.')
        }
        narrationFiles.set(scene.id, audioPath)
        continue
      }
      if (scene.audio_settings?.narrationSource === 'uploaded') continue
      if (job.job_type !== 'final') continue
      if (!voice) throw new Error('Official Begonsi voice configuration is unavailable.')
      await reportProgress(22 + Math.round((index / Math.max(1, audioScenes.length)) * 8), 'generating_narration')
      const text = renderVoiceTemplate(scene.narration_template, personalizationValues)
      const result = await voiceProvider.synthesize({
        text,
        voiceId: 'zJ72ys7tsUtDi2rbhNPg',
        modelId: 'eleven_v4',
        language: voice.language || 'pt-BR',
        settings: { stability: voice.stability, similarity: voice.similarity, speed: voice.speed },
      })
      const audioPath = join(workingDirectory, `narration-${scene.id}-${randomUUID()}.mp3`)
      await writeFile(audioPath, result.audio, { flag: 'wx' })
      const narrationAsset = await media.uploadFile({
        path: audioPath,
        category: 'order_audio',
        orderId: order.id,
        metadata: {
          jobId: job.id,
          sceneId: scene.id,
          source: 'elevenlabs',
          voiceId: 'zJ72ys7tsUtDi2rbhNPg',
          modelId: 'eleven_v4',
          textLength: text.length,
        },
      })
      const { error: narrationError } = await db.from('media_assets')
        .insert(mediaInsertRecord(narrationAsset, narrationExpiresAt, order.id))
      if (narrationError) {
        try { await media.deleteAsset(narrationAsset) } catch {}
        throw new Error('Generated narration could not be registered.')
      }
      const probe = await probeMedia(audioPath)
      const offset = Number(scene.audio_settings?.audioOffsetSeconds ?? 0)
      const effectiveDuration = probe.duration - Math.max(0, -offset)
      const availableDuration = Number(scene.duration_seconds) - Math.max(0, offset)
      if (!probe.hasAudio || effectiveDuration > availableDuration + 0.05) {
        throw new Error('Personalized speech exceeds scene duration; shorten narration or adjust its audio offset.')
      }
      narrationFiles.set(scene.id, audioPath)
    }

    const outputPath = join(workingDirectory, `result-${randomUUID()}.mp4`)
    const thumbnailPath = join(workingDirectory, `thumbnail-${randomUUID()}.jpg`)
    const aspectRatio = template.render_settings?.aspectRatio ?? template.aspect_ratio ?? '9:16'
    const dimensions = aspectRatio === '16:9' ? { width: 1920, height: 1080 }
      : aspectRatio === '1:1' ? { width: 1080, height: 1080 }
        : { width: 1080, height: 1920 }
    const watermark = job.job_type === 'preview'
      ? { ...(template.render_settings?.watermark ?? {}), enabled: true }
      : false
    await reportProgress(24, 'rendering')
    const renderResult = await renderSequence({
      scenes,
      mediaFiles: localMedia,
      narrationFiles,
      personalization,
      outputPath,
      thumbnailPath,
      tempDir: workingDirectory,
      watermark,
      options: {
        ...dimensions,
        fps: Number(process.env.WORKER_FPS ?? 30),
        timeoutMs: Number(process.env.WORKER_RENDER_TIMEOUT_MS ?? 900000),
      },
      signal: controller.signal,
      onProgress: (progress, stage) => { reportProgress(progress, stage).catch(() => controller.abort()) },
    })
    await reportProgress(98, 'output_validated')
    if (!renderResult.hasVideo || !renderResult.hasAudio) throw new Error('Rendered output failed media validation.')

    await reportProgress(98, 'uploading_result')
    const previewHours = job.job_type === 'preview'
      ? await retentionSetting('preview_ttl_hours', 24, 1, 168) : null
    const configuredExpiry = Date.now() + (job.job_type === 'preview' ? previewHours * 3600000 : paidDays * 86400000)
    const expiresAt = new Date(job.job_type === 'preview' && order.expires_at
      ? Math.min(configuredExpiry, new Date(order.expires_at).getTime())
      : configuredExpiry).toISOString()
    const resultCategory = job.job_type === 'preview' ? 'order_preview' : 'order_final'
    const uploaded = await media.uploadFile({
      path: outputPath,
      category: resultCategory,
      orderId: order.id,
      metadata: { jobId: job.id, templateVersion: template.version, watermarked: job.job_type === 'preview' },
    })
    uploadedAssets.push(uploaded)
    const { data: storedResult, error: resultError } = await db.from('media_assets')
      .insert(mediaInsertRecord(uploaded, expiresAt, order.id)).select('id').single()
    if (resultError) throw new Error('Rendered result could not be registered.')
    insertedAssetIds.push(storedResult.id)

    const thumbnail = await media.uploadFile({ path: thumbnailPath, category: 'order_thumbnail', orderId: order.id })
    uploadedAssets.push(thumbnail)
    const { data: storedThumbnail, error: thumbnailError } = await db.from('media_assets')
      .insert(mediaInsertRecord(thumbnail, expiresAt, order.id)).select('id').single()
    if (thumbnailError) throw new Error('Rendered thumbnail could not be registered.')
    insertedAssetIds.push(storedThumbnail.id)

    const orderStatus = job.job_type === 'preview' ? 'preview_ready' : order.store_order_id ? 'paid' : 'completed'
    const { error: orderError } = await db.from('orders').update({
      production_status: orderStatus,
      ...(job.job_type === 'final' ? { expires_at: expiresAt } : {}),
    }).eq('id', order.id)
    if (orderError) throw new Error('Order status could not be updated.')

    if (job.job_type === 'final' && order.store_order_id) {
      const { data: linkedOrder, error: storeOrderError } = await db.from('store_orders').update({
        final_asset_id: storedResult.id,
        production_status: 'awaiting_review',
        production_progress: 95,
        production_stage: 'awaiting_review',
        production_error: null,
      }).eq('id', order.store_order_id).eq('payment_status', 'completed').select('id').maybeSingle()
      if (storeOrderError || !linkedOrder) throw new Error('Generated result could not be linked to the paid order.')
    }

    await updateJob(job, workerId, {
      status: 'completed',
      progress: 100,
      current_stage: 'completed',
      completed_at: new Date().toISOString(),
      lease_expires_at: null,
      checkpoints: {
        ...(job.checkpoints ?? {}),
        output_asset_id: storedResult.id,
        output_duration_seconds: renderResult.durationSeconds,
        output_width: renderResult.width,
        output_height: renderResult.height,
      },
    })
    uploadedAssets = []
    console.log(JSON.stringify({ event: 'job_completed', jobId: job.id, type: job.job_type }))
  } catch (error) {
    for (const id of insertedAssetIds) {
      try { await db.from('media_assets').delete().eq('id', id) } catch {}
    }
    for (const asset of uploadedAssets) {
      try { await media.deleteAsset(asset) } catch {}
    }
    const retry = Number(job.attempts) < Number(job.max_attempts)
    const delaySeconds = Math.min(3600, 30 * (2 ** Math.max(0, Number(job.attempts) - 1)))
    const errorCode = controller.signal.aborted ? 'worker_cancelled_or_lease_lost'
      : /duration|speech/i.test(error.message) ? 'scene_audio_duration_invalid'
        : /download/i.test(error.message) ? 'private_media_download_failed'
          : /asset|scene|template/i.test(error.message) ? 'template_media_invalid'
            : 'render_or_upload_failed'
    try {
      await updateJob(job, workerId, {
        status: retry ? 'retrying' : 'failed',
        current_stage: retry ? 'retry_wait' : 'failed',
        error_message: errorCode,
        available_at: retry ? new Date(Date.now() + delaySeconds * 1000).toISOString() : new Date().toISOString(),
        completed_at: retry ? null : new Date().toISOString(),
        lease_expires_at: null,
      })
      await db.from('orders').update({ production_status: retry ? 'queued' : 'failed' }).eq('id', job.order_id)
      await db.from('store_orders').update({
        production_status: retry ? 'preparing' : 'failed',
        production_stage: retry ? 'retry_wait' : 'failed',
        production_error: errorCode,
      }).eq('generation_order_id', job.order_id).neq('production_status', 'completed')
    } catch {}
    console.error(JSON.stringify({ event: 'job_failed', jobId: job.id, code: errorCode, retry }))
  } finally {
    clearInterval(heartbeat)
    if (workingDirectory) await rm(workingDirectory, { recursive: true, force: true })
  }
}

async function processOne() {
  const { data, error } = await db.rpc('claim_generation_job', {
    p_worker_id: workerId,
    p_lease_seconds: leaseSeconds,
  })
  if (error) throw new Error('Persistent queue claim failed.')
  const job = Array.isArray(data) ? data[0] : data
  if (!job) return false
  console.log(JSON.stringify({ event: 'job_claimed', jobId: job.id, type: job.job_type, attempt: job.attempts }))
  await processJob(job)
  return true
}

async function maybeRunRetentionCleanup() {
  if (Date.now() < nextRetentionCleanupAt) return
  if (retentionCleanupPromise) return retentionCleanupPromise
  retentionCleanupPromise = (async () => {
    const result = await runRetentionCleanup({ db, media })
    if (result.purgedOrders || result.deletedAssets) {
      console.log(JSON.stringify({ event: 'retention_cleanup', ...result }))
    }
    nextRetentionCleanupAt = Date.now() + 60_000
  })()
  try {
    await retentionCleanupPromise
  } finally {
    retentionCleanupPromise = undefined
  }
}

async function publishWorkerHeartbeat() {
  const { error } = await db.from('app_settings').upsert({
    setting_key: 'render_worker_heartbeat',
    value: { workerId, pid: process.pid },
    is_public: false,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'setting_key' })
  if (error) throw new Error('Worker heartbeat update failed.')
}

async function workerLoop() {
  while (!shuttingDown.value) {
    try {
      const foundJob = await processOne()
      await maybeRunRetentionCleanup()
      if (!foundJob) await new Promise((resolvePromise) => setTimeout(resolvePromise, pollIntervalMs))
    } catch {
      console.error(JSON.stringify({ event: 'worker_poll_failed' }))
      await new Promise((resolvePromise) => setTimeout(resolvePromise, Math.min(30000, pollIntervalMs * 3)))
    }
  }
}

process.on('SIGINT', () => { shuttingDown.value = true })
process.on('SIGTERM', () => { shuttingDown.value = true })

await publishWorkerHeartbeat().catch(() => console.error(JSON.stringify({ event: 'worker_heartbeat_unavailable' })))
const heartbeatTimer = setInterval(() => {
  void publishWorkerHeartbeat().catch(() => console.error(JSON.stringify({ event: 'worker_heartbeat_unavailable' })))
}, 15000)
heartbeatTimer.unref?.()
console.log(JSON.stringify({ event: 'worker_started', workerId, concurrency }))
await Promise.all(Array.from({ length: concurrency }, () => workerLoop()))
clearInterval(heartbeatTimer)
