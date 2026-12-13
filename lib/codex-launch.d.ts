/** How to start the official Codex CLI: a command, leading arguments, and environment. */
export interface CodexLaunch {
    command: string;
    prefix: string[];
    env: NodeJS.ProcessEnv;
}
/**
 * Locate the native Codex binary inside the platform package that
 * `@openai/codex` installs as an optional dependency.
 * @returns absolute path to the native executable, or undefined when the
 *   platform package is not installed.
 */
export declare function nativeCodexBinary(): string | undefined;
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
export declare function resolveCodexLaunch(explicit?: string): CodexLaunch;
