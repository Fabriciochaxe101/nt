import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createCheckoutRouter } from '../server/checkout.mjs'
import { createSyncPayClient } from '../server/syncpay.mjs'

const env = {
  SYNCPAY_CLIENT_ID: 'test-client-id',
  SYNCPAY_CLIENT_SECRET: 'test-client-secret',
  SYNCPAY_WEBHOOK_SECRET: 'test-webhook-secret',
}
const requests = []
const fetchMock = async (url, options) => {
  requests.push({ url, options })
  if (url.endsWith('/auth-token')) {
    return { ok: true, status: 200, json: async () => ({ access_token: 'test-token', expires_in: 3600 }) }
  }
  if (url.includes('/webhooks?')) {
    return { ok: true, status: 200, json: async () => ({ data: [], meta: { has_more_pages: false } }) }
  }
  if (url.endsWith('/webhooks')) {
    return { ok: true, status: 201, json: async () => ({ id: 42, title: 'Noel Magico - Checkout Pix', url: 'https://loja.example.com/api/webhooks/syncpay', event: 'transaction', token: 'test-webhook-token' }) }
  }
  if (url.includes('/transaction/')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          reference_id: '3df0319d-ecf7-455a-84c4-070aee2779c1',
          currency: 'BRL',
          amount: 24.9,
          status: 'completed',
          transaction_date: '2026-12-01T12:00:00.000000Z',
          description: 'Vídeo personalizado · Pedido 123',
        },
      }),
    }
  }
  return {
    ok: true,
    status: 200,
    json: async () => ({ pix_code: '000201pix-code', identifier: '3df0319d-ecf7-455a-84c4-070aee2779c1' }),
  }
}

const syncPay = createSyncPayClient(env, fetchMock)
assert.deepEqual(await syncPay.listWebhooks(), [])
const createdWebhook = await syncPay.createWebhook({
  title: 'Noel Magico - Checkout Pix',
  url: 'https://loja.example.com/api/webhooks/syncpay',
})
assert.deepEqual(createdWebhook, {
  id: 42,
  url: 'https://loja.example.com/api/webhooks/syncpay',
  event: 'transaction',
  token: 'test-webhook-token',
})
const charge = await syncPay.createPixCharge({
  amountCents: 2490,
  description: 'Vídeo personalizado · Pedido 123',
  customer: { name: 'Ana Silva', email: 'ana@example.com', document: '52998224725', phone: '11999998888' },
  webhookUrl: 'https://loja.example.com/api/webhooks/syncpay/cashin/1234567890abcdef1234567890abcdef',
})
await syncPay.createPixCharge({
  amountCents: 790,
  description: 'Carta · Pedido 456',
  customer: { name: 'Ana Silva', email: 'ana@example.com', document: '52998224725', phone: '11999998888' },
  webhookUrl: 'https://loja.example.com/api/webhooks/syncpay/cashin/abcdef1234567890abcdef1234567890',
})
const transaction = await syncPay.getTransaction(charge.identifier)

assert.equal(charge.pixCode, '000201pix-code')
assert.equal(charge.identifier, '3df0319d-ecf7-455a-84c4-070aee2779c1')
assert.deepEqual(transaction, {
  referenceId: '3df0319d-ecf7-455a-84c4-070aee2779c1',
  currency: 'BRL',
  amount: 24.9,
  status: 'completed',
  transactionDate: '2026-12-01T12:00:00.000000Z',
  description: 'Vídeo personalizado · Pedido 123',
})
assert.equal(requests.filter(({ url }) => url.endsWith('/auth-token')).length, 1)
const webhookRequest = requests.find(({ url }) => url.endsWith('/webhooks'))
assert.deepEqual(JSON.parse(webhookRequest.options.body), {
  title: 'Noel Magico - Checkout Pix',
  url: 'https://loja.example.com/api/webhooks/syncpay',
  event: 'transaction',
  trigger_all_products: true,
})
const cashInRequest = requests.find(({ url }) => url.endsWith('/cash-in'))
assert.equal(JSON.parse(cashInRequest.options.body).amount, 24.9)
assert.equal(JSON.parse(cashInRequest.options.body).webhook_url, 'https://loja.example.com/api/webhooks/syncpay/cashin/1234567890abcdef1234567890abcdef')
assert.equal(JSON.parse(cashInRequest.options.body).client.document, '52998224725')
assert.equal(cashInRequest.options.headers.Authorization, 'Bearer test-token')
assert.equal(requests.some(({ url }) => url.endsWith('/transaction/3df0319d-ecf7-455a-84c4-070aee2779c1')), true)

