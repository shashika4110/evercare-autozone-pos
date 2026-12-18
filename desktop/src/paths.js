const fs = require('fs')
const os = require('os')
const path = require('path')
const { app } = require('electron')

const APP_FOLDER_NAME = 'Evercare Autozone'
const DATABASE_NAME = 'autospare_pos'
const DEFAULT_APP_USER = 'evercare_app'
const DEFAULT_PORT = 18080

function packagedResources() {
  return app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'resources')
}

function javaExecutable() {
  const base = packagedResources()
  const packaged = path.join(base, 'runtime', 'jre', 'bin', 'java.exe')
  if (fs.existsSync(packaged)) {
    return packaged
  }
  const javaHome = process.env.JAVA_HOME
  if (javaHome) {
    const fromHome = path.join(javaHome, 'bin', 'java.exe')
    if (fs.existsSync(fromHome)) {
      return fromHome
    }
  }
  return 'java'
}

function backendJar() {
  return path.join(packagedResources(), 'backend', 'evercare-autozone.jar')
}

function userDataDir() {
  return app.getPath('userData')
}

function documentsAppDir() {
  return path.join(app.getPath('documents'), APP_FOLDER_NAME)
}

function backupDir() {
  return path.join(documentsAppDir(), 'Backups')
}

function autoBackupDir() {
  return path.join(backupDir(), 'Automatic')
}

function configPath() {
  return path.join(userDataDir(), 'desktop-config.json')
}

function encryptedSecretsPath() {
  return path.join(userDataDir(), 'desktop-secrets.bin')
}

function logsDir() {
  return path.join(userDataDir(), 'logs')
}

function backendLogPath() {
  return path.join(logsDir(), 'backend.log')
}

function versionStatePath() {
  return path.join(userDataDir(), 'last-launched-version.json')
}

function ensureAppDirectories() {
  for (const dir of [userDataDir(), documentsAppDir(), backupDir(), autoBackupDir(), logsDir()]) {
    fs.mkdirSync(dir, { recursive: true })
  }
}

function commonPostgresBinDirs() {
  const programFiles = process.env['ProgramFiles'] || 'C:\\Program Files'
  const versions = ['17', '16', '15', '14']
  return versions.map((version) => path.join(programFiles, 'PostgreSQL', version, 'bin'))
}

module.exports = {
  APP_FOLDER_NAME,
  DATABASE_NAME,
  DEFAULT_APP_USER,
  DEFAULT_PORT,
  javaExecutable,
  backendJar,
  userDataDir,
  documentsAppDir,
  backupDir,
  autoBackupDir,
  configPath,
  encryptedSecretsPath,
  logsDir,
  backendLogPath,
  versionStatePath,
  ensureAppDirectories,
  commonPostgresBinDirs,
  packagedResources,
  hostname: os.hostname(),
}
