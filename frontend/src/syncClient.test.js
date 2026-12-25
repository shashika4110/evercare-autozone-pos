import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildApiUrl,
  getCloudWakeBackoffDelay,
  resetWakeCooldownForTests,
  resolveConnectionMode,
  wakeCloudBackendIfNeeded,
} from './syncClient.js'

test('getCloudWakeBackoffDelay steps safely and caps at 10s', () => {
  assert.equal(getCloudWakeBackoffDelay(0), 2000)
  assert.equal(getCloudWakeBackoffDelay(1), 3000)
  assert.equal(getCloudWakeBackoffDelay(2), 5000)
  assert.equal(getCloudWakeBackoffDelay(3), 8000)
  assert.equal(getCloudWakeBackoffDelay(4), 10000)
  assert.equal(getCloudWakeBackoffDelay(99), 10000)
})

test('wakeCloudBackendIfNeeded ignores non-SnapDeploy or empty URLs', async () => {
  resetWakeCooldownForTests()
  let calls = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => {
    calls += 1
    return { ok: true }
  }
  try {
    assert.equal(await wakeCloudBackendIfNeeded(''), false)
    assert.equal(await wakeCloudBackendIfNeeded('http://localhost:8080'), false)
    assert.equal(await wakeCloudBackendIfNeeded('https://api.example.com'), false)
    assert.equal(calls, 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('wakeCloudBackendIfNeeded sends wake request once per cooldown window and deduplicates in-flight calls', async () => {
  resetWakeCooldownForTests()
  const requestedUrls = []
  let resolveFetch
  const originalFetch = globalThis.fetch
  globalThis.fetch = (url) => {
    requestedUrls.push(url)
    return new Promise((resolve) => {
      resolveFetch = () => resolve({ ok: true })
    })
  }
  try {
    const url = 'https://evercare-pos.containers.snapdeploy.app'
    const p1 = wakeCloudBackendIfNeeded(url)
    const p2 = wakeCloudBackendIfNeeded(url)
    assert.equal(requestedUrls.length, 1)
    assert.equal(requestedUrls[0], 'https://snapdeploy.dev/api/public/wake/evercare-pos')
    resolveFetch()
    assert.equal(await p1, true)
    assert.equal(await p2, true)

    // Subsequent call within cooldown does not repeat wake request
    assert.equal(await wakeCloudBackendIfNeeded(url), false)
    assert.equal(requestedUrls.length, 1)

    // Explicit force (user clicking Retry) sends a fresh wake request
    const p3 = wakeCloudBackendIfNeeded(url, { force: true })
    assert.equal(requestedUrls.length, 2)
    resolveFetch()
    assert.equal(await p3, true)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('resolveConnectionMode detects cloud vs local without window', async () => {
  assert.equal(await resolveConnectionMode('https://evercare-pos.containers.snapdeploy.app'), 'cloud')
  assert.equal(await resolveConnectionMode(''), 'local')
  assert.equal(buildApiUrl('https://evercare-pos.containers.snapdeploy.app', '/api/auth/setup-required'), 'https://evercare-pos.containers.snapdeploy.app/api/auth/setup-required')
})
