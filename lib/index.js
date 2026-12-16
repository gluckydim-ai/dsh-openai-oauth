import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ToolCallId, LlmAdapter, LlmError, ReasoningEffortId, } from '@deepseek-ai/dsh-llm';
import { AppServer } from './app-server.js';
import { readContextWindows } from './models-cache.js';
import { integrationSettings } from './settings.js';
import { oauthRoute } from './oauth-http.js';
export const name = 'llm-codex-app-server';
export const inject = ['llm'];
const PROVIDER = 'openai-codex';
export function accountProviderId(id, index, override) {
    if (override && /^[a-z0-9][a-z0-9_-]*$/i.test(override))
        return override;
    if (index === 0)
        return PROVIDER;
    return PROVIDER + '-' + id.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
}
export function resolveAccounts(settings) {
    if (!settings.accounts?.length) {
        return [{ id: 'default', label: 'ChatGPT', provider: PROVIDER,
                codexHome: settings.codexHome, codexExecutable: settings.codexExecutable }];
    }
    const seen = new Set();
    return settings.accounts.map((account, index) => {
        const base = accountProviderId(account.id, index, account.provider);
        let provider = base;
        for (let suffix = 2; seen.has(provider); suffix++)
            provider = base + '-' + suffix;
        seen.add(provider);
        return { ...account, provider, label: account.label || 'OpenAI Codex — ' + account.id };
    });
}
const REPLAY_KIND = 'codex-app-server';
/** Prompt used when a rebuilt Codex thread already carries the pending tool output. */
const CONTINUATION = 'Continue based on the tool results above.';
/** Codex reserves the `mcp__` tool-name prefix; escaped names map back on calls. */
const ESCAPED_MCP = 'dsh_mcp__';
function wireToolName(name) {
    return name.startsWith('mcp__') ? `${ESCAPED_MCP}${name.slice('mcp__'.length)}` : name;
}
function plainToolName(name) {
    return name.startsWith(ESCAPED_MCP) ? `mcp__${name.slice(ESCAPED_MCP.length)}` : name;
}
function textOf(blocks) {
    return blocks.filter(block => block.type === 'text').map(block => block.text).join('');
}
/**
 * Split a request into the prompt for a new Codex turn and the history that a
 * freshly created or rebuilt thread must receive.
 * @param options - the assembled Harness request.
 * @returns the trailing user text and every earlier message.
 */
function splitTurn(options) {
    const messages = options.messages;
    const lastAssistant = messages.findLastIndex(message => message.role === 'assistant');
    const prompt = messages.slice(lastAssistant + 1)
        .filter(message => message.role === 'user')
        .map(message => textOf(message.content))
        .filter(text => text.length > 0)
        .join('\n\n');
    const history = messages.filter((message, index) => !(index > lastAssistant && message.role === 'user'));
    return { prompt, history };
}
function toolResults(options) {
    const results = new Map();
    for (const message of options.messages) {
        if (message.role === 'tool' && typeof message.toolCallId === 'string') {
            results.set(message.toolCallId, message);
        }
    }
    return results;
}
function toolSpec(options) {
    return (options.tools ?? []).map(tool => ({
        type: 'function',
        name: wireToolName(tool.name),
        description: tool.description,
        inputSchema: tool.parameters,
    }));
}
function toolFingerprint(options) {
    return createHash('sha256').update(JSON.stringify(toolSpec(options))).digest('hex');
}
function sessionKey(options) {
    return String(options.sessionId ?? options.messages[0]?.id ?? randomUUID());
}
/** Render the harness system prompt for `thread/start`'s base instructions. */
function systemText(options) {
    return [
        options.system ?? '',
        ...options.messages.filter(message => message.role === 'system').map(message => textOf(message.content)),
        'You are the model inside DeepSeek Harness. The harness owns the agent loop and executes every tool.',
        'Use only the supplied dynamic tools. Never call built-in Codex tools.',
        'Call at most one dynamic tool at a time and wait for its result.',
        // Codex reports its own sandbox (read-only, never approvals) in the model
        // context. Models otherwise mistake that for a limit on the Harness tools,
        // which run outside this sandbox and must stay usable for file writes.
        'Your Codex sandbox and approval policy apply only to Codex built-in tools. Harness tools are executed by the Harness outside that sandbox: they are not restricted by it, and you must call them normally even when your environment context says read-only.',
    ].filter(text => text.length > 0).join('\n\n');
}
/**
 * Convert durable Harness history into Codex Responses items for
 * `thread/inject_items`. Reasoning, images and system messages are omitted:
 * they are not replayable model-visible items for this bridge.
 */
