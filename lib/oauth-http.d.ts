import type { IncomingMessage, ServerResponse } from 'node:http';
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver';
import type { AppServer } from './app-server.js';
export interface OAuthAccount {
    id: string;
    label: string;
    provider: string;
    server: AppServer;
}
export declare function handleOAuthRequest(accounts: OAuthAccount[], req: IncomingMessage, res: ServerResponse, onChanged?: (accountId: string) => void): Promise<void>;
export declare function oauthRoute(accounts: OAuthAccount[], onChanged?: (accountId: string) => void): WebRoute;
