import { AppServer } from '../lib/app-server.js'
import { CodexAppServerAdapter } from '../lib/index.js'

const home = process.env.CODEX_TEST_HOME || 'D:\\Work\\DSH\\.codex-runtime'
const server = new AppServer({ home, requestTimeoutMs: 30000 })
const adapter = new CodexAppServerAdapter(server)
const started = Date.now()
try {
  const models = await adapter.listModels('openai-codex')
  console.log('models', models.map(model => `${model.id}${model.name ? ` (${model.name})` : ''}`).join(', '))
  const chunks = []
  for await (const chunk of adapter.stream({
    provider: 'openai-codex',
    model: process.env.CODEX_TEST_MODEL || 'gpt-6.3-astra',
    sessionId: `live-${Date.now()}`,
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Ответь ровно одним словом: OK. Не вызывай инструменты.' }] }],
  })) {
    chunks.push(chunk)
  }
  const text = chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join('')
  const usage = chunks.find(chunk => chunk.type === 'usage')
  console.log(JSON.stringify({
    ok: true,
    ms: Date.now() - started,
    text,
    finish: chunks.at(-1)?.reason,
    usage: usage?.usage,
    types: [...new Set(chunks.map(chunk => chunk.type))],
  }))
} catch (error) {
  console.log('LIVE ERROR', error?.code, error?.message)
  console.log(error?.stack?.split('\n').slice(0, 5).join('\n'))
} finally {
  await server.stop()
}
