const fs = require('fs')
const path = require('path')
const { autoBackupDir, backupDir } = require('./paths')
const { detectPostgres, runProcess } = require('./postgres')

function timestampName(prefix = 'autospare_pos') {
  const now = new Date()
  const stamp = now.toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
  return `${prefix}_${stamp}.dump`
}

function resolveBin(config) {
  const detected = detectPostgres()
  const binDir = config.postgresBinDir || detected.binDir
  if (!binDir) {
    throw new Error('PostgreSQL command-line tools were not found. Install PostgreSQL 17 and try again.')
  }
  return {
    pgDump: path.join(binDir, 'pg_dump.exe'),
    pgRestore: path.join(binDir, 'pg_restore.exe'),
    psql: path.join(binDir, 'psql.exe'),
    binDir,
  }
}

async function backupDatabase({ config, secrets, destinationDir, label }) {
  const targetDir = destinationDir || backupDir()
  fs.mkdirSync(targetDir, { recursive: true })
  const tools = resolveBin(config)
  const filePath = path.join(targetDir, timestampName(label || config.database))
  const result = await runProcess(tools.pgDump, [
    '-h', config.host,
    '-p', String(config.port),
    '-U', config.username,
    '-d', config.database,
    '-Fc',
    '-f', filePath,
  ], { password: secrets.dbPassword })
  if (!result.ok) {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath)
    }
    throw new Error(result.stderr || result.stdout || 'Database backup failed.')
  }
  const size = fs.statSync(filePath).size
  if (size < 64) {
    fs.unlinkSync(filePath)
    throw new Error('Backup file was empty and was discarded.')
  }
  return { filePath, size, destinationDir: targetDir }
}

async function validateBackup(filePath, config) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error('The selected backup file does not exist.')
  }
  const stat = fs.statSync(filePath)
  if (!stat.isFile() || stat.size < 64) {
    throw new Error('The selected file is empty or is not a valid backup file.')
  }
  const tools = resolveBin(config)
  const result = await runProcess(tools.pgRestore, ['-l', filePath])
  if (!result.ok) {
    throw new Error('The selected file is not a valid Evercare Autozone PostgreSQL backup.')
  }
  return true
}

async function restoreDatabase({ config, secrets, filePath, safetyBackupDir }) {
  await validateBackup(filePath, config)

  // Always create an automatic safety backup before modifying the target database.
  let safetyBackup
  try {
    safetyBackup = await backupDatabase({
      config,
      secrets,
      destinationDir: safetyBackupDir || autoBackupDir(),
      label: `${config.database}_pre_restore`,
    })
  } catch (error) {
    throw new Error(`Restore aborted: could not create automatic pre-restore safety backup. ${error.message}`)
  }

  const tools = resolveBin(config)
  const result = await runProcess(tools.pgRestore, [
    '-h', config.host,
    '-p', String(config.port),
    '-U', config.username,
    '-d', config.database,
    '--clean',
    '--if-exists',
    '--no-owner',
    '--no-privileges',
    '--single-transaction',
    '--exit-on-error',
    filePath,
  ], { password: secrets.dbPassword })
  if (!result.ok) {
    const detail = result.stderr || result.stdout || 'Database restore failed.'
    throw new Error(
      `Restore failed and was rolled back without partial changes. ` +
      `Pre-restore safety backup is available at: ${safetyBackup.filePath}\n\n${detail}`,
    )
  }
  return { ok: true, safetyBackupPath: safetyBackup.filePath }
}

async function listBackupDestinations() {
  const destinations = [
    {
      path: backupDir(),
      label: 'Default Backup Folder',
      kind: 'default',
    },
  ]
  if (process.platform !== 'win32') {
    return destinations
  }
  try {
    const result = await runProcess('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -in 2,3 } | Select-Object DeviceID,DriveType,VolumeName,FreeSpace | ConvertTo-Json -Compress',
    ])
    if (result.ok && result.stdout.trim()) {
      const parsed = JSON.parse(result.stdout.trim())
      const disks = Array.isArray(parsed) ? parsed : [parsed]
      const systemDrive = (process.env.SystemDrive || 'C:').toUpperCase()
      for (const disk of disks) {
        if (!disk || !disk.DeviceID) continue
        const deviceId = String(disk.DeviceID).toUpperCase()
        const isRemovable = Number(disk.DriveType) === 2
        if (!isRemovable && deviceId === systemDrive) continue
        const volume = disk.VolumeName ? `${disk.VolumeName} (${deviceId})` : deviceId
        destinations.push({
          path: path.join(`${deviceId}\\`, 'Evercare Autozone Backups'),
          label: isRemovable ? `USB Drive: ${volume}` : `Drive: ${volume}`,
          kind: isRemovable ? 'usb' : 'drive',
          freeSpace: typeof disk.FreeSpace === 'number' ? disk.FreeSpace : null,
        })
      }
    }
  } catch {
    // Drive enumeration is best-effort; user can always browse manually.
  }
  return destinations
}

async function automaticBackupIfNeeded({ config, secrets, reason }) {
  const file = await backupDatabase({
    config,
    secrets,
    destinationDir: autoBackupDir(),
    label: `auto_${reason || 'startup'}`,
  })
  pruneOldBackups(autoBackupDir(), 14)
  return file
}

function pruneOldBackups(directory, keep) {
  if (!fs.existsSync(directory)) {
    return
  }
  const files = fs.readdirSync(directory)
    .filter((name) => name.endsWith('.dump'))
    .map((name) => {
      const filePath = path.join(directory, name)
      return { filePath, mtime: fs.statSync(filePath).mtimeMs }
    })
    .sort((a, b) => b.mtime - a.mtime)
  for (const extra of files.slice(keep)) {
    fs.unlinkSync(extra.filePath)
  }
}

module.exports = {
  backupDatabase,
  restoreDatabase,
  validateBackup,
  automaticBackupIfNeeded,
  listBackupDestinations,
  backupDir,
}
