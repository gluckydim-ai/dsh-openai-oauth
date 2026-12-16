#!/usr/bin/env node
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { resolveCodexLaunch } from './codex-launch.js';
import { codexHome } from './paths.js';
import { integrationSettings } from './settings.js';
const home = integrationSettings().codexHome ?? codexHome();
await mkdir(home, { recursive: true, mode: 0o700 });
let temp = join(home, 'tmp');
if (process.platform === 'win32' && /[^\x20-\x7e]/.test(temp)) {
    const fallback = join(process.env.ProgramData ?? 'C:\\ProgramData', 'dsh-openai-oauth', 'tmp');
    try {
        await mkdir(fallback, { recursive: true });
        temp = fallback;
    }
    catch {
        // Keep the home-local temp directory if ProgramData is not writable.
    }
}
await mkdir(temp, { recursive: true });
const launch = resolveCodexLaunch();
const child = spawn(launch.command, [...launch.prefix, 'login', ...process.argv.slice(2)], {
    env: { ...launch.env, CODEX_HOME: home, TEMP: temp, TMP: temp },
    stdio: 'inherit',
    windowsHide: false,
});
child.on('exit', code => process.exitCode = code ?? 1);
child.on('error', (error) => {
    console.error(`Failed to start Codex (${launch.command}):`, error.message);
    process.exitCode = 1;
});
