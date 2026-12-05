import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const MAX_STDERR_BYTES = 12000

function boundedNumber(value, fallback, minimum, maximum) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, number)) : fallback
}

function escapeFilterPath(value) {
  return value.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'").replace(/,/g, '\\,')
}

function safeColor(value, fallback = 'white') {
  if (typeof value !== 'string') return fallback
  if (/^[0-9a-f]{6}$/i.test(value)) return `0x${value}`
  if (/^0x[0-9a-f]{6}(?:@[01](?:\.\d+)?)?$/i.test(value)) return value
  if (['white', 'black', 'yellow', 'red'].includes(value.toLowerCase())) return value.toLowerCase()
  return fallback
}

function formatSeconds(value) {
  return Math.max(0, Number(value)).toFixed(3)
}

function removeControlCharacters(value) {
  return [...value].filter((character) => {
    const code = character.codePointAt(0)
    return !(code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127)
  }).join('')
}

export function runProcess(command, args, { timeoutMs = 600000, signal, onStdout, onStderr } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    let settled = false
    const timeout = setTimeout(() => child.kill('SIGKILL'), timeoutMs)
    const onAbort = () => child.kill('SIGTERM')

    if (signal?.aborted) onAbort()
    else signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout.on('data', (chunk) => onStdout?.(chunk.toString('utf8')))
    child.stderr.on('data', (chunk) => {
      const text = chunk.toString('utf8')
      stderr = (stderr + text).slice(-MAX_STDERR_BYTES)
      onStderr?.(text)
    })
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      signal?.removeEventListener('abort', onAbort)
      reject(error)
    })
    child.on('close', (code, processSignal) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      signal?.removeEventListener('abort', onAbort)
      if (signal?.aborted) reject(new Error('Processing cancelled.'))
      else if (code !== 0) reject(new Error(`Process failed (${code ?? processSignal}): ${stderr.trim().slice(-3000)}`))
      else resolve({ code, stderr })
    })
  })
}

export async function probeMedia(filePath, ffprobePath = process.env.FFPROBE_PATH || 'ffprobe') {
  const { stdout } = await runProcessCapture(ffprobePath, [
    '-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,avg_frame_rate',
    '-of', 'json', filePath,
  ])
  const result = JSON.parse(stdout)
  const streams = result.streams ?? []
  return {
    duration: Number(result.format?.duration ?? 0),
    width: streams.find((stream) => stream.codec_type === 'video')?.width ?? null,
    height: streams.find((stream) => stream.codec_type === 'video')?.height ?? null,
    hasVideo: streams.some((stream) => stream.codec_type === 'video'),
    hasAudio: streams.some((stream) => stream.codec_type === 'audio'),
  }
}

function runProcessCapture(command, args, { timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timeout = setTimeout(() => child.kill('SIGKILL'), timeoutMs)
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8') })
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString('utf8')).slice(-MAX_STDERR_BYTES) })
    child.on('error', (error) => {
      clearTimeout(timeout)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timeout)
      if (code !== 0) reject(new Error(`Process failed (${code}): ${stderr.trim().slice(-3000)}`))
      else resolve({ stdout, stderr })
    })
  })
}

function drawTextFilter(filePath, { fontPath, fontSize, color, x, y }) {
  const fontFile = fontPath ? `fontfile='${escapeFilterPath(fontPath)}':` : "font='Sans':"
  return `drawtext=${fontFile}textfile='${escapeFilterPath(filePath)}':expansion=none:fontsize=${fontSize}:fontcolor=${color}:x=${x}:y=${y}:box=1:boxcolor=black@0.45:boxborderw=18`
}

function textPosition(settings = {}) {
  const vertical = settings.textPosition ?? 'bottom'
  const horizontal = settings.textAlign ?? 'center'
  const y = vertical === 'top' ? '100' : vertical === 'center' ? '(h-text_h)/2' : 'h-text_h-180'
  const x = horizontal === 'left' ? '80' : horizontal === 'right' ? 'w-text_w-80' : '(w-text_w)/2'
  return { x, y }
}

function photoPosition(settings = {}) {
  const photo = settings.photo && typeof settings.photo === 'object' ? settings.photo : {}
  const width = Math.round(boundedNumber(photo.width, 440, 80, 900))
  const height = Math.round(boundedNumber(photo.height, 560, 80, 1100))
  const x = Math.round(boundedNumber(photo.x, 320, 0, 1000))
  const y = Math.round(boundedNumber(photo.y, 700, 0, 1700))
  return { width, height, x, y }
}

