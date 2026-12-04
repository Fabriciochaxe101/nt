import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { scrypt, timingSafeEqual, randomBytes, createHmac } from 'node:crypto'
import { promisify } from 'node:util'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCheckoutRouter } from './checkout.mjs'
import { createPlatformRouter } from './platform.mjs'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const dist = resolve(root, 'dist')
const sessionDurationMs = 2 * 60 * 60 * 1000
const loginAttempts = new Map()
const scryptAsync = promisify(scrypt)

loadEnvironment(resolve(root, '.env'))

const adminEmail = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase()
const passwordParts = (process.env.ADMIN_PASSWORD_HASH ?? '').split('$')
const passwordSalt = passwordParts[1]
const expectedPasswordHash = passwordParts[2]
const passwordConfigured = passwordParts[0] === 'scrypt'
  && /^[a-f\d]{32}$/i.test(passwordSalt ?? '')
  && /^[a-f\d]{128}$/i.test(expectedPasswordHash ?? '')
const authConfigured = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail) && passwordConfigured
const cookieName = 'noel_admin_session'
const isProduction = process.env.NODE_ENV === 'production'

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
    const value = match[2].replace(/^(['"])(.*)\1$/, '$2')
    process.env[match[1]] = value
  }
}

function sendJson(response, statusCode, body, extraHeaders = {}) {
  response.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  })
  response.end(JSON.stringify(body))
}

function parseCookies(request) {
  const header = request.headers.cookie ?? ''
  return Object.fromEntries(header.split(';').map((part) => {
    const separator = part.indexOf('=')
    if (separator < 0) return ['', '']
    return [part.slice(0, separator).trim(), part.slice(separator + 1).trim()]
  }).filter(([name]) => name))
}

function signAdminSession(payload) {
  return createHmac('sha256', process.env.ADMIN_PASSWORD_HASH ?? '').update(payload).digest()
}

function getSession(request) {
  const token = parseCookies(request)[cookieName]
  if (!authConfigured || !token || token.length > 2048) return null

  const [payload, signature, ...extra] = token.split('.')
  if (!payload || !signature || extra.length) return null

  try {
    const actualSignature = Buffer.from(signature, 'base64url')
    const expectedSignature = signAdminSession(payload)
    if (actualSignature.length !== expectedSignature.length || !timingSafeEqual(actualSignature, expectedSignature)) return null

    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (session.email !== adminEmail || !Number.isSafeInteger(session.expiresAt) || session.expiresAt <= Date.now()
        || typeof session.nonce !== 'string' || !/^[a-f\d]{32}$/i.test(session.nonce)) return null
    return { token, session }
  } catch {
    return null
  }
}

function setSessionCookie(response, token) {
  const secure = isProduction ? '; Secure' : ''
  response.setHeader('Set-Cookie', `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionDurationMs / 1000}${secure}`)
}

function clearSessionCookie(response) {
  const secure = isProduction ? '; Secure' : ''
  response.setHeader('Set-Cookie', `${cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`)
}

function verifyOrigin(request) {
  if (!isProduction) return true
  const expectedOrigin = process.env.PUBLIC_ORIGIN
  return Boolean(expectedOrigin && request.headers.origin === expectedOrigin)
}

async function readJson(request) {
  if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
    throw Object.assign(new Error('Content-Type inválido.'), { statusCode: 415 })
  }

  let size = 0
  const chunks = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > 8192) throw Object.assign(new Error('Requisição muito grande.'), { statusCode: 413 })
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function allowedLoginAttempt(ip) {
  const now = Date.now()
  const attempts = (loginAttempts.get(ip) ?? []).filter((time) => time > now - 15 * 60 * 1000)
  if (attempts.length >= 5) {
    loginAttempts.set(ip, attempts)
    return false
  }
  attempts.push(now)
  loginAttempts.set(ip, attempts)
  return true
}

async function validCredentials(email, password) {
  if (!authConfigured) return false
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : ''
  const hasPassword = typeof password === 'string' && password.length > 0 && password.length <= 256
  const candidatePassword = hasPassword ? password : ''
  const actual = await scryptAsync(candidatePassword, Buffer.from(passwordSalt, 'hex'), 64)
  const expected = Buffer.from(expectedPasswordHash, 'hex')
  const passwordMatches = timingSafeEqual(actual, expected)
  return normalizedEmail === adminEmail && hasPassword && passwordMatches
}

function securityHeaders(response) {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('X-Frame-Options', 'DENY')
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
}

