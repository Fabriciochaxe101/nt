import { createClient } from '@supabase/supabase-js'

let client

function decodeClaims(token) {
  const parts = token.split('.')
  if (parts.length !== 3) return null

  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
  } catch {
    return null
  }
}

function issuerHost(claims) {
  try { return typeof claims?.iss === 'string' ? new URL(claims.iss).hostname : null } catch { return null }
}

export function getSupabaseClient(env = process.env) {
  if (client) return client

  const urlValue = env.SUPABASE_URL?.trim()
  const key = env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim() || env.SUPABASE_ANON_KEY?.trim()
  if (!urlValue || !key) throw new Error('Supabase server credentials are not configured.')

  let url
  try {
    url = new URL(urlValue)
  } catch {
    throw new Error('SUPABASE_URL is invalid.')
  }
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
    throw new Error('SUPABASE_URL must use HTTPS.')
  }

  const serviceClaims = decodeClaims(key)
  const publishableClaims = publishableKey ? decodeClaims(publishableKey) : null
  if (serviceClaims?.role && serviceClaims.role !== 'service_role') {
    throw new Error('Supabase server key must have service_role permissions.')
  }
  if (publishableClaims?.role && publishableClaims.role !== 'anon') {
    throw new Error('Supabase publishable key must have anon permissions.')
  }
  const issuerHosts = [issuerHost(serviceClaims), issuerHost(publishableClaims)].filter(Boolean)
  if (issuerHosts.some((host) => host !== url.hostname)) {
    throw new Error('Supabase key issuer does not match SUPABASE_URL.')
  }

  client = createClient(url.toString().replace(/\/$/, ''), key, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
    global: { headers: { 'X-Application-Name': 'noel-magico-server' } },
  })
  return client
}

export function getSupabaseConfigurationStatus(env = process.env) {
  const urlValue = env.SUPABASE_URL?.trim()
  const key = env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim() || env.SUPABASE_ANON_KEY?.trim()
  if (!urlValue || !key) return { configured: false, publishableConfigured: Boolean(publishableKey), projectMatches: false }

  try {
    const url = new URL(urlValue)
    const serviceClaims = decodeClaims(key)
    const publishableClaims = publishableKey ? decodeClaims(publishableKey) : null
    const issuerHosts = [issuerHost(serviceClaims), issuerHost(publishableClaims)].filter(Boolean)
    const hasVerifiableIssuers = issuerHosts.length > 0
    return {
      configured: true,
      publishableConfigured: Boolean(publishableKey),
      keysHaveExpectedRoles: (!serviceClaims?.role || serviceClaims.role === 'service_role')
        && (!publishableClaims?.role || publishableClaims.role === 'anon'),
      projectMatches: issuerHosts.some((host) => host !== url.hostname) ? false : hasVerifiableIssuers ? true : null,
    }
  } catch {
    return { configured: true, publishableConfigured: Boolean(publishableKey), keysHaveExpectedRoles: false, projectMatches: false }
  }
}
