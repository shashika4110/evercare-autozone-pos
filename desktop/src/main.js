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
          label: 'Cloud API status…',
          click: () => {
            const url = configuredCloudApiUrl()
            dialog.showMessageBox({
              type: 'info',
              title: 'Cloud API Connection',
              message: url ? `Connected to Cloud API: ${url}` : 'Running in Local Shop Server Mode',
              detail: url
                ? 'Windows POS and Android PWA share this central cloud backend.'
                : 'Set EVERCARE_CLOUD_API_URL or cloudApiUrl in config.json to connect to the central cloud backend.',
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

function isTrustedLocalOrigin(urlString) {
  try {
    const parsed = new URL(urlString)
    const cloudUrl = configuredCloudApiUrl()
    if (cloudUrl && parsed.origin === cloudUrl) {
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
      const cloudUrl = configuredCloudApiUrl()
      const allowed = parsed.protocol === 'file:'
        || (cloudUrl && parsed.origin === cloudUrl)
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

async function startApplication() {
  if (starting) return
  starting = true
  ensureAppDirectories()
  runtime = loadRuntimeSettings()
  const cloudUrl = configuredCloudApiUrl()
  if (!runtime && cloudUrl) {
    showSplash(`Connecting to Evercare Autozone Cloud (${cloudUrl})…`)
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
    mainWindow.loadURL(cloudUrl)
    mainWindow.on('closed', () => {
      mainWindow = null
    })
    if (splashWindow) splashWindow.close()
    if (setupWindow) setupWindow.close()
    starting = false
    return
  }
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
  return configuredCloudApiUrl()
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
