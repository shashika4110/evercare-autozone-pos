const { app, BrowserWindow, Menu, dialog, ipcMain, shell, session } = require('electron')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')
const {
  ensureAppDirectories,
  backendLogPath,
  versionStatePath,
  backupDir,
  logsDir,
  packagedResources,
} = require('./paths')
const {
  loadRuntimeSettings,
  readPublicConfig,
  writePublicConfig,
  normalizeMode,
  normalizeCloudApiUrl,
  saveSecrets,
  generateJwtSecret,
  generatePassword,
  envOverridesPresent,
} = require('./credentials')
const { detectPostgres, databaseExists, setupDatabase, DATABASE_NAME } = require('./postgres')
const { backupDatabase, restoreDatabase, validateBackup, automaticBackupIfNeeded, listBackupDestinations } = require('./backup')
const { choosePort, waitForHealth, startBackend, stopBackend, backendRunning, lastLogExcerpt } = require('./backendProcess')

let mainWindow = null
let splashWindow = null
let setupWindow = null
let modeWindow = null
let runtime = null
let starting = false

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const existing = mainWindow || splashWindow || setupWindow
    if (existing) {
      if (existing.isMinimized()) existing.restore()
      existing.focus()
    }
  })
}

function logoPath() {
  const packaged = path.join(packagedResources(), 'branding', 'evercare-autozone-logo.png')
  if (fs.existsSync(packaged)) return packaged
  const buildPng = path.join(__dirname, '..', 'build', 'icon.png')
  if (fs.existsSync(buildPng)) return buildPng
  return path.join(__dirname, '..', '..', 'frontend', 'public', 'evercare-autozone-logo.png')
}

function createMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Backup database…',
          click: () => runBackupInteractive(),
        },
        {
          label: 'Restore database…',
          click: () => runRestoreInteractive(),
        },
        { type: 'separator' },
        {
          label: 'Open backup folder',
          click: () => {
            ensureAppDirectories()
            shell.openPath(backupDir())
          },
        },
        {
          label: 'Open logs folder',
          click: () => {
            ensureAppDirectories()
            shell.openPath(logsDir())
          },
        },
        {
          label: 'Connection mode (Local / Cloud)…',
          click: () => showModeSettings(),
        },
        {
          label: 'Cloud API status…',
          click: () => {
            const mode = configuredMode()
            const frontendUrl = configuredCloudFrontendUrl()
            const apiUrl = configuredCloudApiUrl()
            dialog.showMessageBox({
              type: 'info',
              title: 'Connection Mode Status',
              message: mode === 'cloud'
                ? 'Active Mode: Cloud Mode (Multi-Device)'
                : 'Active Mode: Local Mode (This PC Only)',
              detail: mode === 'cloud'
                ? `Frontend URL: ${frontendUrl || 'Not set'}\nBackend API URL: ${apiUrl || 'Not set'}\n\nDesktop and mobile share the same cloud backend and Neon PostgreSQL database.`
                : 'Running local shop server with local PostgreSQL database (autospare_pos).',
            })
          },
        },
        { type: 'separator' },
        { role: 'quit', label: 'Exit' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'About Evercare Autozone',
          click: () => dialog.showMessageBox({
            type: 'info',
            title: 'Evercare Autozone',
            message: `Evercare Autozone v${app.getVersion()}`,
            detail: 'Business management for Evercare Autozone (Pvt) Ltd.\nThe installer never deletes PostgreSQL data or the autospare_pos database.',
          }),
        },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function configuredCloudApiUrl() {
  const envUrl = normalizeCloudApiUrl(process.env.EVERCARE_CLOUD_API_URL)
  if (envUrl) return envUrl
  const cfg = readPublicConfig()
  return normalizeCloudApiUrl(cfg?.cloudApiUrl)
}

function configuredCloudFrontendUrl() {
  const envUrl = normalizeCloudApiUrl(process.env.EVERCARE_CLOUD_FRONTEND_URL)
  if (envUrl) return envUrl
  const cfg = readPublicConfig()
  return normalizeCloudApiUrl(cfg?.cloudFrontendUrl)
}

function configuredMode() {
  const envMode = String(process.env.EVERCARE_MODE || '').trim().toLowerCase()
  if (envMode === 'cloud' || envMode === 'local') return envMode
  const cfg = readPublicConfig()
  if (cfg?.mode === 'cloud' || cfg?.mode === 'local') return cfg.mode
  if (!loadRuntimeSettings() && (configuredCloudFrontendUrl() || configuredCloudApiUrl())) {
    return 'cloud'
  }
  return 'local'
}

