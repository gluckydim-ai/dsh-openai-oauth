import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { codexHome, isSharedCodexHome, officialCodexHome } from '../lib/paths.js'

test('Codex home defaults safely and resolves an explicit override', () => {
  const previous = process.env.DSH_CODEX_HOME
  try {
    delete process.env.DSH_CODEX_HOME
    const isolated = join(homedir(), '.deepseek-harness', 'codex')
    const expected = existsSync(join(isolated, 'auth.json'))
      ? isolated
      : existsSync(join(officialCodexHome(), 'auth.json')) ? officialCodexHome() : isolated
    assert.equal(codexHome(), expected)
    process.env.DSH_CODEX_HOME = '  '
    assert.equal(codexHome(), expected)
    process.env.DSH_CODEX_HOME = './custom-codex-home'
    assert.equal(codexHome(), resolve('custom-codex-home'))
    assert.equal(isSharedCodexHome('./custom-codex-home'), false)
  } finally {
    if (previous === undefined) delete process.env.DSH_CODEX_HOME
    else process.env.DSH_CODEX_HOME = previous
  }
})

test('the official Codex CLI home is recognised as shared', () => {
  assert.equal(isSharedCodexHome(officialCodexHome()), true)
  assert.equal(isSharedCodexHome(join(homedir(), '.deepseek-harness', 'codex')), false)
})