function historyItems(history) {
    const items = [];
    for (const message of history) {
        if (message.role === 'user') {
            const text = textOf(message.content);
            if (text.length > 0)
                items.push({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
            continue;
        }
        if (message.role === 'assistant') {
            const text = textOf(message.content);
            if (text.length > 0)
                items.push({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
            for (const block of message.content) {
                if (block.type !== 'tool-call')
                    continue;
                items.push({ type: 'function_call', name: wireToolName(block.name), arguments: block.arguments, call_id: block.id });
            }
            continue;
        }
        if (message.role === 'tool' && typeof message.toolCallId === 'string') {
            items.push({
                type: 'function_call_output',
                call_id: message.toolCallId,
                output: textOf(message.content) || '(no output)',
            });
        }
    }
    return items;
}
/** Read the replay thread state carried by the last assistant message from this adapter. */
function replayOf(options, provider) {
    for (let index = options.messages.length - 1; index >= 0; index -= 1) {
        const message = options.messages[index];
        if (message.role !== 'assistant' || message.source?.kind !== 'model')
            continue;
        if (message.source.provider !== provider)
            continue;
        const replay = message.source.replayState;
        const response = replay?.response;
        if (response?.kind !== REPLAY_KIND || typeof response.threadId !== 'string')
            return undefined;
        const tools = typeof response.tools === 'string' ? response.tools : '';
        return { threadId: response.threadId, tools };
    }
    return undefined;
}
function eventThreadItem(event) {
    const item = event.params.item;
    return item !== null && typeof item === 'object' ? item : undefined;
}
/** Map a Codex token breakdown into the harness's disjoint usage counters. */
function usageOf(breakdown) {
    const number = (value) => typeof value === 'number' && Number.isFinite(value) ? value : 0;
    const cached = number(breakdown.cachedInputTokens);
    const cacheWrite = number(breakdown.cacheWriteInputTokens);
    const input = Math.max(0, number(breakdown.inputTokens) - cached - cacheWrite);
    const output = number(breakdown.outputTokens);
    return {
        inputTokens: input,
        outputTokens: output,
        ...number(breakdown.totalTokens) === 0 ? {} : { totalTokens: number(breakdown.totalTokens) },
        ...cached === 0 ? {} : { cacheReadTokens: cached },
        ...cacheWrite === 0 ? {} : { cacheWriteTokens: cacheWrite },
        ...number(breakdown.reasoningOutputTokens) === 0 ? {} : { reasoningTokens: number(breakdown.reasoningOutputTokens) },
    };
}
/** Classify a Codex failure message into a provider-neutral harness code. */
function failureCode(message) {
    if (/usage limit|quota|insufficient|credits|plan limit/i.test(message))
        return 'QUOTA';
    if (/context (?:window|length)|too (?:long|large) for (?:this )?model|maximum context/i.test(message))
        return 'CONTEXT_WINDOW_EXCEEDED';
    if (/unauthori[sz]ed|not (?:logged|signed) in|token (?:expired|invalid)|authentication/i.test(message))
        return 'AUTH';
    if (/rate limit|too many requests|429/i.test(message))
        return 'RATE_LIMIT';
    return 'UNKNOWN';
}
/**
 * Harness LLM adapter backed by the official Codex app-server.
 *
 * One Harness session owns one Codex thread, so the model keeps native context
 * and prompt caching across turns. Tool execution stays in Harness: every Codex
 * dynamic-tool request is answered through the following Harness model step.
 */
export class CodexAppServerAdapter extends LlmAdapter {
    providerId;
    displayName;
    server;
    sessions = new Map();
    contextWindows = new Map();
    cacheContexts;
    modelsCache;
    constructor(server = new AppServer(), providerId = PROVIDER, displayName = 'OpenAI Codex (ChatGPT)') {
        super();
        this.providerId = providerId;
        this.displayName = displayName;
        this.server = server;
    }
    providerInfo() {
        return { id: this.providerId, name: this.displayName };
    }
    /** Whether the app-server process of the last request is still alive. */
    alive() {
        return this.server.running !== false;
    }
    async models() {
        if (this.modelsCache !== undefined)
            return this.modelsCache;
        const account = await this.server.account();
        if (account === null || account.type !== 'chatgpt') {
            throw new LlmError('Codex is not signed in. Sign in with ChatGPT first.', 'MISSING_CREDENTIAL');
        }
        this.modelsCache = (await this.server.models()).filter(model => model.hidden !== true);
        return this.modelsCache;
    }
    /** Discard cached account data, for example after a sign-in or sign-out. */
    refresh() {
        this.modelsCache = undefined;
    }
    async listModels() {
        let models;
        try {
            models = await this.models();
        }
        catch (error) {
            // A catalog query must not fail the whole model picker when Codex is not
            // signed in yet; the provider simply advertises no models.
            if (error instanceof LlmError && error.code === 'MISSING_CREDENTIAL')
                return [];
            throw error;
        }
        return models.map(model => ({
            provider: this.providerId,
            id: String(model.model ?? model.id),
            name: String(model.displayName ?? model.model ?? model.id),
            description: typeof model.description === 'string' ? model.description : undefined,
            // Codex accepts images, but this adapter does not bridge Harness image
            // attachments yet; text-only makes Harness project an image to its text
            // placeholder instead of failing the request at dispatch.
            inputModalities: ['text'],
        }));
    }
    async resolveModel(provider, modelId) {
        const model = (await this.models()).find(entry => entry.model === modelId || entry.id === modelId);
        if (model === undefined)
            throw new LlmError(`Codex has no available model "${modelId}"`, 'UNKNOWN_MODEL');
        const efforts = Array.isArray(model.supportedReasoningEfforts)
            ? model.supportedReasoningEfforts.map((entry) => {
                const value = entry;
                const id = String(value.reasoningEffort);
                return { id: ReasoningEffortId(id), name: id, description: String(value.description ?? '') };
            })
            : [];
        if (this.cacheContexts === undefined) {
            try {
                this.cacheContexts = readContextWindows(this.server.homeDir);
            }
            catch {
                this.cacheContexts = new Map();
            }
        }
        const contextWindow = this.contextWindows.get(modelId) ?? this.cacheContexts.get(modelId);
        return {
            provider,
            id: modelId,
            name: String(model.displayName ?? modelId),
            description: typeof model.description === 'string' ? model.description : undefined,
            inputModalities: ['text'],
            ...contextWindow === undefined ? {} : { context: { contextWindow } },
            ...efforts.length === 0 ? {} : {
                reasoning: {
                    efforts,
                    defaultEffort: ReasoningEffortId(String(model.defaultReasoningEffort)),
                },
            },
        };
    }
    async createSession(options, tools, history) {
        const threadId = await this.server.startThread({
            model: options.model,
            // Codex only uses this directory for its own (disabled) sandbox; a
            // neutral writable directory keeps it valid even when the harness runs
            // from a read-only installation folder.
            cwd: tmpdir(),
            approvalPolicy: 'never',
            sandbox: 'read-only',
            // A persisted thread can be resumed after a Harness or app-server restart,
            // keeping its native context and its dynamic-tool declarations.
            ephemeral: false,
            baseInstructions: systemText(options),
            dynamicTools: toolSpec(options),
        });
        const items = historyItems(history);
        if (items.length > 0)
            await this.server.request('thread/inject_items', { threadId, items });
        return { threadId, tools, pending: [], backlog: [] };
    }
    async recover(options, tools, history) {
        const replay = replayOf(options, this.providerId);
        if (replay === undefined || replay.tools !== tools)
            return undefined;
        try {
            const threadId = await this.server.resumeThread(replay.threadId, { model: options.model });
            return { threadId, tools, pending: [], backlog: [] };
        }
        catch {
            // The persisted thread is gone or incompatible; a fresh thread with the
            // recorded history preserves the conversation.
            void history;
            return undefined;
        }
    }
    async session(options) {
        const key = this.providerId + ':' + sessionKey(options);
        const tools = toolFingerprint(options);
        const { history } = splitTurn(options);
        const existing = this.sessions.get(key);
        if (existing !== undefined) {
            if (existing.tools === tools && this.alive())
                return existing;
            if (existing.tools === tools && existing.pending.length === 0) {
                try {
                    existing.threadId = await this.server.resumeThread(existing.threadId, { model: options.model });
                    existing.backlog = [];
                    return existing;
                }
                catch {
                    // Fall through to a rebuilt thread carrying the recorded history.
                }
            }
            this.sessions.delete(key);
        }
        const recovered = await this.recover(options, tools, history);
        const session = recovered ?? await this.createSession(options, tools, history);
        this.sessions.set(key, session);
        return session;
    }
    async resumeTools(session, options) {
        const results = toolResults(options);
        for (const call of session.pending) {
            const result = results.get(call.callId);
            if (result === undefined) {
                throw new LlmError(`Missing Harness result for Codex tool call "${call.callId}"`, 'INVALID_REQUEST');
            }
            this.server.respond(call.requestId, {
                contentItems: [{ type: 'inputText', text: textOf(result.content) || '(no output)' }],
                success: result.isError !== true,
            });
        }
        session.pending = [];
    }
    async nextEvent(session, signal) {
        return session.backlog.shift() ?? this.server.nextEvent(session.threadId, signal);
    }
    async collectToolCalls(session, first, signal) {
        const calls = [];
        const add = (event) => {
            const { callId, tool, arguments: args } = event.params;
            if (event.requestId === undefined || typeof callId !== 'string' || typeof tool !== 'string') {
                throw new LlmError('Malformed Codex dynamic tool request', 'MALFORMED_RESPONSE');
            }
            calls.push({ requestId: event.requestId, callId, name: plainToolName(tool), arguments: args });
        };
        add(first);
        // The app-server has no batch-end event for parallel dynamic calls: it emits
        // a synchronous JSON-RPC burst. Collect that burst, then fail closed if a
        // later call appears after Harness has started executing this batch.
        while (true) {
            const settle = AbortSignal.timeout(25);
            const combined = signal === undefined ? settle : AbortSignal.any([signal, settle]);
            try {
                const event = await this.server.nextEvent(session.threadId, combined);
                if (event.method === 'item/tool/call')
                    add(event);
                else
                    session.backlog.push(event);
            }
            catch (error) {
                if (signal?.aborted)
                    throw error;
                break;
            }
        }
        return calls;
    }
    replayState(session) {
        return { response: { kind: REPLAY_KIND, version: 1, threadId: session.threadId, tools: session.tools } };
    }
    async *stream(options) {
        // Codex has no per-turn stop/temperature/maxTokens control. The harness may
        // fill maxTokens from session settings, so these are accepted and ignored
        // rather than failing an otherwise serviceable request.
        if (options.messages.some(message => message.content.some(block => block.type === 'image'))) {
            throw new LlmError('Codex app-server image bridging is not implemented', 'UNSUPPORTED_CONTENT');
        }
        let session;
        try {
            session = await this.session(options);
            if (session.pending.length > 0) {
                await this.resumeTools(session, options);
            }
            else {
                const { prompt } = splitTurn(options);
                session.turnId = await this.server.startTurn(session.threadId, {
                    model: options.model,
                    ...options.reasoningEffort === undefined ? {} : { effort: String(options.reasoningEffort) },
                    input: [{ type: 'text', text: prompt.length > 0 ? prompt : CONTINUATION }],
                });
            }
        }
        catch (error) {
            try {
                appendFileSync(join(tmpdir(), 'dsh-openai-oauth-errors.log'), `${new Date().toISOString()} setup ${String(error?.message ?? error)}\n`);
            }
            catch {
                // Diagnostics must never replace the real failure.
            }
            throw error;
        }
        let nextIndex = 0;
        const open = new Map();
        try {
            while (true) {
                const event = await this.nextEvent(session, options.signal);
                if (event.method === 'turn/started') {
                    const turn = event.params.turn;
                    if (typeof turn.id === 'string')
                        session.turnId = turn.id;
                    continue;
                }
                if (event.method === 'item/agentMessage/delta' || event.method === 'item/reasoning/summaryTextDelta') {
                    const id = String(event.params.itemId);
                    const type = event.method === 'item/agentMessage/delta' ? 'text' : 'reasoning';
                    let block = open.get(id);
                    if (block === undefined) {
                        block = { index: nextIndex++, type, text: '' };
                        open.set(id, block);
                        yield { type: 'block-start', index: block.index, blockType: type };
                    }
                    const delta = String(event.params.delta ?? '');
                    block.text += delta;
                    yield type === 'text'
                        ? { type: 'text-delta', index: block.index, text: delta }
                        : { type: 'reasoning-delta', index: block.index, text: delta };
                    continue;
                }
                if (event.method === 'thread/tokenUsage/updated') {
                    const tokenUsage = event.params.tokenUsage;
                    const last = tokenUsage?.last;
                    if (last !== undefined)
                        yield { type: 'usage', usage: usageOf(last) };
                    if (typeof tokenUsage?.modelContextWindow === 'number' && tokenUsage.modelContextWindow > 0) {
                        this.contextWindows.set(options.model, tokenUsage.modelContextWindow);
                    }
                    continue;
                }
                if (event.method === 'item/completed') {
                    const item = eventThreadItem(event);
                    const id = typeof item?.id === 'string' ? item.id : '';
                    const block = open.get(id);
                    if (block !== undefined) {
                        open.delete(id);
                        yield {
                            type: 'block-end',
                            index: block.index,
                            block: block.type === 'text'
                                ? { type: 'text', text: block.text }
                                : { type: 'reasoning', text: block.text },
                        };
                    }
                    continue;
                }
                if (event.method === 'item/tool/call') {
                    const calls = await this.collectToolCalls(session, event, options.signal);
                    session.pending = calls;
                    for (const call of calls) {
                        const index = nextIndex++;
                        const id = ToolCallId(call.callId);
                        yield { type: 'block-start', index, blockType: 'tool-call' };
                        yield { type: 'tool-call-delta', index, id, name: call.name, argumentsDelta: JSON.stringify(call.arguments ?? {}) };
                        yield {
                            type: 'block-end', index,
                            block: { type: 'tool-call', id, name: call.name, arguments: JSON.stringify(call.arguments ?? {}) },
                        };
                    }
                    yield { type: 'finish', reason: { kind: 'tool-calls' }, replayState: this.replayState(session) };
                    return;
                }
                if (event.method === 'error') {
                    const detail = event.params.error;
                    // Codex reports transient transport retries ("Reconnecting... n/5")
                    // as `error` notifications while the turn keeps running. Treat them as
                    // diagnostics; a fatal failure arrives as `turn/completed` with status
                    // `failed`.
                    session.lastError = String(detail?.message ?? 'Codex reported an error');
                    continue;
                }
                if (event.method === 'turn/completed') {
                    const turn = event.params.turn;
                    if (turn.status === 'failed') {
                        const error = turn.error;
                        const message = String(error?.message ?? session.lastError ?? 'Codex turn failed');
                        throw new LlmError(message, failureCode(message));
                    }
                    yield {
                        type: 'finish',
                        reason: turn.status === 'interrupted'
                            ? { kind: 'aborted', failure: { message: 'Codex turn interrupted', code: 'ABORTED' } }
                            : { kind: 'stop' },
                        replayState: this.replayState(session),
                    };
                    return;
                }
            }
        }
        catch (error) {
            if (options.signal?.aborted && session.turnId !== undefined) {
                await this.server.interrupt(session.threadId, session.turnId).catch(() => { });
            }
            try {
                appendFileSync(join(tmpdir(), 'dsh-openai-oauth-errors.log'), `${new Date().toISOString()} ${String(error?.message ?? error)}\n`);
            }
            catch {
                // Diagnostics must never replace the real failure.
            }
            throw error;
        }
    }
}
export function apply(ctx) {
    const settings = integrationSettings();
    const controllers = resolveAccounts(settings).map(account => {
        const server = new AppServer({
            home: account.codexHome,
            executable: account.codexExecutable ?? settings.codexExecutable,
        });
        const displayName = account.label === 'ChatGPT' ? 'OpenAI Codex (ChatGPT)'
            : account.label.startsWith('OpenAI Codex — ') ? account.label : 'OpenAI Codex — ' + account.label;
        const adapter = new CodexAppServerAdapter(server, account.provider, displayName);
        ctx.llm.registerAdapter([account.provider], adapter);
        return { ...account, server, adapter };
    });
    ctx.effect(() => () => {
        for (const { server } of controllers)
            server.close();
    }, 'llm-codex-app-server.close');
    ctx.inject(['webServer'], (webCtx) => {
        webCtx.effect(() => webCtx.webServer.register(oauthRoute(controllers, id => controllers.find(a => a.id === id)?.adapter.refresh())), 'llm-codex-app-server.oauth-route');
    });
}
export default { name, inject, apply };