function isTrustedLocalOrigin(urlString) {
  try {
    const parsed = new URL(urlString)
    const cloudApi = configuredCloudApiUrl()
    const cloudFrontend = configuredCloudFrontendUrl()
    if ((cloudApi && parsed.origin === cloudApi) || (cloudFrontend && parsed.origin === cloudFrontend)) {
      return true
    }
    return parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
  } catch {
    return false
  }
}

function configureMediaPermissions() {
  session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (permission === 'media' && isTrustedLocalOrigin(requestingOrigin)) {
      return true
    }
    return false
  })
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'media' && isTrustedLocalOrigin(webContents.getURL())) {
      callback(true)
      return
    }
    callback(false)
  })
}

function applyWindowSecurity(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    try {
      const parsed = new URL(url)
      const cloudApi = configuredCloudApiUrl()
      const cloudFrontend = configuredCloudFrontendUrl()
      const allowed = parsed.protocol === 'file:'
        || (cloudApi && parsed.origin === cloudApi)
        || (cloudFrontend && parsed.origin === cloudFrontend)
        || ((parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') && parsed.protocol === 'http:')
      if (!allowed) {
        event.preventDefault()
      }
    } catch {
      event.preventDefault()
    }
  })
}

function browserPrefs() {
  return {
    preload: path.join(__dirname, 'preload.js'),
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
  }
}

function updateSplashDom(script) {
  if (!splashWindow || splashWindow.isDestroyed()) return
  const run = () => {
    if (!splashWindow || splashWindow.isDestroyed()) return
    splashWindow.webContents.executeJavaScript(script).catch(() => {})
  }
  if (splashWindow.webContents.isLoading()) {
    splashWindow.webContents.once('did-finish-load', run)
  } else {
    run()
  }
}

function showSplash(message) {
  if (!splashWindow) {
    splashWindow = new BrowserWindow({
      width: 560,
      height: 420,
      frame: true,
      resizable: false,
      show: true,
      title: 'Evercare Autozone',
      icon: logoPath(),
      webPreferences: browserPrefs(),
    })
    applyWindowSecurity(splashWindow)
    splashWindow.loadFile(path.join(__dirname, 'splash.html'))
    splashWindow.on('closed', () => {
      splashWindow = null
    })
  }
  updateSplashDom(
    `document.getElementById('status').textContent = ${JSON.stringify(message)}; document.getElementById('status').className = ''; document.getElementById('retry').hidden = true;`
  )
}

function showSplashError(message) {
  if (!splashWindow) showSplash(message)
  const excerpt = lastLogExcerpt(1500)
  const text = excerpt ? `${message}\n\n${excerpt}` : message
  updateSplashDom(
    `document.getElementById('status').textContent = ${JSON.stringify(text)}; document.getElementById('status').className = 'error'; document.getElementById('retry').hidden = false;`
  )
}

function showSetup() {
  setupWindow = new BrowserWindow({
    width: 820,
    height: 780,
    title: 'Evercare Autozone Setup',
    icon: logoPath(),
    webPreferences: browserPrefs(),
  })
  applyWindowSecurity(setupWindow)
  setupWindow.loadFile(path.join(__dirname, 'setup.html'))
  setupWindow.on('closed', () => {
    setupWindow = null
  })
}

