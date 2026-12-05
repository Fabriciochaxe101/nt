import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { fileTypeFromFile } from 'file-type'
import { v2 as cloudinary } from 'cloudinary'

const acceptedTypes = new Map([
  ['image/jpeg', { extension: 'jpg', resourceType: 'image', kind: 'image' }],
  ['image/png', { extension: 'png', resourceType: 'image', kind: 'image' }],
  ['image/webp', { extension: 'webp', resourceType: 'image', kind: 'image' }],
  ['video/mp4', { extension: 'mp4', resourceType: 'video', kind: 'video' }],
  ['video/quicktime', { extension: 'mov', resourceType: 'video', kind: 'video' }],
  ['video/webm', { extension: 'webm', resourceType: 'video', kind: 'video' }],
  ['audio/mpeg', { extension: 'mp3', resourceType: 'video', kind: 'audio' }],
  ['audio/mp4', { extension: 'm4a', resourceType: 'video', kind: 'audio' }],
  ['audio/wav', { extension: 'wav', resourceType: 'video', kind: 'audio' }],
  ['audio/ogg', { extension: 'ogg', resourceType: 'video', kind: 'audio' }],
])

const categoryTypes = {
  character_reference: ['image'],
  template_cover: ['image'],
  template_scene: ['video'],
  template_audio: ['audio'],
  template_music: ['audio'],
  template_demo: ['video'],
  marketing: ['image', 'video'],
  order_photo: ['image'],
  order_audio: ['audio'],
  order_preview: ['video'],
  order_thumbnail: ['image'],
  order_final: ['video'],
  test: ['image', 'video', 'audio'],
}

const publicCategories = new Set(['template_cover', 'template_demo', 'marketing'])

