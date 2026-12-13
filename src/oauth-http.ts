import type { IncomingMessage, ServerResponse } from 'node:http'
import { isIP } from 'node:net'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type { AppServer } from './app-server.js'
import { readContextWindows } from './models-cache.js'

const PATH = '/api/codex-oauth'

function loopback(address: string | undefined): boolean {
  if (address === undefined) return false
  if (address === '::1') return true
  const ipv4 = address.startsWith('::ffff:') ? address.slice(7) : address
  return isIP(ipv4) === 4 && ipv4.startsWith('127.')
}

function trusted(req: IncomingMessage): boolean {
  if (!loopback(req.socket.remoteAddress)) return false
  const host = req.headers.host
  if (host === undefined) return false
  let authority: URL
  try {
    authority = new URL(`http://${host}`)
  } catch {
    return false
  }
  const hostname = authority.hostname.replace(/^\[|\]$/g, '')
  if (hostname !== 'localhost' && hostname !== '::1' && !(isIP(hostname) === 4 && hostname.startsWith('127.'))) {
    return false
  }
  if (req.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = req.headers.origin
  if (origin === undefined) return true
  try {
    return new URL(origin).origin === authority.origin
  } catch {
    return false
  }
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

/** A compact rate-limit view for the settings page; no account identifiers leave it. */
function limitView(snapshot: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (snapshot === undefined) return undefined
  const window = (value: unknown): Record<string, unknown> | undefined => {
    if (value === null || typeof value !== 'object') return undefined
    const entry = value as Record<string, unknown>
    return {
      ...typeof entry.usedPercent === 'number' ? { usedPercent: entry.usedPercent } : {},
      ...typeof entry.windowDurationMins === 'number' ? { windowDurationMins: entry.windowDurationMins } : {},
      ...typeof entry.resetsAt === 'number' ? { resetsAt: entry.resetsAt } : {},
    }
  }
  return {
    ...window(snapshot.primary) === undefined ? {} : { primary: window(snapshot.primary) },
    ...window(snapshot.secondary) === undefined ? {} : { secondary: window(snapshot.secondary) },
    ...typeof snapshot.planType === 'string' ? { planType: snapshot.planType } : {},
  }
}

export async function handleOAuthRequest(
  server: Pick<AppServer, 'account' | 'models' | 'rateLimits' | 'startChatGptLogin' | 'logout' | 'running' | 'version' | 'sharedHome' | 'homeDir'>,
  req: IncomingMessage,
  res: ServerResponse,
  onChanged?: () => void,
): Promise<void> {
  if (!trusted(req)) return json(res, 403, { error: 'OAuth controls are available only from the local Harness UI.' })
  const path = new URL(req.url ?? '/', 'http://localhost').pathname
  try {
    if (req.method === 'GET' && path === PATH) {
      const status = {
        running: server.running === true,
        ...server.version === undefined ? {} : { version: server.version },
        sharedHome: server.sharedHome === true,
      }
      const account = await server.account(false)
      if (account?.type !== 'chatgpt') return json(res, 200, { authenticated: false, models: [], ...status })
      const contexts = typeof server.homeDir === 'string' && server.homeDir.length > 0
        ? readContextWindows(server.homeDir)
        : new Map<string, number>()
      const models = (await server.models()).filter(model => model.hidden !== true).map(model => ({
        id: String(model.model ?? model.id),
        name: String(model.displayName ?? model.model ?? model.id),
        ...contexts.has(String(model.model ?? model.id))
          ? { contextWindow: contexts.get(String(model.model ?? model.id)) }
          : {},
        ...typeof model.defaultReasoningEffort === 'string' ? { defaultEffort: model.defaultReasoningEffort } : {},
        ...Array.isArray(model.supportedReasoningEfforts)
          ? { efforts: model.supportedReasoningEfforts.map(entry => String((entry as Record<string, unknown>).reasoningEffort)) }
          : {},
      }))
      let limits: Record<string, unknown> | undefined
      try {
        const reply = await server.rateLimits()
        limits = limitView(reply.rateLimits as Record<string, unknown> | undefined)
        if (limits !== undefined) limits = { ...limits, ...typeof reply.ordinaryUsageAllowed === 'boolean' ? { allowed: reply.ordinaryUsageAllowed } : {} }
      } catch {
        // Quota reporting is best-effort; authorization still succeeds without it.
      }
      return json(res, 200, {
        authenticated: true,
        email: typeof account.email === 'string' ? account.email : null,
        planType: typeof account.planType === 'string' ? account.planType : null,
        models,
        ...limits === undefined ? {} : { limits },
        ...status,
      })
    }
    if (req.method === 'POST' && path === `${PATH}/login`) {
      const result = await server.startChatGptLogin()
      onChanged?.()
      return json(res, 200, { authUrl: result.authUrl, loginId: result.loginId })
    }
    if (req.method === 'POST' && path === `${PATH}/logout`) {
      await server.logout()
      onChanged?.()
      return json(res, 200, { ok: true })
    }
    return json(res, 404, { error: 'Not found' })
  } catch (error) {
    return json(res, 500, { error: error instanceof Error ? error.message : String(error) })
  }
}

export function oauthRoute(server: AppServer, onChanged?: () => void): WebRoute {
  return {
    kind: 'prefix',
    path: PATH,
    handler: (req, res) => handleOAuthRequest(server, req, res, onChanged),
  }
}
