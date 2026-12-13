import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import test from 'node:test'
import { AppServer } from '../lib/app-server.js'
import { resolveCodexLaunch, nativeCodexBinary } from '../lib/codex-launch.js'
import { CodexAppServerAdapter } from '../lib/index.js'
import { officialCodexHome } from '../lib/paths.js'

const tool = { name: 'echo', description: 'echo', parameters: { type: 'object' } }
const tools = [{ type: 'function', name: 'echo', description: 'echo', inputSchema: { type: 'object' } }]
const toolsHash = createHash('sha256').update(JSON.stringify(tools)).digest('hex')

class FakeServer {
  constructor(events = []) {
    this.events = events
    this.requests = []
    this.turnInput = undefined
    this.threadInput = undefined
    this.resumed = []
    this.responses = []
    this.running = true
  }
  async account() { return { type: 'chatgpt' } }
  async models() {
    return [{ id: 'gpt-6.3-astra', model: 'gpt-6.3-astra', displayName: 'GPT-6.3 Astra', hidden: false, defaultReasoningEffort: 'medium', supportedReasoningEfforts: [{ reasoningEffort: 'medium' }] }]
  }
  async startThread(input) { this.threadInput = input; return 'thread-new' }
  async resumeThread(threadId) { this.resumed.push(threadId); return threadId }
  async startTurn(_threadId, input) { this.turnInput = input; return 'turn-1' }
  async request(method, params) { this.requests.push({ method, params }); return {} }
  nextEvent(_threadId, signal) {
    const event = this.events.shift()
    if (event) return Promise.resolve(event)
    return new Promise((_resolve, reject) => {
      if (signal?.aborted) reject(signal.reason)
      else signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
  }
  respond(id, result) { this.responses.push({ id, result }) }
  async interrupt() {}
}

function completion(text) {
  return [
    { method: 'item/agentMessage/delta', params: { threadId: 't', itemId: 'a1', delta: text } },
    { method: 'item/completed', params: { threadId: 't', item: { id: 'a1', type: 'agentMessage' } } },
    { method: 'turn/completed', params: { threadId: 't', turn: { id: 'turn-1', status: 'completed' } } },
  ]
}

function user(id, text) {
  return { id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }
}

test('resumes a persisted Codex thread after a process restart', async () => {
  const server = new FakeServer(completion('after restart'))
  server.running = false
  const adapter = new CodexAppServerAdapter(server)
  const messages = [
    user('u1', 'first'),
    {
      id: 'a1', role: 'assistant',
      source: { kind: 'model', provider: 'openai-codex', model: 'gpt-6.3-astra', replayState: { response: { kind: 'codex-app-server', version: 1, threadId: 'thread-9', tools: toolsHash } } },
      content: [{ type: 'text', text: 'answer' }],
    },
    user('u2', 'second'),
  ]

  const chunks = await Array.fromAsync(adapter.stream({
    provider: 'openai-codex', model: 'gpt-6.3-astra', sessionId: 's1', tools: [tool], messages,
  }))

  assert.deepEqual(server.resumed, ['thread-9'])
  assert.equal(server.threadInput, undefined, 'a resumed thread must not be recreated')
  assert.equal(server.turnInput.input[0].text, 'second')
  assert.equal(chunks.find(chunk => chunk.type === 'block-end')?.block.text, 'after restart')
})

test('rebuilds a lost thread and injects durable history', async () => {
  const server = new FakeServer(completion('continued'))
  const adapter = new CodexAppServerAdapter(server)
  const messages = [
    user('u1', 'my name is Bob'),
    {
      id: 'a1', role: 'assistant', source: { kind: 'model', provider: 'openai-codex', model: 'gpt-6.3-astra' },
      content: [
        { type: 'text', text: 'Noted.' },
        { type: 'tool-call', id: 'call-1', name: 'echo', arguments: '{"text":"hi"}' },
      ],
    },
    {
      id: 't1', role: 'tool', toolCallId: 'call-1', isError: false,
      source: { kind: 'tool', callId: 'call-1' },
      content: [{ type: 'text', text: 'tool output' }],
    },
    user('u2', 'what is my name?'),
  ]

  await Array.fromAsync(adapter.stream({
    provider: 'openai-codex', model: 'gpt-6.3-astra', sessionId: 's2', tools: [tool], messages,
  }))

  assert.equal(server.threadInput.dynamicTools[0].name, 'echo')
  const inject = server.requests.find(request => request.method === 'thread/inject_items')
  assert.deepEqual(inject.params.items, [
    { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'my name is Bob' }] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Noted.' }] },
    { type: 'function_call', name: 'echo', arguments: '{"text":"hi"}', call_id: 'call-1' },
    { type: 'function_call_output', call_id: 'call-1', output: 'tool output' },
  ])
  assert.equal(server.turnInput.input[0].text, 'what is my name?')
})

test('reports Codex token usage and learns the model context window', async () => {
  const server = new FakeServer([
    {
      method: 'thread/tokenUsage/updated',
      params: {
        threadId: 't',
        tokenUsage: {
          last: { totalTokens: 105, inputTokens: 100, cachedInputTokens: 40, cacheWriteInputTokens: 0, outputTokens: 5, reasoningOutputTokens: 2 },
          modelContextWindow: 200000,
        },
      },
    },
    ...completion('ok'),
  ])
  const adapter = new CodexAppServerAdapter(server)
  const chunks = await Array.fromAsync(adapter.stream({
    provider: 'openai-codex', model: 'gpt-6.3-astra', sessionId: 's3', tools: [tool],
    messages: [user('u1', 'hi')],
  }))
  const usage = chunks.find(chunk => chunk.type === 'usage')
  assert.deepEqual(usage.usage, {
    inputTokens: 60, outputTokens: 5, totalTokens: 105, cacheReadTokens: 40, reasoningTokens: 2,
  })
  const resolved = await adapter.resolveModel('openai-codex', 'gpt-6.3-astra')
  assert.equal(resolved.context.contextWindow, 200000)
})

test('explicit executable resolution rejects a missing path and accepts a native one', () => {
  assert.throws(() => resolveCodexLaunch('D:/definitely/missing/codex.exe'), /not found/)
  const native = nativeCodexBinary()
  if (native !== undefined) {
    const launch = resolveCodexLaunch(native)
    assert.equal(launch.command, native)
    assert.deepEqual(launch.prefix, [])
  }
  const js = resolveCodexLaunch(new URL('../lib/login.js', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
  assert.equal(js.prefix.length, 1)
})

test('sign-out is refused for the shared official Codex home', async () => {
  const server = new AppServer({ home: officialCodexHome(), executable: process.execPath })
  assert.equal(server.sharedHome, true)
  await assert.rejects(server.logout(), /disabled/)
  server.close()
})

test('escapes the reserved mcp__ tool-name prefix for Codex', async () => {
  const server = new FakeServer(completion('ok'))
  const adapter = new CodexAppServerAdapter(server)
  const tool = { name: 'mcp__1c__read', description: 'read', parameters: { type: 'object' } }
  await Array.fromAsync(adapter.stream({
    provider: 'openai-codex', model: 'gpt-6.3-astra', sessionId: 's4', tools: [tool],
    messages: [user('u1', 'hi')],
  }))
  assert.equal(server.threadInput.dynamicTools[0].name, 'dsh_mcp__1c__read')
})