export function createMediaService(env = process.env) {
  const cloudName = env.CLOUDINARY_CLOUD_NAME?.trim()
  const apiKey = env.CLOUDINARY_API_KEY?.trim()
  const apiSecret = env.CLOUDINARY_API_SECRET?.trim()
  const folderMode = env.CLOUDINARY_FOLDER_MODE?.trim() || 'dynamic'

  function configure() {
    if (!cloudName || !apiKey || !apiSecret) {
      throw new Error('Cloudinary server credentials are not configured.')
    }
    if (!['dynamic', 'fixed'].includes(folderMode)) {
      throw new Error('CLOUDINARY_FOLDER_MODE must be dynamic or fixed.')
    }
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true })
  }

  function logicalFolder(category, orderId, templateId, version) {
    const orderCategories = new Set(['order_photo', 'order_audio', 'order_preview', 'order_thumbnail', 'order_final'])
    const templateCategories = new Set([
      'template_cover', 'template_scene', 'template_audio', 'template_music', 'template_demo',
    ])
    if (orderCategories.has(category)) {
      if (!/^[0-9a-f-]{36}$/i.test(orderId ?? '')) throw new Error('Order media requires a valid order ID.')
      const leaf = category === 'order_photo' ? 'photos'
        : category === 'order_audio' ? 'audio'
          : category === 'order_preview' ? 'preview'
            : category === 'order_thumbnail' ? 'preview/thumbnail' : 'final'
      return `papai-noel/orders/${orderId}/${leaf}`
    }
    if (templateCategories.has(category)) {
      if (!/^[0-9a-f-]{36}$/i.test(templateId ?? '')) throw new Error('Template media requires a valid template ID.')
      if (!Number.isInteger(version) || version < 1) throw new Error('Template media requires a valid version.')
      const leaf = category === 'template_cover' ? 'cover'
        : category === 'template_scene' ? 'scenes'
          : category === 'template_audio' ? 'audio'
            : category === 'template_music' ? 'music' : 'demo'
      return `papai-noel/templates/${templateId}/v${version}/${leaf}`
    }
    if (category === 'character_reference') return 'papai-noel/characters'
    if (category === 'marketing') return 'papai-noel/marketing'
    if (category === 'test') return 'papai-noel/test'
    throw new Error('Unsupported media category.')
  }

  async function uploadFile({ path, category, orderId, templateId, version, metadata = {} }) {
    configure()
    if (!Object.hasOwn(categoryTypes, category)) throw new Error('Unsupported media category.')

    const info = await stat(path)
    const maxBytes = Number(env.MEDIA_MAX_UPLOAD_BYTES ?? 262144000)
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || info.size > maxBytes) {
      throw new Error('Media file exceeds configured upload limit.')
    }

    const detected = await fileTypeFromFile(path)
    const type = detected && acceptedTypes.get(detected.mime)
    if (!type || !categoryTypes[category].includes(type.kind)) {
      throw new Error('Media file format does not match its category.')
    }

    const folder = logicalFolder(category, orderId, templateId, version)
    const publicId = randomUUID()
    const isPublic = publicCategories.has(category)
    const deliveryType = isPublic ? 'upload' : 'authenticated'
    const uploadOptions = {
      resource_type: type.resourceType,
      type: deliveryType,
      public_id: publicId,
      ...(folderMode === 'fixed' ? { folder } : { asset_folder: folder }),
      overwrite: false,
      unique_filename: false,
      use_filename: false,
      context: { category },
    }

    const result = await cloudinary.uploader.upload(path, uploadOptions)
    const maxDuration = Number(env.MEDIA_MAX_DURATION_SECONDS ?? 600)
    const maxPixels = Number(env.MEDIA_MAX_PIXELS ?? 40000000)
    const pixelCount = Number(result.width ?? 0) * Number(result.height ?? 0)
    if ((result.duration && result.duration > maxDuration) || pixelCount > maxPixels) {
      try {
        await cloudinary.uploader.destroy(result.public_id, {
          resource_type: result.resource_type,
          type: result.type,
          invalidate: true,
        })
      } catch {}
      throw new Error('Media dimensions or duration exceed configured limits.')
    }
    return {
      assetId: result.asset_id,
      publicId: result.public_id,
      resourceType: result.resource_type,
      deliveryType: result.type,
      accessLevel: isPublic ? 'public' : 'private',
      format: result.format,
      sizeBytes: result.bytes,
      width: result.width ?? null,
      height: result.height ?? null,
      durationSeconds: result.duration ?? null,
      version: result.version,
      category,
      orderId: orderId ?? null,
      templateId: templateId ?? null,
      expiresAt: null,
      metadata: { ...metadata, mimeType: detected.mime, originalExtension: detected.ext },
      publicUrl: isPublic ? result.secure_url : null,
    }
  }

  function createSignedUpload({ category, orderId, templateId, version, sceneId }) {
    configure()
    if (!Object.hasOwn(categoryTypes, category)) throw new Error('Unsupported media category.')
    const folder = logicalFolder(category, orderId, templateId, version)
    const type = categoryTypes[category][0]
    const resourceType = type === 'audio' ? 'video' : type
    const deliveryType = publicCategories.has(category) ? 'upload' : 'authenticated'
    const timestamp = Math.floor(Date.now() / 1000)
    const uploadId = randomUUID()
    const publicId = folderMode === 'fixed' ? `${folder}/${uploadId}` : uploadId
    const contextValues = { category, orderId, templateId, version, sceneId }
    const context = Object.entries(contextValues).filter(([, value]) => value !== null && value !== undefined)
      .map(([key, value]) => `${key}=${value}`).join('|')
    const params = {
      public_id: uploadId,
      timestamp,
      type: deliveryType,
      context,
      overwrite: false,
      unique_filename: false,
      use_filename: false,
      ...(folderMode === 'fixed' ? { folder } : { asset_folder: folder }),
    }
    return {
      cloudName,
      apiKey,
      resourceType,
      deliveryType,
      timestamp,
      publicId,
      params,
      signature: cloudinary.utils.api_sign_request(params, apiSecret),
    }
  }

  async function inspectSignedUpload({ publicId, category, orderId, templateId, version, sceneId, metadata = {} }) {
    configure()
    if (!Object.hasOwn(categoryTypes, category)) throw new Error('Unsupported media category.')
    const type = categoryTypes[category][0]
    const resourceType = type === 'audio' ? 'video' : type
    const deliveryType = publicCategories.has(category) ? 'upload' : 'authenticated'
    const result = await cloudinary.api.resource(publicId, {
      resource_type: resourceType,
      type: deliveryType,
      context: true,
    })
    const folder = logicalFolder(category, orderId, templateId, version)
    const expectedAssetFolder = folderMode === 'dynamic' ? folder : undefined
    const customContext = result.context?.custom ?? result.context
    const expectedContext = { category, orderId, templateId, version, sceneId }
    const contextMatches = Object.entries(expectedContext).every(([key, value]) =>
      value === null || value === undefined || String(customContext?.[key] ?? '') === String(value))
    if (result.public_id !== publicId || result.resource_type !== resourceType || result.type !== deliveryType
        || !contextMatches
        || (expectedAssetFolder && result.asset_folder && result.asset_folder !== expectedAssetFolder)
        || (folderMode === 'fixed' && !result.public_id.startsWith(`${folder}/`))) {
      throw new Error('Uploaded media does not match its signed upload.')
    }
    const format = String(result.format ?? '').toLowerCase()
    const supportedFormats = type === 'video' ? ['mp4', 'mov', 'webm']
      : type === 'audio' ? ['mp3', 'm4a', 'wav', 'ogg'] : ['jpg', 'jpeg', 'png', 'webp']
    if (!supportedFormats.includes(format)) throw new Error('Uploaded media format is not supported.')
    const maxBytes = Number(env.MEDIA_MAX_UPLOAD_BYTES ?? 262144000)
    const maxDuration = Number(env.MEDIA_MAX_DURATION_SECONDS ?? 600)
    const maxPixels = Number(env.MEDIA_MAX_PIXELS ?? 40000000)
    const pixelCount = Number(result.width ?? 0) * Number(result.height ?? 0)
    if (!Number.isSafeInteger(Number(result.bytes)) || result.bytes > maxBytes
        || (result.duration && result.duration > maxDuration) || pixelCount > maxPixels) {
      throw new Error('Media dimensions, duration or size exceed configured limits.')
    }
    return {
      assetId: result.asset_id,
      publicId: result.public_id,
      resourceType: result.resource_type,
      deliveryType: result.type,
      accessLevel: publicCategories.has(category) ? 'public' : 'private',
      format,
      sizeBytes: result.bytes,
      width: result.width ?? null,
      height: result.height ?? null,
      durationSeconds: result.duration ?? null,
      version: result.version,
      category,
      orderId: orderId ?? null,
      templateId: templateId ?? null,
      expiresAt: null,
      metadata: { ...metadata, source: 'signed_browser_upload' },
      publicUrl: publicCategories.has(category) ? result.secure_url : null,
    }
  }

  async function getMetadata(asset) {
    configure()
    return cloudinary.api.resource(asset.publicId, {
      resource_type: asset.resourceType,
      type: asset.deliveryType,
    })
  }

  function createTemporaryUrl(asset, ttlSeconds = 300, attachment = false) {
    configure()
    if (asset.accessLevel !== 'private' || asset.deliveryType === 'upload') {
      throw new Error('Temporary URLs are only available for private media.')
    }
    const ttl = Math.max(30, Math.min(900, Math.floor(ttlSeconds)))
    return cloudinary.utils.private_download_url(asset.publicId, asset.format, {
      resource_type: asset.resourceType,
      type: asset.deliveryType,
      expires_at: Math.floor(Date.now() / 1000) + ttl,
      attachment,
    })
  }

  function createPublicUrl(asset) {
    configure()
    if (asset.accessLevel !== 'public' || asset.deliveryType !== 'upload') {
      throw new Error('Public URLs are only available for public media.')
    }
    return cloudinary.url(asset.publicId, {
      resource_type: asset.resourceType,
      type: asset.deliveryType,
      secure: true,
      format: asset.format,
    })
  }

  async function deleteAsset(asset) {
    configure()
    return cloudinary.uploader.destroy(asset.publicId, {
      resource_type: asset.resourceType,
      type: asset.deliveryType,
      invalidate: true,
    })
  }

  return {
    uploadFile,
    createSignedUpload,
    inspectSignedUpload,
    getMetadata,
    createTemporaryUrl,
    createPublicUrl,
    deleteAsset,
    isConfigured: Boolean(cloudName && apiKey && apiSecret),
  }
}