function showModeSettings() {
  if (modeWindow && !modeWindow.isDestroyed()) {
    modeWindow.focus()
    return
  }
  const hasParent = Boolean(mainWindow && !mainWindow.isDestroyed())
  modeWindow = new BrowserWindow({
    width: 580,
    height: 600,
    minWidth: 520,
    minHeight: 540,
    useContentSize: true,
    resizable: true,
    show: false,
    backgroundColor: '#efe8dc',
    autoHideMenuBar: true,
    parent: hasParent ? mainWindow : undefined,
    modal: hasParent,
    title: 'Connection Mode — Evercare Autozone',
    icon: logoPath(),
    webPreferences: browserPrefs(),
  })
  modeWindow.removeMenu()
  applyWindowSecurity(modeWindow)

  let shown = false
  const revealModeWindow = () => {
    if (shown || !modeWindow || modeWindow.isDestroyed()) return
    shown = true
    modeWindow.show()
    modeWindow.focus()
  }
  const fallbackTimer = setTimeout(revealModeWindow, 1200)
  modeWindow.once('ready-to-show', () => {
    clearTimeout(fallbackTimer)
    revealModeWindow()
  })
  modeWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    clearTimeout(fallbackTimer)
    dialog.showErrorBox(
      'Connection Mode Error',
      `Unable to load Connection Mode settings (${errorDescription} / ${errorCode}).`
    )
    if (modeWindow && !modeWindow.isDestroyed()) {
      modeWindow.close()
    }
  })
  modeWindow.webContents.on('render-process-gone', (_event, details) => {
    clearTimeout(fallbackTimer)
    dialog.showErrorBox(
      'Connection Mode Error',
      `Connection Mode window stopped unexpectedly (${details?.reason || 'unknown'}).`
    )
    if (modeWindow && !modeWindow.isDestroyed()) {
      modeWindow.close()
    }
  })
  modeWindow.on('closed', () => {
    clearTimeout(fallbackTimer)
    modeWindow = null
  })
  modeWindow.loadFile(path.join(__dirname, 'mode.html')).catch((error) => {
    clearTimeout(fallbackTimer)
    dialog.showErrorBox('Connection Mode Error', `Unable to open Connection Mode settings: ${error.message}`)
    if (modeWindow && !modeWindow.isDestroyed()) {
      modeWindow.close()
    }
  })
}

async function startApplication() {
  if (starting) return
  starting = true
  ensureAppDirectories()
  const mode = configuredMode()
  if (mode === 'cloud') {
    runtime = null
    const cloudFrontendUrl = configuredCloudFrontendUrl()
    const cloudApiUrl = configuredCloudApiUrl()
    if (!cloudFrontendUrl || !cloudApiUrl) {
      showSplashError(
        'Cloud Mode is enabled, but Cloud Frontend URL or Cloud Backend API URL is missing.\n\nUse File -> Connection mode (Local / Cloud) to configure both URLs or switch to Local Mode.'
      )
      starting = false
      return
    }
    showSplash(`Connecting to Evercare Autozone Cloud (${cloudFrontendUrl})…`)
    try {
      await session.defaultSession.clearCache()
      const cloudWin = new BrowserWindow({
        width: 1440,
        height: 900,
        minWidth: 1100,
        minHeight: 720,
        show: false,
        title: 'Evercare Autozone (Cloud Mode)',
        icon: logoPath(),
        webPreferences: browserPrefs(),
      })
      mainWindow = cloudWin
      applyWindowSecurity(cloudWin)
      cloudWin.webContents.once('did-fail-load', (_event, errorCode, errorDescription) => {
        if (!cloudWin.isDestroyed()) {
          cloudWin.destroy()
        }
        mainWindow = null
        showSplashError(
          `Unable to reach Evercare Autozone Cloud (${cloudFrontendUrl}).\n\nError: ${errorDescription} (${errorCode})\nCloud Mode will not fall back to Local Mode. Check your internet connection or use File -> Connection mode.`
        )
      })
      cloudWin.webContents.once('did-finish-load', () => {
        if (!cloudWin.isDestroyed()) {
          cloudWin.show()
        }
        if (splashWindow) splashWindow.close()
        if (setupWindow) setupWindow.close()
      })
      cloudWin.on('closed', () => {
        if (mainWindow === cloudWin) mainWindow = null
      })
      await cloudWin.loadURL(cloudFrontendUrl)
    } catch (error) {
      showSplashError(`Cloud Mode connection failed: ${error.message}`)
    } finally {
      starting = false
    }
    return
  }

  runtime = loadRuntimeSettings()
  if (!runtime) {
    starting = false
    showSetup()
    return
  }
  showSplash('Starting the Evercare Autozone server…')
  try {
    const port = await choosePort(runtime.config.serverPort || 18080)
    runtime.config.serverPort = port
    const appVersion = app.getVersion()
    const previous = fs.existsSync(versionStatePath())
      ? JSON.parse(fs.readFileSync(versionStatePath(), 'utf8'))
      : null
    if (!envOverridesPresent() && (!previous || previous.version !== appVersion)) {
      showSplash('Creating a safety backup before starting…')
      await automaticBackupIfNeeded({
        config: runtime.config,
        secrets: runtime.secrets,
        reason: previous ? 'upgrade' : 'first-start',
      })
      fs.writeFileSync(versionStatePath(), JSON.stringify({ version: appVersion, at: new Date().toISOString() }, null, 2))
    }
    showSplash('Starting the shop server…')
    startBackend({
      jdbcUrl: runtime.jdbcUrl,
      username: runtime.config.username,
      password: runtime.secrets.dbPassword,
      jwtSecret: runtime.secrets.jwtSecret,
      port,
    })
    const health = await waitForHealth(port)
    if (health === 503) {
      throw new Error('The server started but PostgreSQL is not reachable. Confirm PostgreSQL is running and the saved database credentials are correct.')
    }
    await session.defaultSession.clearCache()
    mainWindow = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 1100,
      minHeight: 720,
      title: 'Evercare Autozone',
      icon: logoPath(),
      webPreferences: browserPrefs(),
    })
    applyWindowSecurity(mainWindow)
    mainWindow.loadURL(`http://127.0.0.1:${port}/`)
    mainWindow.on('closed', () => {
      mainWindow = null
    })
    if (splashWindow) {
      splashWindow.close()
    }
    if (setupWindow) {
      setupWindow.close()
    }
  } catch (error) {
    showSplashError(error.message)
  } finally {
    starting = false
  }
}

