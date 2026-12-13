import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

/** How to start the official Codex CLI: a command, leading arguments, and environment. */
export interface CodexLaunch {
  command: string
  prefix: string[]
  env: NodeJS.ProcessEnv
}

/** Rust target triples shipped by the Codex platform packages. */
const TRIPLES: Record<string, Record<string, string>> = {
  win32: { x64: 'x86_64-pc-windows-msvc', arm64: 'aarch64-pc-windows-msvc' },
  darwin: { x64: 'x86_64-apple-darwin', arm64: 'aarch64-apple-darwin' },
  linux: { x64: 'x86_64-unknown-linux-gnu', arm64: 'aarch64-unknown-linux-gnu' },
}

function binaryName(): string {
  return process.platform === 'win32' ? 'codex.exe' : 'codex'
}

/**
 * Locate the native Codex binary inside the platform package that
 * `@openai/codex` installs as an optional dependency.
 * @returns absolute path to the native executable, or undefined when the
 *   platform package is not installed.
 */
export function nativeCodexBinary(): string | undefined {
  const triple = TRIPLES[process.platform]?.[process.arch]
  if (triple === undefined) return undefined
  const pkg = `@openai/codex-${process.platform}-${process.arch}`
  try {
    const require = createRequire(import.meta.url)
    const manifest = require.resolve(`${pkg}/package.json`)
    const binary = join(dirname(manifest), 'vendor', triple, 'bin', binaryName())
    return existsSync(binary) ? binary : undefined
  } catch {
    return undefined
  }
}

/** A JavaScript Codex launcher runs on Node, or on Electron in Node mode. */
function nodeLaunch(script: string): CodexLaunch {
  const env = { ...process.env }
  if (process.versions.electron !== undefined) env.ELECTRON_RUN_AS_NODE = '1'
  return { command: process.execPath, prefix: [script], env }
}

/**
 * Resolve how to start Codex without spawning it.
 *
 * Order: an explicit path (plugin setting or `DSH_CODEX_EXECUTABLE`), the
 * native binary of the bundled platform package, then the packaged JavaScript
 * launcher. The launcher is never started through a GUI Electron binary.
 * @param explicit - caller-provided executable path, when configured.
 * @returns the command, its leading arguments, and the environment to merge.
 * @throws when an explicitly configured path does not exist.
 */
export function resolveCodexLaunch(explicit?: string): CodexLaunch {
  const configured = explicit?.trim() || process.env.DSH_CODEX_EXECUTABLE?.trim() || ''
  if (configured.length > 0) {
    if (!existsSync(configured)) throw new Error(`Codex executable not found: ${configured}`)
    if (/\.(?:c|m)?js$/i.test(configured)) return nodeLaunch(configured)
    if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(configured)) {
      // A Windows command shim must run through the command interpreter; quote it
      // so a path containing spaces stays one command token.
      return {
        command: process.env.ComSpec ?? 'cmd.exe',
        prefix: ['/d', '/s', '/c', `"${configured}"`],
        env: { ...process.env },
      }
    }
    return { command: configured, prefix: [], env: { ...process.env } }
  }
  const native = nativeCodexBinary()
  if (native !== undefined) return { command: native, prefix: [], env: { ...process.env } }
  const require = createRequire(import.meta.url)
  const script = require.resolve('@openai/codex/bin/codex.js')
  return nodeLaunch(script)
}
