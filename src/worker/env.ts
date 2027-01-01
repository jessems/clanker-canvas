import type { BoardDO } from './board-do.js';

export interface Env {
  BOARDS: DurableObjectNamespace<BoardDO>;
  ASSETS: Fetcher;
  MCP_AUTH_TOKEN?: string;
  PUBLIC_URL?: string;
  SHOWCASE_BOARD_ID?: string;
  EMAIL?: SendEmail;
  /** Where feedback goes: an address verified in the Cloudflare account. */
  FEEDBACK_TO?: string;
  /** An address on a domain set up for Cloudflare Email Sending. */
  FEEDBACK_FROM?: string;
  FEEDBACK_LIMIT?: RateLimit;
}

export function getPublicOrigin(request: Request, env: Env): string {
  if (env.PUBLIC_URL?.trim()) {
    return env.PUBLIC_URL.trim().replace(/\/+$/, '');
  }
  const url = new URL(request.url);
  return url.origin;
}

export function buildBoardUrl(origin: string, boardId: string): string {
  return `${origin.replace(/\/+$/, '')}/${boardId}`;
}

export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

export function isAuthorizedMcpRequest(request: Request, env: Env): boolean {
  const required = env.MCP_AUTH_TOKEN?.trim();
  if (!required) return true;
  const authHeader = request.headers.get('Authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  return timingSafeEqual(match[1].trim(), required);
}