async function runBackup(notify, destinationDir) {
  if (configuredMode() === 'cloud') {
    const message = 'Local database backup is only available in Local Mode. Cloud Mode uses your Neon cloud database.'
    if (notify) dialog.showErrorBox('Backup unavailable in Cloud Mode', message)
    return { ok: false, message }
  }
  runtime = runtime || loadRuntimeSettings()
  if (!runtime) {
    if (notify) {
      dialog.showErrorBox('Backup unavailable', 'Complete first-run setup before backing up.')
    }
    return { ok: false, message: 'Complete first-run setup before backing up.' }
  }
  try {
    const result = await backupDatabase({
      config: runtime.config,
      secrets: runtime.secrets,
      destinationDir: destinationDir || backupDir(),
      label: runtime.config.database,
    })
    if (notify) {
      dialog.showMessageBox({
        type: 'info',
        title: 'Backup complete',
        message: 'Database backup created.',
        detail: result.filePath,
      })
    }
    return { ok: true, ...result }
  } catch (error) {
    if (notify) {
      dialog.showErrorBox('Backup failed', error.message)
    }
    return { ok: false, message: error.message }
  }
}

async function runBackupInteractive() {
  runtime = runtime || loadRuntimeSettings()
  if (!runtime) {
    dialog.showErrorBox('Backup unavailable', 'Complete first-run setup before backing up.')
    return
  }
  ensureAppDirectories()
  const selected = await dialog.showOpenDialog({
    title: 'Select backup destination folder or USB drive',
    defaultPath: backupDir(),
    buttonLabel: 'Save Backup Here',
    properties: ['openDirectory', 'createDirectory'],
  })
  if (selected.canceled || !selected.filePaths[0]) {
    return
  }
  await runBackup(true, selected.filePaths[0])
}

async function restartBackendIfNeeded() {
  if (!runtime || backendRunning()) return
  startBackend({
    jdbcUrl: runtime.jdbcUrl,
    username: runtime.config.username,
    password: runtime.secrets.dbPassword,
    jwtSecret: runtime.secrets.jwtSecret,
    port: runtime.config.serverPort || 18080,
  })
  await waitForHealth(runtime.config.serverPort || 18080)
}