const checkoutEnv = {
  SYNCPAY_ENABLED: 'true',
  SYNCPAY_CLIENT_ID: 'test-client-id',
  SYNCPAY_CLIENT_SECRET: 'test-client-secret',
  PUBLIC_ORIGIN: 'https://loja.example.com',
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_SECRET_KEY: 'test-supabase-secret',
}
const checkoutRouter = createCheckoutRouter({
  sendJson: (response, statusCode, body) => Object.assign(response, { statusCode, body }),
  readJson: async () => ({}),
  verifyOrigin: () => true,
  isProduction: false,
  env: checkoutEnv,
  getDatabase: () => ({
    from: (table) => ({
      select: (column) => ({
        limit: async (count) => {
          assert.deepEqual([table, column, count], table === 'store_orders'
            ? ['store_orders', 'id', 0]
            : ['syncpay_store_events', 'event_id', 0])
          return { data: [], error: null }
        },
      }),
    }),
  }),
})
const checkoutStatus = {}
assert.equal(await checkoutRouter.handle(
  { method: 'GET' },
  checkoutStatus,
  new URL('https://loja.example.com/api/checkout/status'),
), true)
assert.deepEqual(checkoutStatus, {
  statusCode: 200,
  body: { enabled: true, paymentMethod: 'pix', databaseReady: true, videoFulfillmentReady: false },
})

const unavailableDatabaseRouter = createCheckoutRouter({
  sendJson: (response, statusCode, body) => Object.assign(response, { statusCode, body }),
  readJson: async () => ({}),
  verifyOrigin: () => true,
  isProduction: false,
  env: checkoutEnv,
  getDatabase: () => ({ from: () => ({ select: () => ({ limit: async () => ({ data: null, error: new Error('table unavailable') }) }) }) }),
})
const unavailableDatabaseStatus = {}
assert.equal(await unavailableDatabaseRouter.handle(
  { method: 'GET' },
  unavailableDatabaseStatus,
  new URL('https://loja.example.com/api/checkout/status'),
), true)
assert.deepEqual(unavailableDatabaseStatus, {
  statusCode: 200,
  body: { enabled: false, paymentMethod: 'pix', databaseReady: false, videoFulfillmentReady: false },
})

let checkoutRequestBody
let fakeOrderNumber = 0
const insertedCheckoutOrders = []
const syncPayCustomers = []
const checkoutHandler = createCheckoutRouter({
  sendJson: (response, statusCode, body) => Object.assign(response, { statusCode, body }),
  readJson: async () => checkoutRequestBody,
  verifyOrigin: () => true,
  isProduction: false,
  env: checkoutEnv,
  getDatabase: () => ({
    from: (table) => {
      if (table === 'app_settings') {
        return { select: () => ({ eq() { return this }, maybeSingle: async () => ({ data: { setting_key: 'render_worker_heartbeat' }, error: null }) }) }
      }
      assert.equal(table, 'store_orders')
      return {
        select: () => ({
          eq() { return this },
          limit: async () => ({ data: [], error: null }),
          maybeSingle: async () => ({ data: null, error: null }),
        }),
        insert: (order) => {
          insertedCheckoutOrders.push(order)
          fakeOrderNumber += 1
          const id = `fake-order-${fakeOrderNumber}`
          const publicId = String(fakeOrderNumber).padStart(32, '0')
          return { select: () => ({ single: async () => ({ data: { id, public_id: publicId }, error: null }) }) }
        },
        update: () => ({
          eq() { return this },
          select: () => ({ maybeSingle: async () => ({ data: { id: `fake-order-${fakeOrderNumber}` }, error: null }) }),
        }),
      }
    },
  }),
  syncPayClient: {
    isConfigured: true,
    createPixCharge: async ({ customer }) => {
      syncPayCustomers.push(customer)
      return { identifier: '3df0319d-ecf7-455a-84c4-070aee2779c1', pixCode: '000201pix-code-test' }
    },
  },
})