function expandTemplate(template, personalization) {
  const values = {
    nome: personalization.child_name ?? '',
    idade: personalization.age === null ? '' : String(personalization.age ?? ''),
    mensagem: personalization.message ?? '',
    conquista: personalization.achievements ?? '',
    presente: personalization.chosen_settings?.presente ?? '',
    cidade: personalization.chosen_settings?.cidade ?? '',
    interesse: personalization.interests ?? '',
  }
  return template.replace(/{{\s*(nome|idade|mensagem|conquista|presente|cidade|interesse)\s*}}/g, (_match, key) => removeControlCharacters(values[key]))
}

async function renderClip({ scene, input, audioPath, musicPath, photoPath, personalization, outputPath, tempDir, watermarkText, watermarkSettings, options, signal }) {
  const duration = Number(scene.duration_seconds)
  const start = Number(scene.trim_start_seconds ?? 0)
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(start) || start < 0) {
    throw new Error('Scene trim settings are invalid.')
  }
  const probe = await probeMedia(input, options.ffprobePath)
  if (!probe.hasVideo) throw new Error('Scene source has no video stream.')
  const sourceDuration = probe.duration
  const end = scene.trim_end_seconds === null ? start + duration : Number(scene.trim_end_seconds)
  if (end <= start || (scene.trim_end_seconds !== null && duration > end - start + 0.05)
      || (sourceDuration > 0 && start + duration > sourceDuration + 0.05)
      || (scene.trim_end_seconds !== null && end > sourceDuration + 0.05)) {
    throw new Error('Scene duration exceeds source media duration.')
  }

  const args = ['-y', '-ss', formatSeconds(start), '-i', input]
  let nextInput = 1
  let narrationInput = null
  let musicInput = null
  let photoInput = null
  if (audioPath) {
    narrationInput = nextInput++
    args.push('-i', audioPath)
  }
  if (musicPath) {
    musicInput = nextInput++
    args.push('-stream_loop', '-1', '-i', musicPath)
  }
  if (photoPath && scene.customization_types?.includes('dynamic_photo')) {
    photoInput = nextInput++
    args.push('-loop', '1', '-framerate', String(options.fps), '-i', photoPath)
  }
  const filterParts = []
  const width = options.width
  const height = options.height
  const fps = options.fps
  filterParts.push(`[0:v]scale=w='min(${width},iw)':h='min(${height},ih)':force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p[vbase]`)
  let videoLabel = 'vbase'

  if (photoInput !== null) {
    const photo = photoPosition(scene.overlay_settings)
    filterParts.push(`[${photoInput}:v]scale=${photo.width}:${photo.height}:force_original_aspect_ratio=decrease,pad=${photo.width}:${photo.height}:(ow-iw)/2:(oh-ih)/2,format=rgba[photo]`)
    filterParts.push(`[${videoLabel}][photo]overlay=${photo.x}:${photo.y}:shortest=1[vphoto]`)
    videoLabel = 'vphoto'
  }

  const overlaySettings = scene.overlay_settings ?? {}
  const displayText = scene.dynamic_text_template
    ? expandTemplate(scene.dynamic_text_template, personalization)
    : scene.fixed_text
  if (displayText) {
    const textFile = join(tempDir, `text-${randomUUID()}.txt`)
    await writeFile(textFile, displayText, 'utf8')
    const position = textPosition(overlaySettings)
    const size = Math.round(boundedNumber(overlaySettings.fontSize, 58, 20, 120))
    const color = safeColor(overlaySettings.fontColor)
    filterParts.push(`[${videoLabel}]${drawTextFilter(textFile, {
      fontPath: options.fontPath,
      fontSize: size,
      color,
      ...position,
    })}[vtext]`)
    videoLabel = 'vtext'
  }

  if (watermarkText) {
    const watermarkFile = join(tempDir, `watermark-${randomUUID()}.txt`)
    await writeFile(watermarkFile, watermarkText, 'utf8')
    const vertical = watermarkSettings?.position ?? 'top'
    filterParts.push(`[${videoLabel}]${drawTextFilter(watermarkFile, {
      fontPath: options.fontPath,
      fontSize: Math.round(boundedNumber(watermarkSettings?.fontSize, 42, 20, 120)),
      color: 'white',
      x: '(w-text_w)/2',
      y: vertical === 'center' ? '(h-text_h)/2' : vertical === 'bottom' ? 'h-text_h-100' : '100',
    })}[vwatermark]`)
    videoLabel = 'vwatermark'
  }

  const fade = scene.transition_settings?.type === 'fade'
    ? boundedNumber(scene.transition_settings.durationSeconds, 0.35, 0.05, Math.min(2, duration / 3)) : 0
  if (fade) {
    filterParts.push(`[${videoLabel}]fade=t=in:st=0:d=${formatSeconds(fade)},fade=t=out:st=${formatSeconds(duration - fade)}:d=${formatSeconds(fade)}[vfade]`)
    videoLabel = 'vfade'
  }

  const audioLabels = []
  const audioSettings = scene.audio_settings ?? {}
  if (probe.hasAudio && audioSettings.removeOriginalAudio !== true) {
    const originalVolume = boundedNumber(audioSettings.originalAudioVolume, 1, 0, 2)
    filterParts.push(`[0:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${originalVolume}[abase]`)
    audioLabels.push('[abase]')
  }
  if (narrationInput !== null) {
    const volume = boundedNumber(audioSettings.narrationVolume, 1, 0, 2)
    const offset = boundedNumber(audioSettings.audioOffsetSeconds, 0, -30, 30)
    const offsetFilter = offset > 0
      ? `,adelay=${Math.round(offset * 1000)}|${Math.round(offset * 1000)}`
      : offset < 0 ? `,atrim=start=${formatSeconds(Math.abs(offset))},asetpts=PTS-STARTPTS` : ''
    filterParts.push(`[${narrationInput}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo${offsetFilter},volume=${volume},apad,atrim=duration=${formatSeconds(duration)}[avoice]`)
    audioLabels.push('[avoice]')
  }
  if (musicInput !== null) {
    const volume = boundedNumber(audioSettings.musicVolume, 0.12, 0, 1)
    filterParts.push(`[${musicInput}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${volume},atrim=duration=${formatSeconds(duration)}[amusic]`)
    audioLabels.push('[amusic]')
  }
  const silenceOnly = audioLabels.length === 0
  if (silenceOnly) {
    const silenceInput = nextInput++
    args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000')
    filterParts.push(`[${silenceInput}:a]atrim=duration=${formatSeconds(duration)}[asilence]`)
    audioLabels.push('[asilence]')
  }
  if (silenceOnly) {
    filterParts.push(`${audioLabels[0]}apad,atrim=duration=${formatSeconds(duration)}[aout]`)
  } else if (audioLabels.length === 1) {
    filterParts.push(`${audioLabels[0]}apad,atrim=duration=${formatSeconds(duration)},loudnorm=I=-16:LRA=11:TP=-1.5[aout]`)
  } else {
    filterParts.push(`${audioLabels.join('')}amix=inputs=${audioLabels.length}:duration=longest:dropout_transition=2,apad,atrim=duration=${formatSeconds(duration)},loudnorm=I=-16:LRA=11:TP=-1.5[aout]`)
  }

  args.push(
    '-filter_complex', filterParts.join(';'),
    '-map', `[${videoLabel}]`, '-map', '[aout]',
    '-t', formatSeconds(duration),
    '-c:v', 'libx264', '-preset', options.preset, '-crf', String(options.crf),
    '-pix_fmt', 'yuv420p', '-r', String(fps),
    '-c:a', 'aac', '-b:a', options.audioBitrate,
    '-movflags', '+faststart', outputPath,
  )
  await runProcess(options.ffmpegPath, args, { timeoutMs: options.timeoutMs, signal })
}

