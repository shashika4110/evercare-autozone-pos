const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const { commonPostgresBinDirs, DATABASE_NAME, DEFAULT_APP_USER } = require('./paths')

function fileExists(filePath) {
  try {
    return fs.existsSync(filePath)
  } catch {
    return false
  }
}

function detectPostgres() {
  const extra = process.env.EVERCARE_POSTGRES_BIN
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean)
  const dirs = [...new Set([...commonPostgresBinDirs(), extra, ...pathDirs].filter(Boolean))]
  for (const dir of dirs) {
    const psql = path.join(dir, 'psql.exe')
    const pgDump = path.join(dir, 'pg_dump.exe')
    const pgRestore = path.join(dir, 'pg_restore.exe')
    if (fileExists(psql) && fileExists(pgDump)) {
      const versionMatch = dir.match(/PostgreSQL\\(\d+)/i)
      return {
        installed: true,
        binDir: dir,
        psql,
        pgDump,
        pgRestore: fileExists(pgRestore) ? pgRestore : null,
        version: versionMatch ? versionMatch[1] : 'unknown',
      }
    }
  }
  return { installed: false }
}

function runProcess(command, args, { password, input } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      windowsHide: true,
      env: {
        ...process.env,
        PGPASSWORD: password || '',
        PGCLIENTENCODING: 'UTF8',
      },
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString()
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    if (input) {
      child.stdin.write(input)
      child.stdin.end()
    }
    child.on('error', (error) => {
      resolve({ ok: false, stdout, stderr: error.message, code: -1 })
    })
    child.on('close', (code) => {
      resolve({ ok: code === 0, stdout, stderr, code })
    })
  })
}

async function runPsql({ binDir, host, port, username, password, database, sql }) {
  const psql = path.join(binDir, 'psql.exe')
  return runProcess(psql, [
    '-h', host,
    '-p', String(port),
    '-U', username,
    '-d', database,
    '-v', 'ON_ERROR_STOP=1',
    '-t',
    '-A',
    '-c', sql,
  ], { password })
}

async function testConnection(options) {
  const result = await runPsql({ ...options, sql: 'SELECT 1' })
  if (!result.ok) {
    return { ok: false, message: sanitize(result.stderr || result.stdout || 'Could not connect to PostgreSQL.') }
  }
  return { ok: true }
}

async function databaseExists(options, databaseName = DATABASE_NAME) {
  const result = await runPsql({
    ...options,
    database: 'postgres',
    sql: `SELECT 1 FROM pg_database WHERE datname = '${escapeLiteral(databaseName)}'`,
  })
  if (!result.ok) {
    return { ok: false, exists: false, message: sanitize(result.stderr || result.stdout) }
  }
  return { ok: true, exists: result.stdout.trim() === '1' }
}

async function createDatabaseIfMissing(options, databaseName = DATABASE_NAME) {
  const existing = await databaseExists(options, databaseName)
  if (!existing.ok) {
    return existing
  }
  if (existing.exists) {
    return { ok: true, created: false, exists: true }
  }
  const created = await runPsql({
    ...options,
    database: 'postgres',
    sql: `CREATE DATABASE ${quoteIdent(databaseName)} ENCODING 'UTF8'`,
  })
  if (!created.ok) {
    return { ok: false, message: sanitize(created.stderr || created.stdout) }
  }
  return { ok: true, created: true, exists: true }
}

async function createRestrictedUserIfMissing(options, { username, password, databaseName }) {
  const roleCheck = await runPsql({
    ...options,
    database: 'postgres',
    sql: `SELECT 1 FROM pg_roles WHERE rolname = '${escapeLiteral(username)}'`,
  })
  if (!roleCheck.ok) {
    return { ok: false, message: sanitize(roleCheck.stderr || roleCheck.stdout) }
  }
  if (roleCheck.stdout.trim() !== '1') {
    const escapedPassword = password.replace(/'/g, "''")
    const created = await runPsql({
      ...options,
      database: 'postgres',
      sql: `CREATE ROLE ${quoteIdent(username)} LOGIN PASSWORD '${escapedPassword}'`,
    })
    if (!created.ok) {
      return { ok: false, message: sanitize(created.stderr || created.stdout) }
    }
  }
  const grants = [
    `GRANT CONNECT ON DATABASE ${quoteIdent(databaseName)} TO ${quoteIdent(username)}`,
  ]
  for (const sql of grants) {
    const grantResult = await runPsql({ ...options, database: 'postgres', sql })
    if (!grantResult.ok) {
      return { ok: false, message: sanitize(grantResult.stderr || grantResult.stdout) }
    }
  }
  const schemaGrants = [
    `GRANT USAGE, CREATE ON SCHEMA public TO ${quoteIdent(username)}`,
    `GRANT ALL ON ALL TABLES IN SCHEMA public TO ${quoteIdent(username)}`,
    `GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO ${quoteIdent(username)}`,
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO ${quoteIdent(username)}`,
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO ${quoteIdent(username)}`,
  ]
  for (const sql of schemaGrants) {
    const grantResult = await runPsql({ ...options, database: databaseName, sql })
    if (!grantResult.ok) {
      return { ok: false, message: sanitize(grantResult.stderr || grantResult.stdout) }
    }
  }
  return { ok: true }
}

function sanitize(text) {
  return String(text || '')
    .replace(/password\s*=\s*'[^']*'/gi, "password='***'")
    .replace(/PGPASSWORD=\S+/gi, 'PGPASSWORD=***')
    .trim()
}

function escapeLiteral(value) {
  return String(value).replace(/'/g, "''")
}

function quoteIdent(value) {
  return `"${String(value).replace(/"/g, '""')}"`
}

async function setupDatabase({
  binDir,
  host,
  port,
  superuser,
  superuserPassword,
  databaseName = DATABASE_NAME,
  createRestrictedUser,
  appUsername = DEFAULT_APP_USER,
  appPassword,
}) {
  const options = {
    binDir,
    host,
    port,
    username: superuser,
    password: superuserPassword,
  }
  const connection = await testConnection({ ...options, database: 'postgres' })
  if (!connection.ok) {
    return {
      ok: false,
      message: 'Could not connect to PostgreSQL with the supplied administrator credentials. ' + connection.message,
    }
  }
  const database = await createDatabaseIfMissing(options, databaseName)
  if (!database.ok) {
    return database
  }
  if (createRestrictedUser) {
    const user = await createRestrictedUserIfMissing(options, {
      username: appUsername,
      password: appPassword,
      databaseName,
    })
    if (!user.ok) {
      return user
    }
    return {
      ok: true,
      databaseCreated: Boolean(database.created),
      databaseExisted: Boolean(database.exists) && !database.created,
      username: appUsername,
      usedRestrictedUser: true,
    }
  }
  return {
    ok: true,
    databaseCreated: Boolean(database.created),
    databaseExisted: Boolean(database.exists) && !database.created,
    username: superuser,
    usedRestrictedUser: false,
  }
}

module.exports = {
  detectPostgres,
  testConnection,
  databaseExists,
  setupDatabase,
  runProcess,
  DATABASE_NAME,
}
