import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { AppServer } from '../lib/app-server.js'
import { CodexAppServerAdapter } from '../lib/index.js'

const fixture = resolve('tests/fixtures/fake-codex.mjs')

async function withAdapter(run) {
  const home = await mkdtemp(join(tmpdir(), 'dsh-codex-sim-'))
  const server = new AppServer({ home, executable: fixture, requestTimeoutMs: 15000 })
  try {
    return await run(new CodexAppServerAdapter(server), server)
  } finally {
    await server.stop()
    await rm(home, { recursive: true, force: true })
  }
}

const base = { provider: 'openai-codex', model: 'gpt-6.3-astra', sessionId: 'sim-session', tools: [] }
const user = (id, text) => ({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })

test('simulator: text turn streams text, usage, and a stop finish', async () => {
  await withAdapter(async (adapter) => {
    const models = await adapter.listModels('openai-codex')
    assert.equal(models.length, 2)
    const chunks = await Array.fromAsync(adapter.stream({ ...base, messages: [user('u1', 'hello')] }))
    assert.deepEqual(chunks.at(-1).reason, { kind: 'stop' })
    const text = chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join('')
    assert.equal(text, 'part0 part1 part2 ')
    const usage = chunks.find(chunk => chunk.type === 'usage')
    assert.equal(usage.usage.inputTokens, 70)
    assert.equal(usage.usage.cacheReadTokens, 30)
    assert.equal(usage.usage.reasoningTokens, 4)
  })
})

test('simulator: dynamic tool call round-trip across two streams', async () => {
  await withAdapter(async (adapter) => {
    const first = await Array.fromAsync(adapter.stream({ ...base, sessionId: 'tool-s', messages: [user('u1', '/tool')] }))
    assert.deepEqual(first.at(-1).reason, { kind: 'tool-calls' })
    const call = first.find(chunk => chunk.type === 'block-end').block

    const second = await Array.fromAsync(adapter.stream({
      ...base,
      sessionId: 'tool-s',
      messages: [
        user('u1', '/tool'),
        { id: 'a1', role: 'assistant', source: { kind: 'model', provider: 'openai-codex', model: 'gpt-6.3-astra' }, content: [call] },
        { id: 't1', role: 'tool', toolCallId: call.id, isError: false, source: { kind: 'tool', callId: call.id }, content: [{ type: 'text', text: 'tool-ok' }] },
      ],
    }))
    assert.equal(second.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join(''), 'tool done')
    assert.deepEqual(second.at(-1).reason, { kind: 'stop' })
  })
})

test('simulator: usage-limit failure maps to QUOTA', async () => {
  await withAdapter(async (adapter) => {
    await assert.rejects(
      Array.fromAsync(adapter.stream({ ...base, messages: [user('u1', '/quota')] })),
      (error) => error.code === 'QUOTA',
    )
  })
})

test('simulator: context overflow maps to CONTEXT_WINDOW_EXCEEDED', async () => {
  await withAdapter(async (adapter) => {
    await assert.rejects(
      Array.fromAsync(adapter.stream({ ...base, messages: [user('u1', '/context')] })),
      (error) => error.code === 'CONTEXT_WINDOW_EXCEEDED',
    )
  })
})

test('simulator: app-server crash surfaces a transport-level error', async () => {
  await withAdapter(async (adapter) => {
    await assert.rejects(
      Array.fromAsync(adapter.stream({ ...base, messages: [user('u1', '/crash')] })),
      /exited with code 1/,
    )
  })
})

test('simulator: cancellation interrupts the running turn', async () => {
  await withAdapter(async (adapter) => {
    const controller = new AbortController()
    const pending = Array.fromAsync(adapter.stream({
      ...base, signal: controller.signal, messages: [user('u1', '/slow')],
    }))
    setTimeout(() => controller.abort(), 300)
    await assert.rejects(pending)
  })
})

test('simulator: two parallel sessions keep their streams separate', async () => {
  await withAdapter(async (adapter) => {
    const run = sessionId => Array.fromAsync(adapter.stream({
      ...base, sessionId, messages: [user(`u-${sessionId}`, '/slow')],
    }))
    const [first, second] = await Promise.all([run('session-a'), run('session-b')])
    for (const chunks of [first, second]) {
      const text = chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join('')
      assert.equal(text, 'part0 part1 part2 part3 part4 part5 part6 part7 part8 part9 ')
      assert.deepEqual(chunks.at(-1).reason, { kind: 'stop' })
      assert.equal(chunks.filter(chunk => chunk.type === 'usage').length, 1)
    }
  })
})