async function runRestoreInteractive() {
  if (configuredMode() === 'cloud') {
    dialog.showErrorBox(
      'Restore unavailable in Cloud Mode',
      'Local database restore is only available in Local Mode.'
    )
    return
  }
  runtime = runtime || loadRuntimeSettings()
  if (!runtime) {
    dialog.showErrorBox('Restore unavailable', 'Complete first-run setup before restoring.')
    return
  }
  const selected = await dialog.showOpenDialog({
    title: 'Select an Evercare Autozone database backup',
    defaultPath: backupDir(),
    filters: [{ name: 'PostgreSQL backup', extensions: ['dump'] }],
    properties: ['openFile'],
  })
  if (selected.canceled || !selected.filePaths[0]) {
    return
  }
  const filePath = selected.filePaths[0]
  try {
    await validateBackup(filePath, runtime.config)
  } catch (error) {
    dialog.showErrorBox('Invalid backup', error.message)
    return
  }
  const confirmed = await dialog.showMessageBox({
    type: 'warning',
    buttons: ['Cancel', 'I understand, continue'],
    defaultId: 0,
    cancelId: 0,
    title: 'Restore confirmation',
    message: 'Restore will replace the current autospare_pos data with this backup.',
    detail: 'An automatic safety backup of the current database will be created before restoring.',
  })
  if (confirmed.response !== 1) {
    return
  }
  const typed = await dialog.showMessageBox({
    type: 'warning',
    buttons: ['Cancel', 'Restore now'],
    defaultId: 0,
    cancelId: 0,
    title: 'Final restore confirmation',
    message: 'This cannot be undone except by restoring another backup.',
    detail: `File:\n${filePath}\n\nPress Restore now only if you intend to replace the current business database.`,
  })
  if (typed.response !== 1) {
    return
  }
  const wasRunning = backendRunning()
  try {
    if (wasRunning) {
      await stopBackend()
    }
    const result = await restoreDatabase({
      config: runtime.config,
      secrets: runtime.secrets,
      filePath,
    })
    dialog.showMessageBox({
      type: 'info',
      title: 'Restore complete',
      message: 'The backup was restored. Evercare Autozone will now restart.',
      detail: `Pre-restore safety backup saved to:\n${result.safetyBackupPath}`,
    })
    app.relaunch()
    app.exit(0)
  } catch (error) {
    if (wasRunning) {
      await restartBackendIfNeeded().catch(() => {})
    }
    dialog.showErrorBox('Restore failed', error.message)
  }
}

ipcMain.handle('app:status', () => ({
  logoPath: pathToFileURL(logoPath()).href,
  message: 'Starting Evercare Autozone…',
  configured: Boolean(loadRuntimeSettings()),
}))

ipcMain.handle('setup:state', () => ({
  configured: Boolean(loadRuntimeSettings()),
  postgres: detectPostgres(),
}))

ipcMain.handle('setup:detectPostgres', () => detectPostgres())
ipcMain.handle('setup:openPostgresDownload', () =>
  shell.openExternal('https://www.enterprisedb.com/downloads/postgres-postgresql-downloads'))

ipcMain.handle('setup:completeCloud', async (_event, payload = {}) => {
  const cloudFrontendUrl = normalizeCloudApiUrl(payload.cloudFrontendUrl)
  const cloudApiUrl = normalizeCloudApiUrl(payload.cloudApiUrl)
  if (!cloudFrontendUrl) {
    return { ok: false, message: 'Enter a valid https:// Cloud Frontend URL (Cloudflare Pages).' }
  }
  if (!cloudApiUrl) {
    return { ok: false, message: 'Enter a valid https:// Cloud Backend API URL (SnapDeploy).' }
  }
  writePublicConfig({
    mode: 'cloud',
    cloudFrontendUrl,
    cloudApiUrl,
  })
  if (setupWindow) {
    setupWindow.close()
  }
  await startApplication()
  return { ok: true }
})

ipcMain.handle('setup:complete', async (_event, payload) => {
  try {
    const detected = detectPostgres()
    const binDir = payload.binDir || detected.binDir
    if (!binDir) {
      return { ok: false, message: 'PostgreSQL was not found. Install PostgreSQL 17 and retry.' }
    }
    const exists = await databaseExists({
      binDir,
      host: payload.host,
      port: payload.port,
      username: payload.superuser,
      password: payload.superuserPassword,
    })
    if (!exists.ok) {
      return { ok: false, message: exists.message || 'Could not check whether autospare_pos exists.' }
    }
    let username = payload.superuser
    let password = payload.superuserPassword
    if (exists.exists) {
      writePublicConfig({
        mode: 'local',
        host: payload.host,
        port: payload.port,
        database: DATABASE_NAME,
        username,
        postgresBinDir: binDir,
      })
      saveSecrets({
        dbPassword: password,
        jwtSecret: generateJwtSecret(),
      })
    } else {
      const appPassword = generatePassword()
      const created = await setupDatabase({
        binDir,
        host: payload.host,
        port: payload.port,
        superuser: payload.superuser,
        superuserPassword: payload.superuserPassword,
        databaseName: DATABASE_NAME,
        createRestrictedUser: Boolean(payload.createRestrictedUser),
        appPassword,
      })
      if (!created.ok) {
        return created
      }
      username = created.username
      password = created.usedRestrictedUser ? appPassword : payload.superuserPassword
      writePublicConfig({
        mode: 'local',
        host: payload.host,
        port: payload.port,
        database: DATABASE_NAME,
        username,
        postgresBinDir: binDir,
      })
      saveSecrets({
        dbPassword: password,
        jwtSecret: generateJwtSecret(),
      })
    }
    if (setupWindow) {
      setupWindow.close()
    }
    await startApplication()
    return { ok: true, databaseExisted: exists.exists }
  } catch (error) {
    return { ok: false, message: error.message }
  }
})

