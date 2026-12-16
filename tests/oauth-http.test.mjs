import assert from 'node:assert/strict'
import test from 'node:test'
import { handleOAuthRequest } from '../lib/oauth-http.js'

const identity = { id: 'default', label: 'ChatGPT', provider: 'openai-codex' }

function response() {
  return {
    status: 0,
    headers: {},
    body: '',
    writeHead(status, headers) { this.status = status; this.headers = headers },
    end(body = '') { this.body = body },
  }
}

const localHeaders = {
  host: '127.0.0.1:1456',
  origin: 'http://127.0.0.1:1456',
  'sec-fetch-site': 'same-origin',
}
const localSocket = { remoteAddress: '127.0.0.1' }

test('serves local OAuth status and rejects cross-site control', async () => {
  let reads = 0
  const server = {
    running: false,
    sharedHome: false,
    version: '0.177.4',
    async account() { reads++; return { type: 'chatgpt', email: 'user@example.com', planType: 'pro' } },
    async models() { return [{ model: 'gpt-5.6-sol', displayName: 'GPT-5.6 Sol' }] },
    async rateLimits() { return { rateLimits: { primary: { usedPercent: 12, windowDurationMins: 10080, resetsAt: 1800000000 }, planType: 'pro' } } },
    async startChatGptLogin() { return { authUrl: 'https://chatgpt.com/login', loginId: 'login-1' } },
    async logout() {},
  }
  const ok = response()
  await handleOAuthRequest([{ ...identity, server }], { method: 'GET', url: '/api/codex-oauth?account=default', headers: localHeaders, socket: localSocket }, ok)
  assert.equal(ok.status, 200)
  assert.deepEqual(JSON.parse(ok.body), {
    ...identity,
    authenticated: true,
    email: 'user@example.com',
    planType: 'pro',
    models: [{ id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol' }],
    limits: { primary: { usedPercent: 12, windowDurationMins: 10080, resetsAt: 1800000000 }, planType: 'pro' },
    running: false,
    version: '0.177.4',
    sharedHome: false,
  })

  const blocked = response()
  await handleOAuthRequest([{ ...identity, server }], {
    method: 'POST', url: '/api/codex-oauth/logout',
    headers: { ...localHeaders, origin: 'https://attacker.example', 'sec-fetch-site': 'cross-site' },
    socket: localSocket,
  }, blocked)
  assert.equal(blocked.status, 403)

  const remote = response()
  await handleOAuthRequest([{ ...identity, server }], {
    method: 'GET', url: '/api/codex-oauth?account=default', headers: localHeaders,
    socket: { remoteAddress: '192.0.2.1' },
  }, remote)
  assert.equal(remote.status, 403)
  assert.equal(reads, 1)
})

test('starts browser login and signs out through same-origin POST requests', async () => {
  let loggedOut = false
  const server = {
    async account() { return null },
    async models() { return [] },
    async startChatGptLogin() { return { authUrl: 'https://chatgpt.com/login', loginId: 'login-1' } },
    async logout() { loggedOut = true },
  }
  const login = response()
  await handleOAuthRequest([{ ...identity, server }], { method: 'POST', url: '/api/codex-oauth/login?account=default', headers: localHeaders, socket: localSocket }, login)
  assert.deepEqual(JSON.parse(login.body), { authUrl: 'https://chatgpt.com/login', loginId: 'login-1' })

  const logout = response()
  await handleOAuthRequest([{ ...identity, server }], { method: 'POST', url: '/api/codex-oauth/logout?account=default', headers: localHeaders, socket: localSocket }, logout)
  assert.equal(logout.status, 200)
  assert.equal(loggedOut, true)
})

test('reports status without limits when quota data is unavailable', async () => {
  const server = {
    running: true,
    sharedHome: false,
    version: '0.177.4',
    homeDir: '',
    async account() { return { type: 'chatgpt', email: 'user@example.com', planType: 'plus' } },
    async models() { return [{ model: 'gpt-6.3-astra', displayName: 'GPT' }] },
    async rateLimits() { throw new Error('limits unavailable') },
    async startChatGptLogin() { return {} },
    async logout() {},
  }
  const res = response()
  await handleOAuthRequest([{ ...identity, server }], { method: 'GET', url: '/api/codex-oauth?account=default', headers: localHeaders, socket: localSocket }, res)
  assert.equal(res.status, 200)
  const body = JSON.parse(res.body)
  assert.equal(body.authenticated, true)
  assert.equal('limits' in body, false)
})

test('isolates failed accounts and rejects unknown ids', async () => {
  const accounts = [
    { ...identity, server: { async account() { return { type: 'chatgpt' } }, async models() { return [] } } },
    { id: 'work', label: 'Work', provider: 'work', server: { async account() { throw new Error('offline') } } },
  ]
  const req = { method: 'GET', url: '/api/codex-oauth', headers: localHeaders, socket: localSocket }
  const res = response()
  await handleOAuthRequest(accounts, req, res)
  assert.equal(res.status, 200)
  const body = JSON.parse(res.body)
  assert.equal(body.default, 'default')
  assert.equal(body.accounts[0].authenticated, true)
  assert.deepEqual(body.accounts[1], { id: 'work', label: 'Work', provider: 'work', error: 'offline' })
  await handleOAuthRequest(accounts, { ...req, url: req.url + '?account=missing' }, res)
  assert.equal(res.status, 404)
})
