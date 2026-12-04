import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { randomBytes, scryptSync } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const adminEmail = 'admin@example.test'
const adminPassword = 'curta123'
const salt = randomBytes(16)
const passwordHash = `scrypt$${salt.toString('hex')}$${scryptSync(adminPassword, salt, 64).toString('hex')}`

async function getFreePort() {
  const portProbe = createServer()
  await new Promise((resolveListen, reject) => {
    portProbe.once('error', reject)
    portProbe.listen(0, '127.0.0.1', resolveListen)
  })
  const address = portProbe.address()
  if (!address || typeof address === 'string') throw new Error('Não foi possível alocar porta de teste.')
  await new Promise((resolveClose, reject) => portProbe.close((error) => error ? reject(error) : resolveClose()))
  return address.port
}

const port = await getFreePort()
const serverEnv = { ...process.env, ADMIN_EMAIL: adminEmail, ADMIN_PASSWORD_HASH: passwordHash, NODE_ENV: 'test', PORT: String(port) }

const server = spawn(process.execPath, ['server/index.mjs'], {
  cwd: root,
  env: serverEnv,
  stdio: 'ignore',
})
const baseUrl = `http://127.0.0.1:${port}`
let secondServer

try {
  let ready = false
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/api/admin/session`)
      if (response.ok) {
        ready = true
        break
      }
    } catch {
      await delay(100)
    }
  }
  assert.equal(ready, true, 'servidor de autenticação iniciou')

  const beforeLogin = await fetch(`${baseUrl}/api/admin/session`)
  assert.deepEqual(await beforeLogin.json(), { configured: true, authenticated: false, email: null })
  const privatePlatformStatus = await fetch(`${baseUrl}/api/admin/platform/status`)
  assert.equal(privatePlatformStatus.status, 401)

  const emptyLogin = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: '' }),
  })
  assert.equal(emptyLogin.status, 401)

  const invalidLogin = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: 'senha-incorreta' }),
  })
  assert.equal(invalidLogin.status, 401)

  const login = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  })
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie, 'login define cookie de sessão')

  const authenticated = await fetch(`${baseUrl}/api/admin/session`, { headers: { Cookie: cookie } })
  assert.deepEqual(await authenticated.json(), { configured: true, authenticated: true, email: adminEmail })

  const platformStatus = await fetch(`${baseUrl}/api/admin/platform/status`, { headers: { Cookie: cookie } })
  assert.equal(platformStatus.status, 200)
  const platformDetails = await platformStatus.json()
  assert.equal(typeof platformDetails.supabase.configured, 'boolean')
  assert.ok(typeof platformDetails.supabase.projectMatches === 'boolean' || platformDetails.supabase.projectMatches === null)
  assert.equal(typeof platformDetails.supabase.databaseReady, 'boolean')
  assert.equal(typeof platformDetails.cloudinary, 'boolean')
  assert.equal('SUPABASE_SECRET_KEY' in platformDetails, false)
  assert.equal('CLOUDINARY_API_SECRET' in platformDetails, false)

  const secondPort = await getFreePort()
  secondServer = spawn(process.execPath, ['server/index.mjs'], {
    cwd: root,
    env: { ...serverEnv, PORT: String(secondPort) },
    stdio: 'ignore',
  })
  const secondUrl = `http://127.0.0.1:${secondPort}`
  let secondReady = false
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`${secondUrl}/api/admin/session`)
      if (response.ok) {
        secondReady = true
        break
      }
    } catch {
      await delay(100)
    }
  }
  assert.equal(secondReady, true, 'segunda instância de autenticação iniciou')
  const authenticatedOnSecondInstance = await fetch(`${secondUrl}/api/admin/session`, { headers: { Cookie: cookie } })
  assert.deepEqual(await authenticatedOnSecondInstance.json(), { configured: true, authenticated: true, email: adminEmail })

  const logout = await fetch(`${baseUrl}/api/admin/logout`, { method: 'POST', headers: { Cookie: cookie } })
  assert.equal(logout.status, 200)
  const clearedCookie = logout.headers.get('set-cookie')?.split(';')[0]
  assert.ok(clearedCookie?.endsWith('='), 'logout limpa cookie da sessão')
  const afterLogout = await fetch(`${baseUrl}/api/admin/session`, { headers: { Cookie: clearedCookie } })
  assert.equal((await afterLogout.json()).authenticated, false)
  console.log('Admin authentication smoke test passed.')
} finally {
  secondServer?.kill()
  server.kill()
}
