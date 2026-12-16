import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'

const execFileAsync = promisify(execFile)

test('starts Codex from its isolated home', async () => {
  // An ASCII workspace path: Codex's SQLite migration cannot open temp files
  // when the Codex home lives under a non-ASCII (for example Cyrillic) path.
  const workspace = await mkdtemp(join(process.cwd(), '.tmp-codex-workspace-'))
  const codexHome = join(workspace, '.deepseek-harness', 'codex')
  await mkdir(join(workspace, '.codex'), { recursive: true })
  await writeFile(join(workspace, '.codex', 'config.toml'), 'model = "gpt-5.6-sol"\n')

  try {
    const appServer = pathToFileURL(resolve('lib/app-server.js')).href
    const script = `
      const { AppServer } = await import(${JSON.stringify(appServer)});
      const server = new AppServer();
      await server.start();
      await server.stop();
    `
    const { stderr } = await execFileAsync(process.execPath, ['--input-type=module', '--eval', script], {
      cwd: workspace,
      env: { ...process.env, DSH_CODEX_HOME: codexHome },
      timeout: 15_000,
    })

    // Codex may warn that it ignores project-local `.codex` config found above
    // the workspace; it still starts and keeps that config disabled.
    assert.doesNotMatch(stderr, /failed to initialize sqlite state runtime|failed to open state DB/)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})
