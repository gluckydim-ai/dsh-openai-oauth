import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { resolveCodexLaunch } from './codex-launch.js';
import { codexHome, isSharedCodexHome } from './paths.js';
import { integrationSettings } from './settings.js';
/**
 * Codex configuration that keeps the model from running Codex's own tools or
 * reading project instructions. Harness owns tool execution in this integration.
 */
const CODEX_ARGS = [
    '-c', 'features.shell_tool=false',
    '-c', 'features.goals=false',
    '-c', 'features.apps=false',
    '-c', 'features.browser_use=false',
    '-c', 'features.computer_use=false',
    '-c', 'features.hooks=false',
    '-c', 'features.image_generation=false',
    '-c', 'features.in_app_browser=false',
    '-c', 'features.multi_agent=false',
    '-c', 'features.plugins=false',
    '-c', 'features.skill_search=false',
    '-c', 'features.tool_suggest=false',
    '-c', 'features.unified_exec=false',
    '-c', 'features.workspace_dependencies=false',
    '-c', 'web_search="disabled"',
    '-c', 'agents.enabled=false',
    '-c', 'project_doc_max_bytes=0',
];
class EventQueue {
    values = [];
    waiters = [];
    push(value) {
        const waiter = this.waiters.shift();
        waiter === undefined ? this.values.push(value) : waiter.resolve(value);
    }
    fail(error) {
        this.values = [];
        for (const waiter of this.waiters)
            waiter.reject(error);
        this.waiters = [];
    }
    take(signal) {
        const value = this.values.shift();
        if (value !== undefined)
            return Promise.resolve(value);
        return new Promise((resolve, reject) => {
            const abort = () => {
                this.waiters = this.waiters.filter(waiter => waiter.resolve !== done);
                reject(signal?.reason ?? new Error('aborted'));
            };
            const done = (event) => {
                signal?.removeEventListener('abort', abort);
                resolve(event);
            };
            if (signal?.aborted)
                return abort();
            signal?.addEventListener('abort', abort, { once: true });
            this.waiters.push({ resolve: done, reject });
        });
    }
}
/**
 * One managed `codex app-server` process speaking JSONL JSON-RPC on stdio.
 *
 * The class never reads or writes credentials: Codex owns its home directory
 * and refreshes its own tokens. Process death rejects every waiting request and
 * event, so a later request starts a fresh server instead of reusing a dead one.
 */
