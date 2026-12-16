import type { Context } from '@deepseek-ai/cordis';
import { LlmAdapter } from '@deepseek-ai/dsh-llm';
import type { GenerateOptions, LlmModelInfo, LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm';
import { AppServer } from './app-server.js';
import { type IntegrationSettings } from './settings.js';
export declare const name = "llm-codex-app-server";
export declare const inject: string[];
export interface ResolvedAccount {
    id: string;
    label: string;
    provider: string;
    codexHome?: string;
    codexExecutable?: string;
}
export declare function accountProviderId(id: string, index: number, override?: string): string;
export declare function resolveAccounts(settings: IntegrationSettings): ResolvedAccount[];
/**
 * Harness LLM adapter backed by the official Codex app-server.
 *
 * One Harness session owns one Codex thread, so the model keeps native context
 * and prompt caching across turns. Tool execution stays in Harness: every Codex
 * dynamic-tool request is answered through the following Harness model step.
 */
export declare class CodexAppServerAdapter extends LlmAdapter {
    private readonly providerId;
    private readonly displayName;
    private readonly server;
    private readonly sessions;
    private readonly contextWindows;
    private cacheContexts?;
    private modelsCache?;
    constructor(server?: AppServer, providerId?: string, displayName?: string);
    providerInfo(): {
        id: string;
        name: string;
    };
    /** Whether the app-server process of the last request is still alive. */
    private alive;
    private models;
    /** Discard cached account data, for example after a sign-in or sign-out. */
    refresh(): void;
    listModels(): Promise<readonly LlmModelInfo[]>;
    resolveModel(provider: string, modelId: string): Promise<LlmResolvedModelInfo>;
    private createSession;
    private recover;
    private session;
    private resumeTools;
    private nextEvent;
    private collectToolCalls;
    private replayState;
    stream(options: GenerateOptions): AsyncIterable<StreamChunk>;
}
export declare function apply(ctx: Context): void;
declare const _default: {
    name: string;
    inject: string[];
    apply: typeof apply;
};
export default _default;
