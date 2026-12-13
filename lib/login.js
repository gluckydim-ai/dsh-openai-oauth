#!/usr/bin/env node
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolveCodexLaunch } from './codex-launch.js';
import { codexHome } from './paths.js';
import { integrationSettings } from './settings.js';
const home = integrationSettings().codexHome ?? codexHome();
await mkdir(home, { recursive: true, mode: 0o700 });
const launch = resolveCodexLaunch();
const child = spawn(launch.command, [...launch.prefix, 'login', ...process.argv.slice(2)], {
    env: { ...launch.env, CODEX_HOME: home },
    stdio: 'inherit',
    windowsHide: false,
});
child.on('exit', code => process.exitCode = code ?? 1);
child.on('error', (error) => {
    console.error(`Failed to start Codex (${launch.command}):`, error.message);
    process.exitCode = 1;
});