ipcMain.handle('db:backup', async (_event, payload = {}) => {
  return runBackup(false, payload?.destinationDir)
})

ipcMain.handle('db:listBackupDestinations', async () => {
  ensureAppDirectories()
  return listBackupDestinations()
})

ipcMain.handle('db:chooseBackupDestination', async () => {
  ensureAppDirectories()
  const selected = await dialog.showOpenDialog({
    title: 'Select backup destination folder or USB drive',
    defaultPath: backupDir(),
    buttonLabel: 'Select Folder',
    properties: ['openDirectory', 'createDirectory'],
  })
  if (selected.canceled || !selected.filePaths[0]) {
    return { ok: false }
  }
  return { ok: true, destinationDir: selected.filePaths[0] }
})

ipcMain.handle('db:chooseRestoreFile', async () => {
  if (configuredMode() === 'cloud') {
    return { ok: false, message: 'Local database restore is only available in Local Mode. Use Cloud Backup & Restore in the app.' }
  }
  const selected = await dialog.showOpenDialog({
    title: 'Select an Evercare Autozone database backup',
    defaultPath: backupDir(),
    filters: [{ name: 'PostgreSQL backup', extensions: ['dump'] }],
    properties: ['openFile'],
  })
  if (selected.canceled || !selected.filePaths[0]) return { ok: false }
  const filePath = selected.filePaths[0]
  runtime = runtime || loadRuntimeSettings()
  if (!runtime) {
    return { ok: false, message: 'Complete first-run setup before restoring.' }
  }
  try {
    await validateBackup(filePath, runtime.config)
    return { ok: true, filePath, valid: true }
  } catch (error) {
    return { ok: true, filePath, valid: false, message: error.message }
  }
})

ipcMain.handle('db:restore', async (_event, { filePath, confirmation }) => {
  if (configuredMode() === 'cloud') {
    return { ok: false, message: 'Local database restore is only available in Local Mode. Cloud Mode operates only on the cloud database.' }
  }
  if (confirmation !== 'RESTORE') {
    return { ok: false, message: 'Restore was not confirmed. Type RESTORE to continue.' }
  }
  runtime = runtime || loadRuntimeSettings()
  if (!runtime) {
    return { ok: false, message: 'Complete first-run setup before restoring.' }
  }
  const wasRunning = backendRunning()
  try {
    if (wasRunning) {
      await stopBackend()
    }
    const result = await restoreDatabase({
      config: runtime.config,
      secrets: runtime.secrets,
      filePath,
    })
    if (wasRunning) {
      await restartBackendIfNeeded()
    }
    return { ok: true, safetyBackupPath: result.safetyBackupPath }
  } catch (error) {
    if (wasRunning) {
      await restartBackendIfNeeded().catch(() => {})
    }
    return { ok: false, message: error.message }
  }
})

ipcMain.handle('app:retry', () => startApplication())
ipcMain.handle('app:openBackupFolder', () => {
  ensureAppDirectories()
  return shell.openPath(backupDir())
})
ipcMain.handle('app:openLogsFolder', () => {
  ensureAppDirectories()
  return shell.openPath(logsDir())
})

ipcMain.handle('app:getApiBaseUrl', () => {
  return configuredMode() === 'cloud' ? configuredCloudApiUrl() : ''
})

ipcMain.handle('app:getModeConfig', () => ({
  mode: configuredMode(),
  cloudFrontendUrl: configuredCloudFrontendUrl(),
  cloudApiUrl: configuredCloudApiUrl(),
}))

