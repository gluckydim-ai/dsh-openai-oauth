import type { IncomingMessage, ServerResponse } from 'node:http';
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver';
import type { AppServer } from './app-server.js';
export declare function handleOAuthRequest(server: Pick<AppServer, 'account' | 'models' | 'rateLimits' | 'startChatGptLogin' | 'logout' | 'running' | 'version' | 'sharedHome' | 'homeDir'>, req: IncomingMessage, res: ServerResponse, onChanged?: () => void): Promise<void>;
export declare function oauthRoute(server: AppServer, onChanged?: () => void): WebRoute;
