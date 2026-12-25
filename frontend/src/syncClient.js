const CONFIGURED_API_BASE = ((typeof import.meta.env !== 'undefined' ? import.meta.env.VITE_API_BASE_URL : '') || '').trim().replace(/\/+$/, '')

export async function resolveApiBaseUrl() {
  if (typeof window !== 'undefined' && window.evercareDesktop?.getApiBaseUrl) {
    try {
      const desktopUrl = await window.evercareDesktop.getApiBaseUrl()
      if (desktopUrl && typeof desktopUrl === 'string' && desktopUrl.trim()) {
        return desktopUrl.trim().replace(/\/+$/, '')
      }
    } catch {
      // Ignore Electron bridge errors and check build-time config.
    }
  }
  if (CONFIGURED_API_BASE) {
    return CONFIGURED_API_BASE
  }
  return ''
}

export async function resolveConnectionMode(apiBaseUrl) {
  if (typeof window !== 'undefined' && window.evercareDesktop?.getModeConfig) {
    try {
      const cfg = await window.evercareDesktop.getModeConfig()
      if (cfg?.mode === 'cloud' || cfg?.mode === 'local') {
        return cfg.mode
      }
    } catch {
      // Fall through to URL-based detection.
    }
  }
  if (apiBaseUrl) return 'cloud'
  if (typeof window !== 'undefined') {
    const host = window.location?.hostname || ''
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return 'cloud'
    }
  }
  return 'local'
}

const WAKE_COOLDOWN_MS = 30000
const WAKE_TIMEOUT_MS = 8000
const lastWakeAttemptByHost = new Map()
const inFlightWakeByHost = new Map()

export const CLOUD_WAKE_BACKOFF_MS = [2000, 3000, 5000, 8000, 10000]

export function getCloudWakeBackoffDelay(attempt) {
  const index = Math.max(0, Math.min(Number(attempt) || 0, CLOUD_WAKE_BACKOFF_MS.length - 1))
  return CLOUD_WAKE_BACKOFF_MS[index]
}

export function resetWakeCooldownForTests() {
  lastWakeAttemptByHost.clear()
  inFlightWakeByHost.clear()
}

export async function wakeCloudBackendIfNeeded(apiBaseUrl, options = {}) {
  if (!apiBaseUrl || typeof fetch !== 'function') return false
  try {
    const parsed = new URL(apiBaseUrl)
    const host = parsed.hostname.toLowerCase()
    const isSnapDeploy = host.endsWith('.containers.snapdeploy.app')
      || host.endsWith('.containers.snapdeploy.dev')
      || host.endsWith('.containers-dev.snapdeploy.app')
      || host.endsWith('.containers.somdip.dev')
    if (!isSnapDeploy) return false

    const subdomain = host.split('.')[0]
    if (!subdomain) return false

    if (inFlightWakeByHost.has(host)) {
      return inFlightWakeByHost.get(host)
    }

    const now = Date.now()
    const lastAttempt = lastWakeAttemptByHost.get(host) || 0
    if (!options.force && now - lastAttempt < WAKE_COOLDOWN_MS) {
      return false
    }
    lastWakeAttemptByHost.set(host, now)

    const isDevHost = host.includes('containers.somdip.dev') || host.includes('containers-dev.snapdeploy.app')
    const platformOrigin = `https://${isDevHost ? 'containers.somdip.dev' : 'snapdeploy.dev'}`
    const wakeUrl = `${platformOrigin}/api/public/wake/${encodeURIComponent(subdomain)}`

    const wakePromise = (async () => {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
      const timeoutId = controller
        ? setTimeout(() => controller.abort(), WAKE_TIMEOUT_MS)
        : null
      try {
        try {
          await fetch(wakeUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller?.signal,
          })
        } catch {
          if (!controller?.signal?.aborted) {
            await fetch(wakeUrl, {
              method: 'POST',
              mode: 'no-cors',
              signal: controller?.signal,
            }).catch(() => {})
          }
        }
        return true
      } finally {
        if (timeoutId !== null) {
          clearTimeout(timeoutId)
        }
        inFlightWakeByHost.delete(host)
      }
    })()

    inFlightWakeByHost.set(host, wakePromise)
    return wakePromise
  } catch {
    return false
  }
}

export function buildApiUrl(baseUrl, pathOrUrl) {
  if (!pathOrUrl) return pathOrUrl
  if (/^https?:\/\//i.test(pathOrUrl)) {
    return pathOrUrl
  }
  if (!baseUrl) {
    return pathOrUrl
  }
  const normalizedPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`
  return `${baseUrl}${normalizedPath}`
}

export function isFinancialMutation(url, method) {
  if (!method || method.toUpperCase() !== 'POST') {
    return false
  }
  return /\/api\/sales\/(?:checkout|guest-payments|guest-account-payments)(?:\?|$)/.test(url)
    || /\/api\/customers\/\d+\/payments(?:\?|$)/.test(url)
}

export function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}
