import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderSequence, runProcess } from '../worker/render.mjs'

const root = process.env.WORKER_TEMP_DIR?.trim() || join(tmpdir(), 'noel-magico-tests')
await mkdir(root, { recursive: true })
const directory = await mkdtemp(join(root, 'render-test-'))
const videoPath = join(directory, 'test-source.mp4')
const audioPath = join(directory, 'test-narration.wav')
const photoPath = join(directory, 'test-photo.png')
const outputPath = join(directory, 'test-preview.mp4')
const mutedOutputPath = join(directory, 'test-muted-original.mp4')
const thumbnailPath = join(directory, 'test-thumbnail.jpg')
const fontPath = process.env.WORKER_FONT_PATH || 'C:\\Windows\\Fonts\\arial.ttf'

try {
  await runProcess(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'color=c=navy:s=320x240:r=24:d=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-shortest', videoPath,
  ], { timeoutMs: 60000 })
  await runProcess(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=1.5', '-c:a', 'pcm_s16le', audioPath,
  ], { timeoutMs: 60000 })
  await runProcess(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'color=c=yellow:s=64x64', '-frames:v', '1', photoPath,
  ], { timeoutMs: 60000 })

  const mediaFiles = new Map([
    ['test-video', videoPath],
    ['test-audio', audioPath],
    ['test-photo', photoPath],
  ])
  const scenes = [
    {
      scene_order: 0,
      duration_seconds: 2,
      trim_start_seconds: 0,
      trim_end_seconds: null,
      video_base_asset_id: 'test-video',
      fixed_audio_asset_id: 'test-audio',
      customization_types: ['dynamic_text', 'dynamic_photo'],
      dynamic_text_template: 'Olá {{nome}}!',
      fixed_text: null,
      audio_settings: { narrationVolume: 0.8 },
      overlay_settings: { fontSize: 42, photo: { x: 32, y: 400, width: 180, height: 180 } },
      transition_settings: { type: 'fade', durationSeconds: 0.2 },
    },
    {
      scene_order: 1,
      duration_seconds: 2,
      trim_start_seconds: 0,
      trim_end_seconds: null,
      video_base_asset_id: 'test-video',
      fixed_audio_asset_id: null,
      customization_types: ['fixed'],
      dynamic_text_template: null,
      fixed_text: 'Cena fixa local',
      audio_settings: {},
      overlay_settings: {},
      transition_settings: {},
    },
  ]

  const result = await renderSequence({
    scenes,
    mediaFiles,
    personalization: { child_name: 'Teste', age: 5, message: '', achievements: '', photo_media_id: 'test-photo' },
    outputPath,
    thumbnailPath,
    tempDir: directory,
    watermark: true,
    options: { width: 1080, height: 1920, fps: 30, preset: 'ultrafast', timeoutMs: 180000, fontPath: existsSync(fontPath) ? fontPath : '' },
  })

  assert.equal(result.hasVideo, true)
  assert.equal(result.hasAudio, true)
  assert.equal(result.width, 1080)
  assert.equal(result.height, 1920)
  assert.ok(result.durationSeconds >= 3.8 && result.durationSeconds <= 4.2)
  assert.ok((await stat(outputPath)).size > 1000)
  assert.ok((await stat(thumbnailPath)).size > 100)

  const mutedScene = {
    ...scenes[0],
    fixed_audio_asset_id: null,
    customization_types: ['fixed'],
    dynamic_text_template: null,
    fixed_text: null,
    audio_settings: { removeOriginalAudio: true },
    overlay_settings: {},
    transition_settings: {},
  }
  await renderSequence({
    scenes: [mutedScene],
    mediaFiles,
    personalization: { child_name: 'Teste', age: 5, message: '', achievements: '', photo_media_id: null },
    outputPath: mutedOutputPath,
    thumbnailPath: join(directory, 'muted-thumbnail.jpg'),
    tempDir: directory,
    watermark: false,
    options: { width: 320, height: 568, fps: 24, preset: 'ultrafast', timeoutMs: 180000, fontPath: '' },
  })
  const mutedProbe = await runProcess(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-i', mutedOutputPath, '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-',
  ], { timeoutMs: 60000 })
  const meanVolume = mutedProbe.stderr.match(/mean_volume:\s*(-?\d+(?:\.\d+)?|-inf) dB/i)?.[1]
  assert.ok(meanVolume, 'Muted render must expose audio level diagnostics.')
  assert.ok(meanVolume === '-inf' || Number(meanVolume) < -50, `Original audio leaked into muted render (${meanVolume} dB).`)
  console.log('render-test=passed; scenes=2; audio=text=photo=watermark=fade=original-audio-removal=passed; dimensions=1080x1920')
} finally {
  await rm(directory, { recursive: true, force: true })
}
