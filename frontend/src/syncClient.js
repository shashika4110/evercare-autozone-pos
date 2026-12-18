const CONFIGURED_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '')

export async function resolveApiBaseUrl() {
  if (CONFIGURED_API_BASE) {
    return CONFIGURED_API_BASE
  }
  if (window.evercareDesktop?.getApiBaseUrl) {
    try {
      const desktopUrl = await window.evercareDesktop.getApiBaseUrl()
      if (desktopUrl && typeof desktopUrl === 'string') {
        return desktopUrl.trim().replace(/\/+$/, '')
      }
    } catch {
      // Fallback to same-origin relative URLs.
    }
  }
  return ''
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
