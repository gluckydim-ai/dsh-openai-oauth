import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { readContextWindows } from '../lib/models-cache.js'

test('reads context windows from both slug and legacy id cache entries', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-codex-cache-'))
  try {
    await writeFile(join(home, 'models_cache.json'), JSON.stringify({
      models: [
        { slug: 'gpt-6.3-astra', context_window: 272000, effective_context_window_percent: 95 },
        { id: 'gpt-6.2-sol', context_window: 500000, effective_context_window_percent: 95 },
        { slug: 'broken' },
      ],
    }))
    const windows = readContextWindows(home)
    assert.equal(windows.get('gpt-6.3-astra'), 258400)
    assert.equal(windows.get('gpt-6.2-sol'), 475000)
    assert.equal(windows.has('broken'), false)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
