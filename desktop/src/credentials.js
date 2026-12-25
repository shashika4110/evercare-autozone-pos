const fs = require('fs')
const crypto = require('crypto')
const { safeStorage } = require('electron')
const { configPath, encryptedSecretsPath, ensureAppDirectories } = require('./paths')

function readPublicConfig() {
  ensureAppDirectories()
  if (!fs.existsSync(configPath())) {
    return null
  }
  return JSON.parse(fs.readFileSync(configPath(), 'utf8'))
}

function normalizeMode(value) {
  return String(value || '').trim().toLowerCase() === 'cloud' ? 'cloud' : 'local'
}

function normalizeCloudApiUrl(value) {
  const trimmed = String(value || '').trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    const isLocal = parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    if (parsed.protocol === 'https:' || isLocal) {
      return parsed.origin
    }
  } catch {
    // Ignore invalid URL.
  }
  return ''
}

function writePublicConfig(config) {
  ensureAppDirectories()
  const existing = readPublicConfig() || {}
  const merged = { ...existing, ...config }
  const safe = {
    mode: normalizeMode(merged.mode),
    host: merged.host || '127.0.0.1',
    port: Number(merged.port || 5432),
    database: merged.database || 'autospare_pos',
    username: merged.username || 'postgres',
    postgresBinDir: merged.postgresBinDir || '',
    serverPort: Number(merged.serverPort || 18080),
    cloudFrontendUrl: normalizeCloudApiUrl(merged.cloudFrontendUrl),
    cloudApiUrl: normalizeCloudApiUrl(merged.cloudApiUrl),
    configuredAt: merged.configuredAt || new Date().toISOString(),
  }
  fs.writeFileSync(configPath(), JSON.stringify(safe, null, 2), { encoding: 'utf8', mode: 0o600 })
}

function secretsAvailable() {
  return fs.existsSync(encryptedSecretsPath())
}

function saveSecrets(secrets) {
  ensureAppDirectories()
  const payload = JSON.stringify({
    dbPassword: secrets.dbPassword,
    jwtSecret: secrets.jwtSecret,
  })
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Windows Data Protection is not available on this session. Sign in to Windows and try again.')
  }
  const encrypted = safeStorage.encryptString(payload)
  fs.writeFileSync(encryptedSecretsPath(), encrypted, { mode: 0o600 })
}

function loadSecrets() {
  if (!secretsAvailable()) {
    return null
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Windows Data Protection is not available. Unlock Windows and try again.')
  }
  const encrypted = fs.readFileSync(encryptedSecretsPath())
  const payload = JSON.parse(safeStorage.decryptString(encrypted))
  return payload
}

function generateJwtSecret() {
  return crypto.randomBytes(64).toString('hex')
}

function generatePassword() {
  return crypto.randomBytes(24).toString('base64url')
}

function envOverridesPresent() {
  return Boolean(process.env.EVERCARE_DB_URL && process.env.EVERCARE_DB_USERNAME && process.env.EVERCARE_JWT_SECRET)
}

function fromEnvOverrides() {
  if (!envOverridesPresent()) {
    return null
  }
  const url = process.env.EVERCARE_DB_URL
  const match = url.match(/jdbc:postgresql:\/\/([^:/]+)(?::(\d+))?\/([^?]+)/)
  return {
    config: {
      host: match ? match[1] : '127.0.0.1',
      port: match && match[2] ? Number(match[2]) : 5432,
      database: match ? match[3] : 'autospare_pos',
      username: process.env.EVERCARE_DB_USERNAME,
      postgresBinDir: process.env.EVERCARE_POSTGRES_BIN || '',
      serverPort: Number(process.env.EVERCARE_SERVER_PORT || 18080),
      configuredAt: new Date().toISOString(),
    },
    secrets: {
      dbPassword: process.env.EVERCARE_DB_PASSWORD || '',
      jwtSecret: process.env.EVERCARE_JWT_SECRET,
    },
    jdbcUrl: url,
  }
}

function loadRuntimeSettings() {
  const env = fromEnvOverrides()
  if (env) {
    return env
  }
  const config = readPublicConfig()
  const secrets = loadSecrets()
  if (!config || !secrets) {
    return null
  }
  return {
    config,
    secrets,
    jdbcUrl: `jdbc:postgresql://${config.host}:${config.port}/${config.database}`,
  }
}

module.exports = {
  readPublicConfig,
  writePublicConfig,
  normalizeMode,
  normalizeCloudApiUrl,
  saveSecrets,
  loadSecrets,
  generateJwtSecret,
  generatePassword,
  envOverridesPresent,
  loadRuntimeSettings,
}
