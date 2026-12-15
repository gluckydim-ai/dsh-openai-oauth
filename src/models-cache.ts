import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

interface CacheModel {
  id?: unknown
  slug?: unknown
  context_window?: unknown
  effective_context_window_percent?: unknown
}

/**
 * Read the context windows Codex itself recorded for the account's models.
 *
 * The Codex CLI caches its model catalog in `models_cache.json`; the app-server
 * does not expose the window in `model/list`. Using the cache keeps the
 * provider's real limits without spending a request on each model.
 * @param home - Codex home directory.
 * @returns model id to usable context window (the catalog window reduced by the
 *   provider's effective percentage), or an empty map when the cache is absent
 *   or malformed.
 */
export function readContextWindows(home: string): Map<string, number> {
  if (typeof home !== 'string' || home.length === 0) return new Map()
  const path = join(home, 'models_cache.json')
  const windows = new Map<string, number>()
  if (!existsSync(path)) return windows
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { models?: unknown }
    if (!Array.isArray(parsed.models)) return windows
    for (const entry of parsed.models as CacheModel[]) {
      // Codex 0.177+ writes `slug`; older caches used `id`.
      const id = typeof entry.id === 'string' ? entry.id : entry.slug
      if (typeof id !== 'string' || typeof entry.context_window !== 'number') continue
      const percent = typeof entry.effective_context_window_percent === 'number'
        ? entry.effective_context_window_percent
        : 100
      const usable = Math.floor(entry.context_window * percent / 100)
      if (usable > 0) windows.set(id, usable)
    }
  } catch {
    return windows
  }
  return windows
}
