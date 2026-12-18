const fs = require('fs')
const http = require('http')
const path = require('path')
const { spawn } = require('child_process')
const { javaExecutable, backendJar, backendLogPath, logsDir, DEFAULT_PORT } = require('./paths')

let javaProcess = null
let shuttingDown = false

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = http.createServer()
    server.listen(port, '127.0.0.1', () => {
      server.close(() => resolve(true))
    })
    server.on('error', () => resolve(false))
  })
}

async function choosePort(preferred = DEFAULT_PORT) {
  if (await isPortFree(preferred)) {
    return preferred
  }
  for (let port = preferred + 1; port < preferred + 20; port += 1) {
    if (await isPortFree(port)) {
      return port
    }
  }
  throw new Error(`No free local port near ${preferred} is available.`)
}

function waitForHealth(port, timeoutMs = 120000) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const request = http.get({
        host: '127.0.0.1',
        port,
        path: '/api/health',
        timeout: 3000,
      }, (response) => {
        response.resume()
        if (response.statusCode === 200 || response.statusCode === 503) {
          resolve(response.statusCode)
          return
        }
        retry()
      })
      request.on('error', retry)
      request.on('timeout', () => {
        request.destroy()
        retry()
      })
    }
    const retry = () => {
      if (Date.now() - started > timeoutMs) {
        reject(new Error('The Evercare Autozone server did not become ready in time. See the backend log for details.'))
        return
      }
      if (javaProcess && javaProcess.exitCode !== null) {
        reject(new Error('The Evercare Autozone server stopped before it finished starting. See the backend log for details.'))
        return
      }
      setTimeout(attempt, 1000)
    }
    attempt()
  })
}

function startBackend({ jdbcUrl, username, password, jwtSecret, port }) {
  if (javaProcess) {
    return javaProcess
  }
  const jar = backendJar()
  const java = javaExecutable()
  if (!fs.existsSync(jar)) {
    throw new Error(`The application server package is missing:\n${jar}`)
  }
  fs.mkdirSync(logsDir(), { recursive: true })
  const logStream = fs.createWriteStream(backendLogPath(), { flags: 'a' })
  logStream.write(`\n--- ${new Date().toISOString()} starting backend ---\n`)
  javaProcess = spawn(java, [
    '-Xms256m',
    '-Xmx1024m',
    '-jar',
    jar,
    '--spring.profiles.active=desktop',
  ], {
    windowsHide: true,
    env: {
      ...process.env,
      DB_URL: jdbcUrl,
      DB_USERNAME: username,
      DB_PASSWORD: password,
      JWT_SECRET: jwtSecret,
      SERVER_PORT: String(port),
    },
  })
  javaProcess.stdout.on('data', (chunk) => logStream.write(chunk))
  javaProcess.stderr.on('data', (chunk) => logStream.write(chunk))
  javaProcess.on('exit', (code) => {
    logStream.write(`\n--- backend exited with code ${code} ---\n`)
    logStream.end()
    javaProcess = null
  })
  return javaProcess
}

async function stopBackend() {
  shuttingDown = true
  if (!javaProcess) {
    return
  }
  const child = javaProcess
  await new Promise((resolve) => {
    const timeout = setTimeout(() => {
      if (child.exitCode === null) {
        child.kill()
      }
      resolve()
    }, 8000)
    child.once('exit', () => {
      clearTimeout(timeout)
      resolve()
    })
    child.kill()
  })
  javaProcess = null
}

function backendRunning() {
  return Boolean(javaProcess && javaProcess.exitCode === null)
}

function lastLogExcerpt(maxChars = 4000) {
  try {
    const content = fs.readFileSync(backendLogPath(), 'utf8')
    return content.slice(-maxChars)
  } catch {
    return ''
  }
}

module.exports = {
  choosePort,
  waitForHealth,
  startBackend,
  stopBackend,
  backendRunning,
  lastLogExcerpt,
  isShuttingDown: () => shuttingDown,
}
