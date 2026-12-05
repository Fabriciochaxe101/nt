const PLACEHOLDERS = new Set(['nome', 'idade', 'mensagem', 'conquista', 'presente', 'cidade', 'interesse'])

function removeControlCharacters(value) {
  return [...value].filter((character) => {
    const code = character.codePointAt(0)
    return !(code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127)
  }).join('')
}

export function renderVoiceTemplate(template, values) {
  if (typeof template !== 'string' || template.length > 2000) throw new Error('Voice template is invalid.')
  return template.replace(/{{\s*([a-z]+)\s*}}/g, (_match, key) => {
    if (!PLACEHOLDERS.has(key)) throw new Error('Voice template contains an unsupported variable.')
    const value = values[key]
    return value === null || value === undefined ? '' : removeControlCharacters(String(value))
  })
}

export class ElevenLabsProvider {
  constructor(env = process.env) {
    this.apiKey = env.ELEVENLABS_API_KEY?.trim() || ''
    this.enabled = env.ELEVENLABS_ENABLED === 'true'
      && env.PAID_GENERATION_AUTHORIZED === 'true'
    this.characterLimit = positiveInteger(env.VOICE_MAX_CHARACTERS, 500, 1, 5000)
  }

  get status() {
    if (!this.apiKey) return 'pending_credentials'
    if (!this.enabled) return 'disabled_until_explicit_authorization'
    return 'configured'
  }

  async synthesize({ text, voiceId, modelId, language = 'pt-BR', settings = {} }) {
    if (!this.apiKey || !this.enabled) throw new Error('Voice generation is disabled.')
    if (typeof text !== 'string' || !text.trim() || text.length > this.characterLimit) {
      throw new Error('Voice text exceeds configured character limit.')
    }
    if (typeof voiceId !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(voiceId)) throw new Error('Voice ID is invalid.')
    if (typeof modelId !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(modelId)) throw new Error('Voice model is invalid.')

    const stability = bounded(settings.stability, 0.5, 0, 1)
    const similarity = bounded(settings.similarity, 0.75, 0, 1)
    const speed = bounded(settings.speed, 1, 0.5, 1.2)
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
        'xi-api-key': this.apiKey,
      },
      body: JSON.stringify({
        text,
        model_id: modelId,
        language_code: language,
        voice_settings: {
          stability,
          similarity_boost: similarity,
          speed,
          style: bounded(settings.style, 0, 0, 1),
          use_speaker_boost: settings.useSpeakerBoost !== false,
        },
      }),
      signal: AbortSignal.timeout(60000),
    })
    if (!response.ok) throw new Error(`Voice provider failed with status ${response.status}.`)
    const contentType = response.headers.get('content-type') ?? ''
    if (!contentType.toLowerCase().startsWith('audio/')) throw new Error('Voice provider returned an unexpected format.')
    const audio = Buffer.from(await response.arrayBuffer())
    if (!audio.length || audio.length > 25 * 1024 * 1024) throw new Error('Voice provider response exceeds media limit.')
    return { audio, format: 'mp3', provider: 'elevenlabs', modelId }
  }
}

export class LocalAudioProvider {
  get status() {
    return 'test_audio_only'
  }

  async synthesize() {
    throw new Error('Local audio provider accepts supplied test files; it does not synthesize speech.')
  }
}

function bounded(value, fallback, minimum, maximum) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, number)) : fallback
}

function positiveInteger(value, fallback, minimum, maximum) {
  const number = Number(value)
  return Number.isSafeInteger(number) ? Math.max(minimum, Math.min(maximum, number)) : fallback
}