export async function renderSequence({
  scenes,
  mediaFiles,
  narrationFiles = new Map(),
  personalization,
  outputPath,
  thumbnailPath,
  tempDir,
  watermark,
  options = {},
  signal,
  onProgress,
}) {
  if (!Array.isArray(scenes) || scenes.length === 0) throw new Error('Template has no scenes.')
  const settings = {
    ffmpegPath: options.ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg',
    ffprobePath: options.ffprobePath || process.env.FFPROBE_PATH || 'ffprobe',
    fontPath: options.fontPath || process.env.WORKER_FONT_PATH || '',
    width: Math.round(boundedNumber(options.width, 1080, 320, 1920)),
    height: Math.round(boundedNumber(options.height, 1920, 320, 1920)),
    fps: Math.round(boundedNumber(options.fps, 30, 15, 60)),
    crf: Math.round(boundedNumber(options.crf, 23, 18, 30)),
    preset: options.preset && /^(ultrafast|superfast|veryfast|faster|fast|medium|slow)$/.test(options.preset) ? options.preset : 'veryfast',
    audioBitrate: options.audioBitrate && /^\d{2,3}k$/.test(options.audioBitrate) ? options.audioBitrate : '192k',
    timeoutMs: Math.round(boundedNumber(options.timeoutMs, 900000, 30000, 3600000)),
  }
  const clipPaths = []
  const totalDuration = scenes.reduce((sum, scene) => sum + Number(scene.duration_seconds), 0)
  let completedDuration = 0
  const watermarkSettings = typeof watermark === 'object' && watermark !== null ? watermark : {}
  const watermarkEnabled = watermark === true || watermarkSettings.enabled === true
  const watermarkText = watermarkEnabled
    ? (typeof watermarkSettings.text === 'string' && watermarkSettings.text.trim() ? watermarkSettings.text.trim() : 'PRÉVIA • NOEL MÁGICO')
    : null

  for (let index = 0; index < scenes.length; index += 1) {
    const scene = scenes[index]
    const input = mediaFiles.get(scene.video_base_asset_id)
    if (!input) throw new Error('A scene base asset is missing.')
    const audioPath = narrationFiles.get(scene.id)
      ?? (scene.fixed_audio_asset_id ? mediaFiles.get(scene.fixed_audio_asset_id) : null)
    const photoPath = personalization.photo_media_id ? mediaFiles.get(personalization.photo_media_id) : null
    const musicPath = scene.audio_settings?.music_asset_id ? mediaFiles.get(scene.audio_settings.music_asset_id) : null
    const output = join(tempDir, `scene-${String(index).padStart(3, '0')}-${randomUUID()}.mp4`)
    await renderClip({
      scene,
      input,
      audioPath,
      musicPath,
      photoPath,
      personalization,
      outputPath: output,
      tempDir,
      watermarkText,
      watermarkSettings,
      options: settings,
      signal,
    })
    clipPaths.push(output)
    completedDuration += Number(scene.duration_seconds)
    onProgress?.(Math.min(82, Math.round(completedDuration / totalDuration * 82)), `scene_${index + 1}_of_${scenes.length}`)
  }

  const concatPath = join(tempDir, `concat-${randomUUID()}.txt`)
  const concatBody = clipPaths.map((path) => `file '${path.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n')
  await writeFile(concatPath, concatBody, 'utf8')
  await runProcess(settings.ffmpegPath, [
    '-y', '-f', 'concat', '-safe', '0', '-i', concatPath,
    '-c', 'copy', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', outputPath,
  ], {
    timeoutMs: settings.timeoutMs,
    signal,
    onStdout: (text) => {
      const match = text.match(/out_time_ms=(\d+)/)
      if (match && totalDuration > 0) {
        const progress = Math.min(95, 82 + Math.round(Number(match[1]) / 1_000_000 / totalDuration * 13))
        onProgress?.(progress, 'assembling')
      }
    },
  })

  const thumbnailWidth = settings.width >= settings.height ? 480 : 270
  const thumbnailHeight = settings.width >= settings.height ? 270 : 480
  await runProcess(settings.ffmpegPath, [
    '-y', '-ss', '1', '-i', outputPath,
    '-frames:v', '1', '-vf', `scale=${thumbnailWidth}:${thumbnailHeight}:force_original_aspect_ratio=decrease,pad=${thumbnailWidth}:${thumbnailHeight}:(ow-iw)/2:(oh-ih)/2`,
    '-q:v', '3', thumbnailPath,
  ], { timeoutMs: 60000, signal })

  const outputProbe = await probeMedia(outputPath, settings.ffprobePath)
  onProgress?.(98, 'output_validated')
  return {
    durationSeconds: outputProbe.duration,
    width: outputProbe.width,
    height: outputProbe.height,
    hasAudio: outputProbe.hasAudio,
    hasVideo: outputProbe.hasVideo,
    thumbnailPath,
  }
}