ipcMain.handle('app:setModeConfig', async (_event, payload = {}) => {
  const mode = normalizeMode(payload.mode)
  const cloudFrontendUrl = normalizeCloudApiUrl(payload.cloudFrontendUrl)
  const cloudApiUrl = normalizeCloudApiUrl(payload.cloudApiUrl)
  if (mode === 'cloud') {
    if (!cloudFrontendUrl) {
      return { ok: false, message: 'Enter a valid https:// Cloud Frontend URL (Cloudflare Pages).' }
    }
    if (!cloudApiUrl) {
      return { ok: false, message: 'Enter a valid https:// Cloud Backend API URL (SnapDeploy).' }
    }
  }
  const existing = readPublicConfig() || {}
  try {
    writePublicConfig({
      ...existing,
      mode,
      cloudFrontendUrl: cloudFrontendUrl || existing.cloudFrontendUrl || '',
      cloudApiUrl: cloudApiUrl || existing.cloudApiUrl || '',
    })
  } catch (error) {
    return { ok: false, message: error.message || 'Unable to save connection mode configuration.' }
  }
  if (modeWindow && !modeWindow.isDestroyed()) {
    modeWindow.close()
  }
  await stopBackend().catch(() => {})
  app.relaunch()
  app.exit(0)
  return { ok: true }
})

ipcMain.handle('app:setCloudApiUrl', async (_event, url) => {
  const normalized = normalizeCloudApiUrl(url)
  if (String(url || '').trim() && !normalized) {
    return { ok: false, message: 'Enter a valid https:// cloud API URL (or leave blank for local mode).' }
  }
  const existing = readPublicConfig() || { database: DATABASE_NAME, username: 'postgres' }
  writePublicConfig({ ...existing, cloudApiUrl: normalized })
  return { ok: true, cloudApiUrl: normalized }
})

const printSessions = new Map()

function sanitizePdfFilename(title) {
  const base = String(title || 'document').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'document'
  return `${base}.pdf`
}

function cleanupPrintSession(previewId) {
  const entry = printSessions.get(previewId)
  if (!entry) return
  printSessions.delete(previewId)
  if (entry.renderWin && !entry.renderWin.isDestroyed()) {
    entry.renderWin.destroy()
  }
  for (const filePath of [entry.htmlPath, entry.pdfPath]) {
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.rmSync(filePath, { force: true })
      } catch {
        // Ignore cleanup errors for temp print files.
      }
    }
  }
}

async function renderSessionPdf(entry, landscape) {
  const pdfBuffer = await entry.renderWin.webContents.printToPDF({
    printBackground: true,
    preferCSSPageSize: true,
    landscape: Boolean(landscape),
  })
  fs.writeFileSync(entry.pdfPath, pdfBuffer)
  entry.pdfBuffer = pdfBuffer
  return pdfBuffer
}

function printWithWebContents(webContents, options) {
  return new Promise((resolve) => {
    webContents.print(options, (success, failureReason) => {
      if (success) {
        resolve({ ok: true })
      } else if (failureReason === 'cancelled' || failureReason === 'canceled') {
        resolve({ ok: false, canceled: true })
      } else {
        resolve({ ok: false, message: failureReason || 'Printing failed.' })
      }
    })
  })
}

ipcMain.handle('print:open', async (_event, payload = {}) => {
  const html = typeof payload.html === 'string' ? payload.html : ''
  if (!html.trim()) {
    return { ok: false, message: 'Nothing to print.' }
  }

  const previewId = crypto.randomUUID()
  const title = String(payload.title || 'Evercare Autozone')
  const tempDir = app.getPath('temp')
  const htmlPath = path.join(tempDir, `evercare-print-${previewId}.html`)
  const pdfPath = path.join(tempDir, `evercare-print-${previewId}.pdf`)

  fs.writeFileSync(htmlPath, html, 'utf8')

  const renderWin = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  })
  applyWindowSecurity(renderWin)

  const entry = {
    id: previewId,
    title,
    htmlPath,
    pdfPath,
    pdfBuffer: null,
    printers: [],
    renderWin,
    previewWin: null,
  }
  printSessions.set(previewId, entry)

  try {
    await renderWin.loadFile(htmlPath)
    await renderSessionPdf(entry, false)
    const printerSource = mainWindow && !mainWindow.isDestroyed() ? mainWindow : renderWin
    const printers = await printerSource.webContents.getPrintersAsync()
    entry.printers = printers.map((p) => ({
      name: p.name,
      displayName: p.displayName || p.name,
      isDefault: Boolean(p.isDefault),
    }))

    const previewWin = new BrowserWindow({
      width: 980,
      height: 780,
      minWidth: 760,
      minHeight: 560,
      parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
      title: `${title} — Print Preview`,
      icon: logoPath(),
      webPreferences: browserPrefs(),
    })
    entry.previewWin = previewWin
    previewWin.setMenuBarVisibility(false)
    applyWindowSecurity(previewWin)
    previewWin.on('closed', () => cleanupPrintSession(previewId))
    await previewWin.loadFile(path.join(__dirname, 'printPreview.html'), { query: { id: previewId } })
    return { ok: true, previewId }
  } catch (error) {
    cleanupPrintSession(previewId)
    return { ok: false, message: error.message || 'Unable to open print preview.' }
  }
})

