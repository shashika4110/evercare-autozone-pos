const modeSelect = document.getElementById('modeSelect')
const cloudFields = document.getElementById('cloudFields')
const cloudFrontendUrl = document.getElementById('cloudFrontendUrl')
const cloudApiUrl = document.getElementById('cloudApiUrl')
const currentModeBadge = document.getElementById('currentModeBadge')
const modeNote = document.getElementById('modeNote')
const modeError = document.getElementById('modeError')
const saveBtn = document.getElementById('saveBtn')
const cancelBtn = document.getElementById('cancelBtn')

function isValidCloudUrl(raw) {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed)
    const isLocal = parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    return parsed.protocol === 'https:' || isLocal
  } catch {
    return false
  }
}

function updateCurrentBadge(mode) {
  const isCloud = mode === 'cloud'
  currentModeBadge.textContent = isCloud ? 'Cloud Mode (Multi-Device)' : 'Local Mode (This PC Only)'
  currentModeBadge.classList.toggle('cloud', isCloud)
}

function syncFields() {
  const isCloud = modeSelect.value === 'cloud'
  cloudFields.hidden = !isCloud
  cloudFrontendUrl.required = isCloud
  cloudApiUrl.required = isCloud
  modeNote.textContent = isCloud
    ? 'In Cloud Mode, the desktop app connects to your hosted Cloudflare Pages frontend and SnapDeploy API, and never falls back to Local Mode if the cloud is unreachable.'
    : 'In Local Mode, the desktop app runs the local shop server with your local PostgreSQL autospare_pos database. Any saved Cloud URLs are kept for future switching.'
  modeError.textContent = ''
}

modeSelect.addEventListener('change', syncFields)

cancelBtn.addEventListener('click', () => {
  window.close()
})

async function init() {
  if (!window.evercareDesktop || typeof window.evercareDesktop.getModeConfig !== 'function') {
    currentModeBadge.textContent = 'Unavailable'
    modeError.textContent = 'Desktop bridge failed to initialize. Please restart Evercare Autozone.'
    saveBtn.disabled = true
    return
  }

  try {
    const cfg = await window.evercareDesktop.getModeConfig()
    const activeMode = cfg?.mode === 'cloud' ? 'cloud' : 'local'
    modeSelect.value = activeMode
    cloudFrontendUrl.value = cfg?.cloudFrontendUrl || ''
    cloudApiUrl.value = cfg?.cloudApiUrl || ''
    updateCurrentBadge(activeMode)
    syncFields()
  } catch (error) {
    currentModeBadge.textContent = 'Unknown'
    modeError.textContent = error?.message || 'Unable to load current connection mode settings.'
  }
}

document.getElementById('modeForm').addEventListener('submit', async (event) => {
  event.preventDefault()
  modeError.textContent = ''

  const selectedMode = modeSelect.value === 'cloud' ? 'cloud' : 'local'
  const frontendVal = cloudFrontendUrl.value.trim()
  const apiVal = cloudApiUrl.value.trim()

  if (selectedMode === 'cloud') {
    if (!frontendVal) {
      modeError.textContent = 'Please enter a Cloud Frontend URL (e.g. https://evercare-autozone.pages.dev).'
      cloudFrontendUrl.focus()
      return
    }
    if (!isValidCloudUrl(frontendVal)) {
      modeError.textContent = 'Cloud Frontend URL must be a valid https:// URL (e.g. https://evercare-autozone.pages.dev).'
      cloudFrontendUrl.focus()
      return
    }
    if (!apiVal) {
      modeError.textContent = 'Please enter a Cloud Backend API URL (e.g. https://evercare-autozone-api.snapdeploy.app).'
      cloudApiUrl.focus()
      return
    }
    if (!isValidCloudUrl(apiVal)) {
      modeError.textContent = 'Cloud Backend API URL must be a valid https:// URL (e.g. https://evercare-autozone-api.snapdeploy.app).'
      cloudApiUrl.focus()
      return
    }
  }

  saveBtn.disabled = true
  saveBtn.textContent = 'Saving…'
  try {
    const result = await window.evercareDesktop.setModeConfig({
      mode: selectedMode,
      cloudFrontendUrl: frontendVal,
      cloudApiUrl: apiVal,
    })
    if (!result?.ok) {
      modeError.textContent = result?.message || 'Could not save connection mode.'
      saveBtn.disabled = false
      saveBtn.textContent = 'Save & Restart App'
    }
  } catch (error) {
    modeError.textContent = error?.message || 'Could not save connection mode.'
    saveBtn.disabled = false
    saveBtn.textContent = 'Save & Restart App'
  }
})

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init)
} else {
  init()
}
