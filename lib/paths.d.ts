/** The Codex CLI's own managed home, where `codex login` stores its session. */
export declare function officialCodexHome(): string;
/**
 * The Codex home this integration uses.
 *
 * An explicit `DSH_CODEX_HOME` always wins. Otherwise an existing login in the
 * plugin's own home is preferred, then the official CLI home when it already
 * holds a Codex-managed login, so an installed and authorized Codex CLI is
 * reused without copying credentials. With no login anywhere, the plugin's own
 * home is returned and the OAuth flow creates it.
 * @returns absolute path to the Codex home directory.
 */
export declare function codexHome(): string;
/**
 * Whether a home is the shared official Codex CLI home.
 * @param home - absolute Codex home path.
 * @returns true when the path is the official CLI home.
 */
export declare function isSharedCodexHome(home: string): boolean;