ipcMain.handle('print:getState', (_event, previewId) => {
  const entry = printSessions.get(previewId)
  if (!entry) {
    return { ok: false, message: 'Print preview session expired.' }
  }
  return {
    ok: true,
    title: entry.title,
    printers: entry.printers,
    pdfUrl: pathToFileURL(entry.pdfPath).href,
  }
})

ipcMain.handle('print:renderPreview', async (_event, { previewId, landscape } = {}) => {
  const entry = printSessions.get(previewId)
  if (!entry || !entry.renderWin || entry.renderWin.isDestroyed()) {
    return { ok: false, message: 'Print preview session expired.' }
  }
  try {
    await renderSessionPdf(entry, landscape)
    return {
      ok: true,
      pdfUrl: `${pathToFileURL(entry.pdfPath).href}?t=${Date.now()}#toolbar=0&navpanes=0`,
    }
  } catch (error) {
    return { ok: false, message: error.message || 'Failed to render print preview.' }
  }
})

ipcMain.handle('print:savePdf', async (_event, { previewId, landscape } = {}) => {
  const entry = printSessions.get(previewId)
  if (!entry || !entry.renderWin || entry.renderWin.isDestroyed()) {
    return { ok: false, message: 'Print preview session expired.' }
  }
  try {
    const pdfBuffer = await renderSessionPdf(entry, landscape)
    const selected = await dialog.showSaveDialog(entry.previewWin || mainWindow, {
      title: 'Save Print Output as PDF',
      defaultPath: sanitizePdfFilename(entry.title),
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    })
    if (selected.canceled || !selected.filePath) {
      return { ok: false, canceled: true }
    }
    fs.writeFileSync(selected.filePath, pdfBuffer)
    return { ok: true, filePath: selected.filePath }
  } catch (error) {
    return { ok: false, message: error.message || 'Failed to save PDF.' }
  }
})

ipcMain.handle('print:execute', async (_event, { previewId, deviceName, copies, landscape } = {}) => {
  const entry = printSessions.get(previewId)
  if (!entry || !entry.renderWin || entry.renderWin.isDestroyed()) {
    return { ok: false, message: 'Print preview session expired.' }
  }
  if (deviceName === 'Microsoft Print to PDF') {
    const pdfResult = await (async () => {
      const pdfBuffer = await renderSessionPdf(entry, landscape)
      const selected = await dialog.showSaveDialog(entry.previewWin || mainWindow, {
        title: 'Save Print Output (Microsoft Print to PDF)',
        defaultPath: sanitizePdfFilename(entry.title),
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
      })
      if (selected.canceled || !selected.filePath) {
        return { ok: false, canceled: true }
      }
      fs.writeFileSync(selected.filePath, pdfBuffer)
      return { ok: true, savedPath: selected.filePath }
    })()
    return pdfResult
  }

  return printWithWebContents(entry.renderWin.webContents, {
    silent: true,
    printBackground: true,
    deviceName: deviceName || undefined,
    copies: Math.max(1, Math.min(99, Math.floor(Number(copies) || 1))),
    landscape: Boolean(landscape),
  })
})

ipcMain.handle('print:systemDialog', async (_event, { previewId, deviceName, copies, landscape } = {}) => {
  const entry = printSessions.get(previewId)
  if (!entry || !entry.renderWin || entry.renderWin.isDestroyed()) {
    return { ok: false, message: 'Print preview session expired.' }
  }
  return printWithWebContents(entry.renderWin.webContents, {
    silent: false,
    printBackground: true,
    deviceName: deviceName || undefined,
    copies: Math.max(1, Math.min(99, Math.floor(Number(copies) || 1))),
    landscape: Boolean(landscape),
  })
})

ipcMain.handle('print:close', (_event, previewId) => {
  cleanupPrintSession(previewId)
  return { ok: true }
})

app.whenReady().then(async () => {
  configureMediaPermissions()
  createMenu()
  await startApplication()
})

app.on('window-all-closed', () => {
  app.quit()
})

app.on('before-quit', async (event) => {
  if (stopBackend.pending) return
  event.preventDefault()
  stopBackend.pending = true
  await stopBackend()
  app.exit(0)
})
