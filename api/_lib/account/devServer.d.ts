import type { IncomingMessage, ServerResponse } from 'node:http';

/** See devServer.js. */
export function accountsDevMiddleware(options: { file: string }): (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