async function submitCheckout(customer, suffix, personalization = {}) {
  checkoutRequestBody = {
    idempotencyKey: `00000000-0000-4000-8000-${suffix.padStart(12, '0')}`,
    productSlug: 'video-papai-noel',
    customer,
    personalization: { childName: 'Lia', pronunciation: '', age: 5, achievements: '', interests: '', specialMessage: '', scenario: '', ...personalization },
    parentalConsent: true,
  }
  const response = { headers: {}, setHeader(name, value) { this.headers[name] = value } }
  assert.equal(await checkoutHandler.handle(
    { method: 'POST', headers: {}, socket: { remoteAddress: '127.0.0.1' } },
    response,
    new URL('https://loja.example.com/api/checkout/pix'),
  ), true)
  assert.equal(response.statusCode, 201)
}

await submitCheckout({ name: 'Ana Silva', document: '52998224725' }, '1')
await submitCheckout({ name: 'Ana Silva', document: '52998224725', email: 'ANA@example.com', phone: '(11) 99999-8888' }, '2')
await submitCheckout({ name: 'Ana Silva', document: '52998224725' }, '3', { achievements: 'Aprendeu a andar de bicicleta' })
await submitCheckout({ name: 'Ana Silva', document: '52998224725' }, '4', { interests: 'Gosta de dinossauros' })
await submitCheckout({ name: 'Ana Silva', document: '52998224725' }, '5', { specialMessage: 'Continue sendo gentil' })
await submitCheckout({ name: 'Ana Silva', document: '52998224725' }, '6', { achievements: 'Aprendeu a andar', interests: 'Gosta de dinossauros' })
await submitCheckout({ name: 'Ana Silva', document: '52998224725' }, '7', {
  achievements: 'Aprendeu a andar',
  interests: 'Gosta de dinossauros',
  specialMessage: 'Continue sendo gentil',
})
assert.deepEqual(syncPayCustomers.slice(0, 2), [
  { name: 'Ana Silva', document: '52998224725' },
  { name: 'Ana Silva', document: '52998224725', email: 'ana@example.com', phone: '11999998888' },
])
assert.deepEqual(insertedCheckoutOrders.map(({ customer_email }) => customer_email), Array(7).fill(null))
assert.deepEqual(insertedCheckoutOrders.map(({ personalization }) => ({
  achievements: personalization.achievements,
  interests: personalization.interests,
  specialMessage: personalization.specialMessage,
})), [
  { achievements: '', interests: '', specialMessage: '' },
  { achievements: '', interests: '', specialMessage: '' },
  { achievements: 'Aprendeu a andar de bicicleta', interests: '', specialMessage: '' },
  { achievements: '', interests: 'Gosta de dinossauros', specialMessage: '' },
  { achievements: '', interests: '', specialMessage: 'Continue sendo gentil' },
  { achievements: 'Aprendeu a andar', interests: 'Gosta de dinossauros', specialMessage: '' },
  { achievements: 'Aprendeu a andar', interests: 'Gosta de dinossauros', specialMessage: 'Continue sendo gentil' },
])

const rawBody = '{"event":"transaction.updated"}'
const timestamp = Math.floor(Date.now() / 1000)
const signature = createHmac('sha256', env.SYNCPAY_WEBHOOK_SECRET)
  .update(`${timestamp}.${rawBody}`)
  .digest('hex')
assert.equal(syncPay.verifyWebhookSignature(rawBody, `t=${timestamp},v1=${signature}`), true)
assert.equal(syncPay.verifyWebhookSignature(`${rawBody} `, `t=${timestamp},v1=${signature}`), false)
assert.equal(syncPay.verifyWebhookSignature(rawBody, `t=${timestamp - 301},v1=${signature}`), false)

console.log('syncpay-test=passed; real-payment-calls=0')