async function serveStatic(request, response, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    sendJson(response, 404, { error: 'Não encontrado.' })
    return
  }

  let decodedPath
  try {
    decodedPath = decodeURIComponent(pathname)
  } catch {
    sendJson(response, 400, { error: 'Caminho inválido.' })
    return
  }

  const requestedPath = resolve(dist, `.${decodedPath}`)
  if (requestedPath !== dist && !requestedPath.startsWith(`${dist}${sep}`)) {
    sendJson(response, 400, { error: 'Caminho inválido.' })
    return
  }

  let filePath = requestedPath
  try {
    const info = await stat(filePath)
    if (info.isDirectory()) filePath = resolve(filePath, 'index.html')
  } catch {
    filePath = resolve(dist, 'index.html')
  }

  try {
    const body = await readFile(filePath)
    const contentTypes = {
      '.css': 'text/css; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
      '.ico': 'image/x-icon',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.js': 'text/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.mp4': 'video/mp4',
      '.png': 'image/png',
      '.svg': 'image/svg+xml',
      '.webp': 'image/webp',
    }
    const isHtml = extname(filePath) === '.html'
    response.writeHead(200, {
      'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=31536000, immutable',
      'Content-Length': body.length,
      'Content-Type': contentTypes[extname(filePath)] ?? 'application/octet-stream',
    })
    response.end(request.method === 'HEAD' ? undefined : body)
  } catch {
    sendJson(response, 404, { error: 'Arquivo não encontrado.' })
  }
}

const checkoutRouter = createCheckoutRouter({ sendJson, readJson, verifyOrigin, isProduction })
const platformRouter = createPlatformRouter({
  sendJson,
  readJson,
  verifyOrigin,
  getAdminSession: getSession,
  isProduction,
  isCheckoutEnabled: checkoutRouter.isEnabled,
  isCheckoutDatabaseReady: checkoutRouter.isDatabaseReady,
})

const handleRequest = async (request, response) => {
  try {
    securityHeaders(response)
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
    const { pathname } = url

    if (pathname === '/api/admin/session' && request.method === 'GET') {
      const current = getSession(request)
      sendJson(response, 200, { configured: authConfigured, authenticated: Boolean(current), email: current?.session.email ?? null })
      return
    }

    if (pathname === '/api/admin/login' && request.method === 'POST') {
    if (!verifyOrigin(request)) {
      sendJson(response, 403, { error: 'Origem não autorizada.' })
      return
    }
    if (!authConfigured) {
      sendJson(response, 503, { error: 'Autenticação administrativa não configurada no servidor.' })
      return
    }

    const ip = request.socket.remoteAddress ?? 'unknown'
    if (!allowedLoginAttempt(ip)) {
      sendJson(response, 429, { error: 'Muitas tentativas. Aguarde 15 minutos.' })
      return
    }

    try {
      const body = await readJson(request)
      const isValid = await validCredentials(body.email, body.password)
      if (!isValid) {
        sendJson(response, 401, { error: 'E-mail ou senha incorretos.' })
        return
      }

      loginAttempts.delete(ip)
      const session = {
        email: adminEmail,
        expiresAt: Date.now() + sessionDurationMs,
        nonce: randomBytes(16).toString('hex'),
      }
      const payload = Buffer.from(JSON.stringify(session)).toString('base64url')
      const token = `${payload}.${signAdminSession(payload).toString('base64url')}`
      setSessionCookie(response, token)
      sendJson(response, 200, { authenticated: true, email: adminEmail })
    } catch (error) {
      sendJson(response, error.statusCode ?? 400, { error: error.statusCode ? error.message : 'Requisição inválida.' })
    }
      return
    }

    if (pathname === '/api/admin/logout' && request.method === 'POST') {
    if (!verifyOrigin(request)) {
      sendJson(response, 403, { error: 'Origem não autorizada.' })
      return
    }
    clearSessionCookie(response)
    sendJson(response, 200, { authenticated: false })
      return
    }

    if (pathname.startsWith('/api/')) {
      try {
        if (await checkoutRouter.handle(request, response, url)) return
        if (await platformRouter.handle(request, response, url)) return
      } catch {
        if (!response.headersSent) sendJson(response, 503, { error: 'Serviço temporariamente indisponível.' })
        return
      }
      sendJson(response, 404, { error: 'Endpoint não encontrado.' })
      return
    }

    await serveStatic(request, response, pathname)
  } catch {
    if (!response.headersSent) sendJson(response, 500, { error: 'Erro interno do servidor.' })
    else response.destroy()
  }
}

export default handleRequest

if (!process.env.VERCEL) {
  const port = Number(process.env.PORT ?? 3001)
  const server = createServer(handleRequest)
  server.listen(port, '0.0.0.0', () => {
    console.log(`Noel Mágico API listening on port ${port}. Admin auth ${authConfigured ? 'configured' : 'not configured'}.`)
  })
}
