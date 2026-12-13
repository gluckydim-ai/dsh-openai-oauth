import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
/** The Codex CLI's own managed home, where `codex login` stores its session. */
export function officialCodexHome() {
    return join(homedir(), '.codex');
}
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
export function codexHome() {
    const configured = process.env.DSH_CODEX_HOME?.trim();
    if (configured)
        return resolve(configured);
    const isolated = join(homedir(), '.deepseek-harness', 'codex');
    if (existsSync(join(isolated, 'auth.json')))
        return isolated;
    const official = officialCodexHome();
    if (existsSync(join(official, 'auth.json')))
        return official;
    return isolated;
}
/**
 * Whether a home is the shared official Codex CLI home.
 * @param home - absolute Codex home path.
 * @returns true when the path is the official CLI home.
 */
export function isSharedCodexHome(home) {
    const normalize = (value) => process.platform === 'win32' ? value.toLowerCase() : value;
    return normalize(resolve(home)) === normalize(resolve(officialCodexHome()));
}
