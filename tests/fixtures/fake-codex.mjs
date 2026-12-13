#!/usr/bin/env node
/**
 * Minimal Codex app-server simulator for boundary tests.
 *
 * Speaks the JSONL JSON-RPC subset this plugin uses. A turn's prompt selects a
 * scenario with a leading command: `/tool`, `/quota`, `/context`, `/crash`,
 * `/slow`, or plain text. Started through the plugin's own launcher, so
 * AppServer and the adapter are exercised end to end without spending ChatGPT
 * limits.
 */
import { createInterface } from 'node:readline'

const send = value => process.stdout.write(`${JSON.stringify(value)}\n`)
const threads = new Map()
let nextTurn = 1
let nextRequest = 1000
const turnTimers = new Map()
const pendingTools = new Map()

function reply(id, result) { send({ id, result }) }
function fail(id, message) { send({ id, error: { code: -32000, message } }) }

function notify(method, params) { send({ method, params }) }

function complete(threadId, turnId) {
  notify('turn/completed', { threadId, turn: { id: turnId, status: 'completed' } })
}

function failTurn(threadId, turnId, message) {
  notify('turn/completed', { threadId, turn: { id: turnId, status: 'failed', error: { message } } })
}

function startTurn(threadId, turnId, prompt) {
  const mode = prompt.startsWith('/') ? prompt.slice(1).split(/\s+/)[0] : 'text'
  if (mode === 'crash') {
    process.exitCode = 1
    process.exit(1)
  }
  if (mode === 'quota') {
    failTurn(threadId, turnId, 'You have hit your usage limit. Try again later.')
    return
  }
  if (mode === 'context') {
    failTurn(threadId, turnId, 'Your input exceeds the context window of this model.')
    return
  }
  if (mode === 'tool') {
    const requestId = nextRequest++
    pendingTools.set(requestId, { threadId, turnId })
    send({
      id: requestId,
      method: 'item/tool/call',
      params: { threadId, turnId, callId: `call-${requestId}`, namespace: null, tool: 'echo', arguments: { text: 'sim' } },
    })
    return
  }
  const delays = mode === 'slow' ? 10 : 3
  let index = 0
  const timer = setInterval(() => {
    if (index === 0) notify('item/agentMessage/started', { threadId, turnId, item: { id: 'msg-1', type: 'agentMessage' } })
    if (index < delays) {
      notify('item/agentMessage/delta', { threadId, turnId, itemId: 'msg-1', delta: `part${index} ` })
      index += 1
      return
    }
    clearInterval(timer)
    turnTimers.delete(turnId)
    notify('item/completed', { threadId, turnId, item: { id: 'msg-1', type: 'agentMessage' } })
    notify('thread/tokenUsage/updated', {
      threadId,
      turnId,
      tokenUsage: {
        last: { totalTokens: 120, inputTokens: 100, cachedInputTokens: 30, cacheWriteInputTokens: 0, outputTokens: 20, reasoningOutputTokens: 4 },
        modelContextWindow: 258400,
      },
    })
    complete(threadId, turnId)
  }, mode === 'slow' ? 150 : 10)
  turnTimers.set(turnId, timer)
}

createInterface({ input: process.stdin }).on('line', (line) => {
  let message
  try { message = JSON.parse(line) } catch { return }
  const { id, method, params } = message
  if (method === 'initialize') { reply(id, { userAgent: 'fake-codex/0.177.4', codexHome: '/tmp/fake', platformOs: 'windows' }); return }
  if (method === 'initialized') return
  if (method === 'account/read') { reply(id, { account: { type: 'chatgpt', planType: 'plus', email: 'sim@example.test' }, requiresOpenaiAuth: true }); return }
  if (method === 'account/rateLimits/read') { reply(id, { ordinaryUsageAllowed: true, rateLimits: { primary: { usedPercent: 42, windowDurationMins: 10080, resetsAt: 1900000000 }, secondary: null, planType: 'plus' } }); return }
  if (method === 'account/login/start') { reply(id, { authUrl: 'https://example.test/login', loginId: 'sim-login' }); return }
  if (method === 'account/logout') { reply(id, {}); return }
  if (method === 'model/list') {
    reply(id, { data: [
      { id: 'gpt-6.3-astra', model: 'gpt-6.3-astra', displayName: 'GPT Sim', hidden: false, defaultReasoningEffort: 'medium', supportedReasoningEfforts: [{ reasoningEffort: 'medium' }] },
      { id: 'gpt-6.2-sol', model: 'gpt-6.2-sol', displayName: 'GPT Sim 2', hidden: false, defaultReasoningEffort: 'high', supportedReasoningEfforts: [{ reasoningEffort: 'high' }] },
    ] })
    return
  }
  if (method === 'thread/start') {
    if (params !== undefined && params.dynamicTools !== undefined && !Array.isArray(params.dynamicTools)) { fail(id, 'dynamicTools must be an array'); return }
    const threadId = `thread-${threads.size + 1}`
    threads.set(threadId, {})
    reply(id, { thread: { id: threadId, ephemeral: params?.ephemeral === true } })
    return
  }
  if (method === 'thread/resume') {
    if (params?.threadId === 'missing') { fail(id, 'thread not found'); return }
    threads.set(params.threadId, {})
    reply(id, { thread: { id: params.threadId } })
    return
  }
  if (method === 'thread/inject_items') { reply(id, {}); return }
  if (method === 'thread/delete') { reply(id, {}); return }
  if (method === 'turn/start') {
    const turnId = `turn-${nextTurn++}`
    reply(id, { turn: { id: turnId, status: 'inProgress' } })
    startTurn(params.threadId, turnId, String(params.input?.[0]?.text ?? ''))
    return
  }
  if (method === 'turn/interrupt') {
    const timer = turnTimers.get(params.turnId)
    if (timer !== undefined) { clearInterval(timer); turnTimers.delete(params.turnId) }
    reply(id, {})
    notify('turn/completed', { threadId: params.threadId, turn: { id: params.turnId, status: 'interrupted' } })
    return
  }
  if (id !== undefined) {
    if (method === undefined) {
      const pending = pendingTools.get(id)
      if (pending !== undefined) {
        pendingTools.delete(id)
        notify('item/agentMessage/delta', { threadId: pending.threadId, turnId: pending.turnId, itemId: 'msg-2', delta: 'tool done' })
        notify('item/completed', { threadId: pending.threadId, turnId: pending.turnId, item: { id: 'msg-2', type: 'agentMessage' } })
        complete(pending.threadId, pending.turnId)
      }
      return
    }
    fail(id, `unsupported: ${String(method)}`)
  }
})
