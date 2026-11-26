import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { v2 as cloudinary } from 'cloudinary'
import { createMediaService } from '../server/media.mjs'
import { runProcess } from '../worker/render.mjs'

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

const projectRoot = new URL('..', import.meta.url)
loadEnvironment(fileURLToPath(new URL('.env', projectRoot)))
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
})

if (!process.env.CLOUDINARY_FOLDER_MODE) {
  const config = await cloudinary.api.config({ settings: true })
  const folderMode = config.settings?.folder_mode
  assert.ok(folderMode === 'dynamic' || folderMode === 'fixed', 'Cloudinary account folder mode could not be verified.')
  process.env.CLOUDINARY_FOLDER_MODE = folderMode
}

const media = createMediaService()
const root = process.env.WORKER_TEMP_DIR?.trim() || join(tmpdir(), 'noel-magico-tests')
await mkdir(root, { recursive: true })
const directory = await mkdtemp(join(root, 'cloudinary-test-'))
const files = {
  image: join(directory, 'temporary-test.png'),
  video: join(directory, 'temporary-test.mp4'),
  audio: join(directory, 'temporary-test.mp3'),
}
const uploaded = []
const templateId = randomUUID()
const orderId = randomUUID()
const testCases = [
  { category: 'character_reference', file: files.image, expectedAccess: 'private' },
  { category: 'template_scene', file: files.video, templateId, version: 1, expectedAccess: 'private' },
  { category: 'template_audio', file: files.audio, templateId, version: 1, expectedAccess: 'private' },
  { category: 'template_music', file: files.audio, templateId, version: 1, expectedAccess: 'private' },
  { category: 'order_audio', file: files.audio, orderId, expectedAccess: 'private' },
  { category: 'template_demo', file: files.video, templateId, version: 1, expectedAccess: 'public' },
  { category: 'order_preview', file: files.video, orderId, expectedAccess: 'private' },
  { category: 'order_final', file: files.video, orderId, expectedAccess: 'private' },
]

let testFailure
try {
  await runProcess(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'color=c=red:s=64x64', '-frames:v', '1', files.image,
  ], { timeoutMs: 60000 })
  await runProcess(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:r=24:d=1',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-an', files.video,
  ], { timeoutMs: 60000 })
  await runProcess(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:a', 'libmp3lame', files.audio,
  ], { timeoutMs: 60000 })

  for (const testCase of testCases) {
    const { category, expectedAccess } = testCase
    const asset = await media.uploadFile({
      path: testCase.file,
      category,
      templateId: testCase.templateId,
      version: testCase.version,
      orderId: testCase.orderId,
      metadata: { testRun: true, testCategory: category },
    })
    uploaded.push(asset)
    const metadata = await media.getMetadata(asset)
    assert.equal(metadata.public_id, asset.publicId)
    assert.ok(metadata.bytes > 0)
    assert.equal(asset.category, category)
    assert.equal(asset.accessLevel, expectedAccess)
    assert.equal(asset.deliveryType, expectedAccess === 'private' ? 'authenticated' : 'upload')

    const unsignedUrl = cloudinary.url(asset.publicId, {
      resource_type: asset.resourceType,
      type: asset.deliveryType,
      secure: true,
      format: asset.format,
    })
    const unsignedResponse = await fetch(unsignedUrl, { method: 'GET' })
    if (expectedAccess === 'private') {
      assert.ok([401, 403, 404].includes(unsignedResponse.status), `${category} asset accepted unsigned delivery.`)
      await unsignedResponse.body?.cancel()
      const temporaryUrl = media.createTemporaryUrl(asset, 300)
      const authorizedResponse = await fetch(temporaryUrl, { method: 'GET' })
      assert.equal(authorizedResponse.status, 200, `${category} temporary download failed.`)
      await authorizedResponse.arrayBuffer()
      console.log(`cloudinary-${category}=upload,metadata,unsigned-denied,signed-download passed`)
    } else {
      assert.equal(unsignedResponse.status, 200, `${category} public delivery failed.`)
      await unsignedResponse.arrayBuffer()
      console.log(`cloudinary-${category}=upload,metadata,public-download passed`)
    }
  }
} catch (error) {
  testFailure = error
}

const deletionResults = await Promise.allSettled(uploaded.map((asset) => media.deleteAsset(asset)))
const failedDeletes = deletionResults.filter((result) => result.status === 'rejected'
  || !['ok', 'not found'].includes(result.value?.result))
await rm(directory, { recursive: true, force: true })
if (failedDeletes.length) throw new Error(`Cloudinary cleanup failed for ${failedDeletes.length} temporary test asset(s).`)
if (testFailure) throw testFailure

console.log('cloudinary-test-cleanup=passed; temporary assets deleted')
