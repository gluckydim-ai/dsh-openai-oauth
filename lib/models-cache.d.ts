/**
 * Read the context windows Codex itself recorded for the account's models.
 *
 * The Codex CLI caches its model catalog in `models_cache.json`; the app-server
 * does not expose the window in `model/list`. Using the cache keeps the
 * provider's real limits without spending a request on each model.
 * @param home - Codex home directory.
 * @returns model id to usable context window (the catalog window reduced by the
 *   provider's effective percentage), or an empty map when the cache is absent
 *   or malformed.
 */
export declare function readContextWindows(home: string): Map<string, number>;
