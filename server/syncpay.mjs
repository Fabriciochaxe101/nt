import { createHmac, timingSafeEqual } from 'node:crypto'

const apiBaseUrl = 'https://api.syncpayments.com.br/api/partner/v1'
const transactionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export class SyncPayError extends Error {
  constructor(message, statusCode = 503) {
    super(message)
    this.name = 'SyncPayError'
    this.statusCode = statusCode
  }
}

export function createSyncPayClient(env = process.env, fetchImpl = fetch) {
  let accessToken
  let tokenExpiresAt = 0

  async function getAccessToken() {
    if (accessToken && tokenExpiresAt > Date.now() + 30_000) return accessToken

    let response
    try {
      response = await fetchImpl(`${apiBaseUrl}/auth-token`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: env.SYNCPAY_CLIENT_ID?.trim(),
          client_secret: env.SYNCPAY_CLIENT_SECRET?.trim(),
        }),
        signal: AbortSignal.timeout(10_000),
      })
    } catch {
      throw new SyncPayError('Não foi possível conectar à SyncPay.')
    }

    const data = await responseJson(response)
    if (!response.ok || typeof data.access_token !== 'string' || !Number.isFinite(data.expires_in)) {
      throw new SyncPayError('A autenticação da SyncPay falhou.', response.status >= 400 && response.status < 500 ? 503 : 502)
    }

    accessToken = data.access_token
    tokenExpiresAt = Date.now() + Math.max(0, data.expires_in - 60) * 1000
    return accessToken
  }

  async function authorizedRequest(path, options = {}, failureMessage = 'A solicitação à SyncPay falhou.') {
    const token = await getAccessToken()
    let response
    try {
      response = await fetchImpl(`${apiBaseUrl}${path}`, {
        ...options,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          ...options.headers,
        },
        signal: AbortSignal.timeout(10_000),
      })
    } catch {
      throw new SyncPayError('Não foi possível conectar à SyncPay.')
    }

    const data = await responseJson(response)
    if (!response.ok) {
      throw new SyncPayError(failureMessage, response.status >= 400 && response.status < 500 ? 400 : 502)
    }
    return data
  }

  return {
    isConfigured: Boolean(env.SYNCPAY_CLIENT_ID?.trim() && env.SYNCPAY_CLIENT_SECRET?.trim()),

    async listWebhooks() {
      const webhooks = []
      for (let page = 1; page <= 20; page += 1) {
        const data = await authorizedRequest(`/webhooks?per_page=100&page=${page}`)
        const pageWebhooks = Array.isArray(data.data) ? data.data : []
        webhooks.push(...pageWebhooks)
        if (data.meta?.has_more_pages !== true) return webhooks
      }
      throw new SyncPayError('A lista de webhooks da SyncPay excede o limite de páginas.')
    },

    async createWebhook({ title, url }) {
      const data = await authorizedRequest('/webhooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, url, event: 'transaction', trigger_all_products: true }),
      })
      const webhook = data.data && !Array.isArray(data.data) ? data.data : data
      return {
        id: webhook.id,
        url: webhook.url,
        event: webhook.event,
        token: webhook.token,
      }
    },

    async createPixCharge({ amountCents, description, customer, webhookUrl }) {
      let callback
      try {
        callback = new URL(webhookUrl)
      } catch {
        throw new SyncPayError('URL de retorno do pagamento inválida.')
      }
      if (callback.protocol !== 'https:') throw new SyncPayError('URL de retorno do pagamento deve usar HTTPS.')
      const token = await getAccessToken()
      let response
      try {
        response = await fetchImpl(`${apiBaseUrl}/cash-in`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: amountCents / 100,
            description,
            webhook_url: callback.toString(),
            client: customer,
          }),
          signal: AbortSignal.timeout(15_000),
        })
      } catch {
        throw new SyncPayError('A resposta da SyncPay não chegou. Confira o pedido antes de tentar novamente.')
      }

      const data = await responseJson(response)
      if (!response.ok || typeof data.pix_code !== 'string' || data.pix_code.length < 10 || typeof data.identifier !== 'string') {
        throw new SyncPayError('A SyncPay não criou a cobrança Pix.', response.status >= 400 && response.status < 500 ? 422 : 502)
      }

      return { pixCode: data.pix_code, identifier: data.identifier }
    },

    async getTransaction(identifier) {
      if (!transactionIdPattern.test(identifier ?? '')) throw new SyncPayError('Identificador de transação inválido.', 400)
      const response = await authorizedRequest(
        `/transaction/${encodeURIComponent(identifier)}`,
        {},
        'Não foi possível consultar a transação na SyncPay.',
      )
      const transaction = response.data
      if (!transaction || transaction.reference_id !== identifier
          || typeof transaction.currency !== 'string' || typeof transaction.status !== 'string'
          || !Number.isFinite(Number(transaction.amount))
          || typeof transaction.transaction_date !== 'string') {
        throw new SyncPayError('A SyncPay retornou dados de transação inválidos.', 502)
      }
      return {
        referenceId: transaction.reference_id,
        currency: transaction.currency,
        amount: Number(transaction.amount),
        status: transaction.status,
        transactionDate: transaction.transaction_date,
        description: transaction.description,
      }
    },

    verifyWebhookSignature(rawBody, signatureHeader, now = Date.now()) {
      const secret = env.SYNCPAY_WEBHOOK_SECRET?.trim()
      const match = typeof signatureHeader === 'string'
        ? signatureHeader.match(/^t=(\d+),v1=([a-f\d]{64})$/i)
        : null
      if (!secret || !match) return false

      const timestamp = Number(match[1])
      if (!Number.isSafeInteger(timestamp) || Math.abs(Math.floor(now / 1000) - timestamp) > 300) return false

      const expected = createHmac('sha256', secret).update(`${match[1]}.${rawBody}`).digest()
      const supplied = Buffer.from(match[2], 'hex')
      return supplied.length === expected.length && timingSafeEqual(supplied, expected)
    },
  }
}

async function responseJson(response) {
  try {
    return await response.json()
  } catch {
    return {}
  }
}
