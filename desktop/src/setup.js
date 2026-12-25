const logo = document.getElementById('logo')
const modeCloudBtn = document.getElementById('modeCloudBtn')
const modeLocalBtn = document.getElementById('modeLocalBtn')
const cloudSection = document.getElementById('cloudSection')
const localSection = document.getElementById('localSection')

function selectMode(mode) {
  const isCloud = mode === 'cloud'
  modeCloudBtn.classList.toggle('active', isCloud)
  modeLocalBtn.classList.toggle('active', !isCloud)
  cloudSection.hidden = !isCloud
  localSection.hidden = isCloud
}

modeCloudBtn.addEventListener('click', () => selectMode('cloud'))
modeLocalBtn.addEventListener('click', () => selectMode('local'))

async function refreshPostgresDetection() {
  const detected = await window.evercareDesktop.detectPostgres()
  const detectEl = document.getElementById('detect')
  if (!detected.installed) {
    detectEl.textContent = 'PostgreSQL was not detected on this computer.'
    document.getElementById('missing').hidden = false
    document.getElementById('form').hidden = true
    return
  }
  document.getElementById('missing').hidden = true
  detectEl.innerHTML = `<span class="ok">PostgreSQL ${detected.version} found.</span> Existing databases will not be dropped.`
  document.getElementById('form').hidden = false
  document.getElementById('form').dataset.binDir = detected.binDir
}

async function init() {
  const state = await window.evercareDesktop.getAppStatus()
  if (state && state.logoPath) logo.src = state.logoPath
  if (window.evercareDesktop.getModeConfig) {
    const modeCfg = await window.evercareDesktop.getModeConfig()
    if (modeCfg?.cloudFrontendUrl) {
      document.querySelector('#cloudForm input[name="cloudFrontendUrl"]').value = modeCfg.cloudFrontendUrl
    }
    if (modeCfg?.cloudApiUrl) {
      document.querySelector('#cloudForm input[name="cloudApiUrl"]').value = modeCfg.cloudApiUrl
    }
    if (modeCfg?.mode === 'cloud') {
      selectMode('cloud')
    }
  }
  await refreshPostgresDetection()
}

document.getElementById('downloadPg').addEventListener('click', () => {
  window.evercareDesktop.openPostgresDownload()
})

document.getElementById('recheckPg').addEventListener('click', refreshPostgresDetection)

document.getElementById('cloudForm').addEventListener('submit', async (event) => {
  event.preventDefault()
  const data = Object.fromEntries(new FormData(event.currentTarget).entries())
  document.getElementById('cloudError').textContent = ''
  const result = await window.evercareDesktop.completeCloudSetup({
    cloudFrontendUrl: data.cloudFrontendUrl,
    cloudApiUrl: data.cloudApiUrl,
  })
  if (!result.ok) {
    document.getElementById('cloudError').textContent = result.message
  }
})

document.getElementById('form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.currentTarget
  const data = Object.fromEntries(new FormData(form).entries())
  document.getElementById('error').textContent = ''
  const result = await window.evercareDesktop.completeSetup({
    binDir: form.dataset.binDir,
    host: data.host,
    port: Number(data.port),
    superuser: data.superuser,
    superuserPassword: data.superuserPassword,
    createRestrictedUser: Boolean(data.createRestricted),
  })
  if (!result.ok) {
    document.getElementById('error').textContent = result.message
  }
})

init()
