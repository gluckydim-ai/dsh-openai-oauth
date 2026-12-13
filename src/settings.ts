import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Optional local overrides for the Codex integration. */
export interface IntegrationSettings {
  /** Codex home directory; overrides environment and discovery. */
  codexHome?: string
  /** Codex executable path; overrides environment and discovery. */
  codexExecutable?: string
}

/**
 * Read `~/.dsh/openai-oauth.json`.
 *
 * The desktop host starts plugins with a restricted file sandbox, so the
 * official `~/.codex` home can be read-only there. This file lets the user
 * point the integration at a writable Codex home (and, when needed, an
 * explicit executable) without changing the process environment.
 * @returns configured overrides, or an empty object when the file is absent or
 *   malformed.
 */
export function integrationSettings(): IntegrationSettings {
  const path = join(homedir(), '.dsh', 'openai-oauth.json')
  if (!existsSync(path)) return {}
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
    return {
      ...typeof parsed.codexHome === 'string' && parsed.codexHome.trim().length > 0
        ? { codexHome: parsed.codexHome.trim() }
        : {},
      ...typeof parsed.codexExecutable === 'string' && parsed.codexExecutable.trim().length > 0
        ? { codexExecutable: parsed.codexExecutable.trim() }
        : {},
    }
  } catch {
    return {}
  }
}
