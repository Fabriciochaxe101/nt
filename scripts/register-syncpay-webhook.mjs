import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSyncPayClient } from '../server/syncpay.mjs'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
loadEnvironment(resolve(root, '.env'))

const env = process.env
const title = 'Noel Magico - Checkout Pix'

function loadEnvironment(path) {
  let contents
  try {
    contents = readFileSync(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }

  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_][A-Z\d_]*)\s*=\s*(.*)\s*$/i)
    if (!match || process.env[match[1]] !== undefined) continue
    process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2')
  }
}

function webhookUrl() {
  try {
    const configuredOrigin = env.PUBLIC_ORIGIN?.trim()
    const origin = new URL(configuredOrigin)
    if (origin.protocol !== 'https:' || origin.origin !== configuredOrigin.replace(/\/$/, '')) {
      throw new Error()
    }
    return new URL('/api/webhooks/syncpay', origin).toString()
  } catch {
    throw new Error('Defina PUBLIC_ORIGIN como a origem HTTPS exata do site antes de cadastrar o webhook.')
  }
}

async function main() {
  const syncPay = createSyncPayClient(env)
  if (!syncPay.isConfigured) {
    throw new Error('Defina SYNCPAY_CLIENT_ID e SYNCPAY_CLIENT_SECRET no ambiente ou em .env.')
  }

  const url = webhookUrl()
  const existing = (await syncPay.listWebhooks()).filter((webhook) => webhook.url === url)
  if (existing.length) {
    const matchingEvent = existing.find((webhook) => webhook.event === 'transaction')
    if (!matchingEvent) {
      throw new Error('Já existe webhook nesta URL com outro evento. Revise-o na SyncPay antes de continuar.')
    }
    if (!env.SYNCPAY_WEBHOOK_SECRET?.trim()) {
      throw new Error('Webhook já existe, mas a SyncPay não permite recuperar o token. Configure SYNCPAY_WEBHOOK_SECRET ou remova o webhook e execute novamente.')
    }
    console.log(`Webhook já cadastrado: ${matchingEvent.id}. Nenhuma alteração feita.`)
    return
  }

  const created = await syncPay.createWebhook({ title, url })
  if (!Number.isSafeInteger(created.id) || created.event !== 'transaction'
      || created.url !== url || typeof created.token !== 'string' || !created.token) {
    throw new Error('SyncPay criou resposta inesperada. Confira o painel antes de tentar novamente.')
  }

  console.log(`Webhook criado: ${created.id}`)
  console.log(`URL: ${created.url}`)
  console.log('Copie o segredo abaixo para SYNCPAY_WEBHOOK_SECRET no ambiente do servidor:')
  console.log(`SYNCPAY_WEBHOOK_SECRET=${created.token}`)
  console.log('SyncPay exibe esse segredo somente uma vez. Guarde-o antes de fechar esta janela.')
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