export class AppServer {
    child;
    nextId = 1;
    pending = new Map();
    queues = new Map();
    turnThreads = new Map();
    home;
    executable;
    cwd;
    requestTimeoutMs;
    starting;
    closed = false;
    reportedVersion;
    constructor(options = {}) {
        const settings = integrationSettings();
        this.home = options.home?.trim()
            ? resolve(options.home)
            : settings.codexHome === undefined ? codexHome() : resolve(settings.codexHome);
        this.executable = options.executable ?? settings.codexExecutable;
        // Run from the Codex home so Codex never treats the harness project as a
        // project-local configuration source.
        this.cwd = options.cwd?.trim() ? resolve(options.cwd) : this.home;
        this.requestTimeoutMs = options.requestTimeoutMs ?? 60_000;
    }
    /** The Codex home this server was configured for. */
    get homeDir() {
        return this.home;
    }
    /** Whether the home belongs to the shared official Codex CLI installation. */
    get sharedHome() {
        return isSharedCodexHome(this.home);
    }
    /** Whether a live app-server process is attached. */
    get running() {
        return this.child !== undefined;
    }
    /** Codex CLI version reported by the initialized app-server, when known. */
    get version() {
        return this.reportedVersion;
    }
    async start() {
        if (this.starting !== undefined)
            return this.starting;
        this.starting = this.startInner().catch((error) => {
            this.child?.kill();
            this.reset(error instanceof Error ? error : new Error(String(error)));
            throw error;
        });
        return this.starting;
    }
    async startInner() {
        if (this.closed)
            throw new Error('Codex app-server was closed');
        await mkdir(this.home, { recursive: true, mode: 0o700 });
        // SQLite migration 23 (PRAGMA auto_vacuum) needs a temp directory it can
        // open. A short 8.3 path such as C:\Users\NAME~1\...Temp breaks it with
        // SQLITE_CANTOPEN on a fresh Codex home, so point TEMP/TMP inside the home.
        // Also prefer an ASCII temp path: SQLite cannot open temp files under a
        // non-ASCII home (for example C:\Users\<кириллица>\...).
        let temp = join(this.home, 'tmp');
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
        const launch = resolveCodexLaunch(this.executable);
        const child = spawn(launch.command, [...launch.prefix, ...CODEX_ARGS, 'app-server', '--stdio'], {
            cwd: this.cwd,
            env: { ...launch.env, CODEX_HOME: this.home, TEMP: temp, TMP: temp },
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true,
        });
        this.child = child;
        let stderrTail = '';
        createInterface({ input: child.stdout }).on('line', (line) => {
            try {
                this.receive(JSON.parse(line));
            }
            catch {
                // A non-JSON line is diagnostic noise on stdout, never a protocol message.
            }
        });
        child.stderr.on('data', (chunk) => {
            process.stderr.write(chunk);
            stderrTail = `${stderrTail}${String(chunk)}`.slice(-4000);
        });
        const failed = (error) => {
            if (this.child !== child)
                return;
            this.reset(error);
        };
        child.on('error', failed);
        child.stdin.on('error', failed);
        child.on('exit', code => failed(new Error(`Codex app-server exited with code ${String(code)}${stderrTail.trim().length > 0 ? `: ${stderrTail.trim()}` : ''}`)));
        const initialized = await this.request('initialize', {
            clientInfo: { name: 'deepseek_harness', title: 'DeepSeek Harness', version: '0.4.1' },
            capabilities: { experimentalApi: true },
        });
        const userAgent = typeof initialized.userAgent === 'string' ? initialized.userAgent : '';
        this.reportedVersion = /(\d+\.\d+\.\d+)/.exec(userAgent)?.[1];
        this.send({ method: 'initialized', params: {} });
    }
    /** Drop every waiter and detach the process after it failed or closed. */
    reset(error) {
        for (const request of this.pending.values())
            request.reject(error);
        this.pending.clear();
        for (const queue of this.queues.values())
            queue.fail(error);
        this.queues.clear();
        this.turnThreads.clear();
        this.child = undefined;
        this.starting = undefined;
    }
    send(message) {
        if (this.child === undefined)
            throw new Error('Codex app-server is not running');
        this.child.stdin.write(`${JSON.stringify(message)}\n`);
    }
    receive(message) {
        const id = message.id;
        if (typeof id === 'number' && (message.result !== undefined || message.error !== undefined)) {
            const request = this.pending.get(id);
            if (request === undefined)
                return;
            this.pending.delete(id);
            if (message.error !== undefined)
                request.reject(new Error(JSON.stringify(message.error)));
            else
                request.resolve(message.result);
            return;
        }
        const method = message.method;
        const params = message.params;
        if (typeof method !== 'string' || params === undefined || params === null)
            return;
        const threadId = typeof params.threadId === 'string'
            ? params.threadId
            : this.threadIdFromTurn(params.turn);
        if (threadId === undefined)
            return;
        if (id !== undefined) {
            if (method !== 'item/tool/call') {
                this.send({ id, error: { code: -32601, message: `Unsupported app-server request: ${method}` } });
            }
            this.queue(threadId).push({ method, params, requestId: id });
            return;
        }
        this.queue(threadId).push({ method, params });
    }
    threadIdFromTurn(turn) {
        if (turn === null || typeof turn !== 'object')
            return undefined;
        const turnId = turn.id;
        return typeof turnId === 'string' ? this.turnThreads.get(turnId) : undefined;
    }
    queue(threadId) {
        let queue = this.queues.get(threadId);
        if (queue === undefined) {
            queue = new EventQueue();
            this.queues.set(threadId, queue);
        }
        return queue;
    }
    async request(method, params) {
        if (method !== 'initialize')
            await this.start();
        const id = this.nextId++;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`Codex RPC timed out: ${method}`));
            }, this.requestTimeoutMs);
            this.pending.set(id, {
                resolve: value => { clearTimeout(timer); resolve(value); },
                reject: error => { clearTimeout(timer); reject(error); },
            });
            try {
                this.send({ id, method, params });
            }
            catch (error) {
                clearTimeout(timer);
                this.pending.delete(id);
                reject(error);
            }
        });
    }
    async account(refreshToken = true) {
        const result = await this.request('account/read', { refreshToken });
        return result.account ?? null;
    }
    async startChatGptLogin() {
        return this.request('account/login/start', {
            type: 'chatgpt',
            useHostedLoginSuccessPage: true,
            appBrand: 'chatgpt',
        });
    }
    /**
     * Sign out through Codex. Refused for the shared official CLI home, and for
     * an externally configured home the plugin does not own.
     */
    async logout() {
        const isolated = resolve(join(homedir(), '.deepseek-harness', 'codex'));
        const envConfigured = (process.env.DSH_CODEX_HOME?.trim() ?? '').length > 0;
        if (this.sharedHome || (envConfigured && resolve(this.home) !== isolated)) {
            throw new Error('Sign-out is disabled for a Codex home the plugin does not own. Use the Codex CLI to manage that login.');
        }
        await this.request('account/logout', {});
    }
    async models() {
        const result = await this.request('model/list', {});
        return result.data ?? [];
    }
    /** Current ChatGPT plan rate limits as Codex reports them. */
    async rateLimits() {
        return this.request('account/rateLimits/read', {});
    }
    async startThread(input) {
        const result = await this.request('thread/start', input);
        const thread = result.thread;
        const id = thread.id;
        if (typeof id !== 'string')
            throw new Error('Codex thread/start returned no thread id');
        this.queue(id);
        return id;
    }
    /**
     * Resume a persisted Codex thread, for example after the app-server or Harness
     * restarted. Dynamic tools and instructions cannot be re-declared on resume, so
     * callers fall back to a fresh thread when the codex build refuses.
     * @param threadId - persisted Codex thread id.
     * @param input - configuration overrides such as model and base instructions.
     * @returns the resumed thread id.
     */
    async resumeThread(threadId, input = {}) {
        const result = await this.request('thread/resume', { threadId, ...input });
        const thread = result.thread;
        const id = typeof thread.id === 'string' ? thread.id : threadId;
        this.queue(id);
        return id;
    }
    async startTurn(threadId, input) {
        const result = await this.request('turn/start', { threadId, ...input });
        const turn = result.turn;
        if (typeof turn.id !== 'string')
            throw new Error('Codex turn/start returned no turn id');
        this.turnThreads.set(turn.id, threadId);
        return turn.id;
    }
    nextEvent(threadId, signal) {
        return this.queue(threadId).take(signal);
    }
    respond(id, result) {
        this.send({ id, result });
    }
    async interrupt(threadId, turnId) {
        await this.request('turn/interrupt', { threadId, turnId });
    }
    /** Stop the process and reject everything still waiting. Idempotent. */
    close() {
        this.closed = true;
        const child = this.child;
        this.reset(new Error('Codex app-server closed'));
        child?.kill();
    }
    /**
     * Stop the process and wait for it to exit, so a caller may remove the home
     * directory on Windows without racing the child's working directory lock.
     * @param timeoutMs - maximum wait before giving up. @default 2000
     */
    async stop(timeoutMs = 2000) {
        const child = this.child;
        this.close();
        if (child === undefined || child.exitCode !== null)
            return;
        await new Promise((resolve) => {
            const timer = setTimeout(resolve, timeoutMs);
            child.once('exit', () => { clearTimeout(timer); resolve(); });
        });
    }
}
