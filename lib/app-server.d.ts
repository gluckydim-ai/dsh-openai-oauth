type JsonObject = Record<string, unknown>;
export type ServerEvent = {
    method: string;
    params: JsonObject;
    requestId?: string | number;
};
/** Options accepted by {@link AppServer}. */
export interface AppServerOptions {
    /** Codex home directory; defaults to {@link codexHome}. */
    home?: string;
    /** Explicit Codex executable; defaults to discovery and `DSH_CODEX_EXECUTABLE`. */
    executable?: string;
    /** Working directory of the app-server process; defaults to the Codex home. */
    cwd?: string;
    /** Bound for one JSON-RPC request, in milliseconds. @default 60000 */
    requestTimeoutMs?: number;
}
/**
 * One managed `codex app-server` process speaking JSONL JSON-RPC on stdio.
 *
 * The class never reads or writes credentials: Codex owns its home directory
 * and refreshes its own tokens. Process death rejects every waiting request and
 * event, so a later request starts a fresh server instead of reusing a dead one.
 */
export declare class AppServer {
    private child?;
    private nextId;
    private readonly pending;
    private readonly queues;
    private readonly turnThreads;
    private readonly home;
    private readonly executable?;
    private readonly cwd;
    private readonly requestTimeoutMs;
    private starting?;
    private closed;
    private reportedVersion?;
    constructor(options?: AppServerOptions);
    /** The Codex home this server was configured for. */
    get homeDir(): string;
    /** Whether the home belongs to the shared official Codex CLI installation. */
    get sharedHome(): boolean;
    /** Whether a live app-server process is attached. */
    get running(): boolean;
    /** Codex CLI version reported by the initialized app-server, when known. */
    get version(): string | undefined;
    start(): Promise<void>;
    private startInner;
    /** Drop every waiter and detach the process after it failed or closed. */
    private reset;
    private send;
    private receive;
    private threadIdFromTurn;
    private queue;
    request(method: string, params: JsonObject): Promise<JsonObject>;
    account(refreshToken?: boolean): Promise<JsonObject | null>;
    startChatGptLogin(): Promise<JsonObject>;
    /**
     * Sign out through Codex. Refused for the shared official CLI home, and for
     * an externally configured home the plugin does not own.
     */
    logout(): Promise<void>;
    models(): Promise<JsonObject[]>;
    /** Current ChatGPT plan rate limits as Codex reports them. */
    rateLimits(): Promise<JsonObject>;
    startThread(input: JsonObject): Promise<string>;
    /**
     * Resume a persisted Codex thread, for example after the app-server or Harness
     * restarted. Dynamic tools and instructions cannot be re-declared on resume, so
     * callers fall back to a fresh thread when the codex build refuses.
     * @param threadId - persisted Codex thread id.
     * @param input - configuration overrides such as model and base instructions.
     * @returns the resumed thread id.
     */
    resumeThread(threadId: string, input?: JsonObject): Promise<string>;
    startTurn(threadId: string, input: JsonObject): Promise<string>;
    nextEvent(threadId: string, signal?: AbortSignal): Promise<ServerEvent>;
    respond(id: string | number, result: JsonObject): void;
    interrupt(threadId: string, turnId: string): Promise<void>;
    /** Stop the process and reject everything still waiting. Idempotent. */
    close(): void;
    /**
     * Stop the process and wait for it to exit, so a caller may remove the home
     * directory on Windows without racing the child's working directory lock.
     * @param timeoutMs - maximum wait before giving up. @default 2000
     */
    stop(timeoutMs?: number): Promise<void>;
}
export {};
