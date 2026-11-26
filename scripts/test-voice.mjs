import assert from 'node:assert/strict'
import { ElevenLabsProvider, renderVoiceTemplate } from '../server/voice.mjs'

const provider = new ElevenLabsProvider({
  ELEVENLABS_API_KEY: 'test-only-placeholder',
  ELEVENLABS_ENABLED: 'true',
  PAID_GENERATION_AUTHORIZED: 'false',
})

assert.equal(provider.status, 'disabled_until_explicit_authorization')
assert.equal(renderVoiceTemplate('Olá, {{nome}}!', { nome: 'Ana' }), 'Olá, Ana!')

const originalFetch = globalThis.fetch
let fetchCalls = 0
globalThis.fetch = async () => {
  fetchCalls += 1
  throw new Error('Test guard: provider network call must not run.')
}

try {
  await assert.rejects(provider.synthesize({
    text: 'Texto de teste',
    voiceId: 'test-voice',
    modelId: 'test-model',
  }), /Voice generation is disabled\./)
  assert.equal(fetchCalls, 0)
} finally {
  globalThis.fetch = originalFetch
}

console.log('voice-test=passed; paid-provider-call=blocked')
