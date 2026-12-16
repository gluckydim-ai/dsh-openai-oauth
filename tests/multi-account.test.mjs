import assert from 'node:assert/strict'
import test from 'node:test'
import { accountProviderId, resolveAccounts } from '../lib/index.js'

test('legacy provider and sanitized account ids', () => {
  assert.equal(accountProviderId('default', 0), 'openai-codex')
  assert.equal(accountProviderId('work', 1), 'openai-codex-work')
  assert.equal(accountProviderId('work офис', 1), 'openai-codex-work-')
  assert.deepEqual(resolveAccounts({ codexHome: 'home' }), [{
    id: 'default', provider: 'openai-codex', label: 'ChatGPT', codexHome: 'home', codexExecutable: undefined,
  }])
})

test('providers have deterministic unique ids', () => {
  const accounts = resolveAccounts({ accounts: ['default', 'work', 'work'].map(id => ({ id, codexHome: id })) })
  assert.deepEqual(accounts.map(a => a.provider), ['openai-codex', 'openai-codex-work', 'openai-codex-work-2'])
  assert.equal(accounts[1].codexHome, 'work')
})
