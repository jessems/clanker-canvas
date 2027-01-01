import { findTemplate, generateBoardSlug, isValidBoardSlug } from '@clanker-canvas/core';
import { BoardDO } from './board-do.js';
import { buildBoardUrl, getPublicOrigin, isAuthorizedMcpRequest, type Env } from './env.js';
import { handleFeedback } from './feedback.js';
import { handleMcpRequest } from './mcp.js';
import { sharePage } from './social.js';

export { BoardDO };

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id',
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonResponse(data: unknown, status = 200): Response {
  return withCors(
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    // Handle CORS preflight for MCP & API routes
    if (request.method === 'OPTIONS' && (pathname === '/mcp' || pathname.startsWith('/mcp/') || pathname.startsWith('/api/'))) {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    // Health check
    if (pathname === '/api/health') {
      return jsonResponse({ ok: true, service: 'clanker-canvas' });
    }

    if (pathname === '/api/showcase') {
      if (request.method !== 'GET') return new Response(null, { status: 405 });
      const id = env.SHOWCASE_BOARD_ID;
      if (!id) return jsonResponse(null);
      const data = await env.BOARDS.get(env.BOARDS.idFromName(id)).showcase();
      // Redact even if an editor accidentally pasted the private link into a note.
      const body = JSON.stringify(data).replaceAll(id, '[private]');
      return new Response(body, { headers: {
        'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      } });
    }

    if (pathname === '/api/feedback') return handleFeedback(request, env);

    // Remote MCP endpoint
    if (pathname === '/mcp' || pathname === '/mcp/') {
      if (!isAuthorizedMcpRequest(request, env)) {
        return jsonResponse(
          {
            jsonrpc: '2.0',
            error: {
              code: -32001,
              message: 'Unauthorized: valid Bearer token required.',
            },
            id: null,
          },
          401
        );
      }

      const response = await handleMcpRequest(request, env);
      return withCors(response);
    }

    // WebSocket upgrade for live board sync
    const wsMatch = pathname.match(/^\/ws\/([^/]+)$/);
    if (wsMatch) {
      const boardId = decodeURIComponent(wsMatch[1]);
      if (!isValidBoardSlug(boardId)) {
        return new Response('Invalid board ID', { status: 400 });
      }
      const id = env.BOARDS.idFromName(boardId);
      const stub = env.BOARDS.get(id);
      const doUrl = new URL(request.url);
      doUrl.searchParams.set('boardId', boardId);
      return stub.fetch(new Request(doUrl.toString(), request));
    }

    // REST API: create a new board (used by landing page "New Board" button)
    if (pathname === '/api/boards' && request.method === 'POST') {
      let body: { title?: string; template?: string } = {};
      try {
        if (request.headers.get('Content-Type')?.includes('application/json')) {
          body = (await request.json()) as { title?: string; template?: string };
        }
      } catch {
        // default empty body
      }
      const template = findTemplate(body.template);
      if (body.template !== undefined && !template) {
        return jsonResponse({ error: `Unknown template "${body.template}"` }, 400);
      }
      const boardId = generateBoardSlug();
      const id = env.BOARDS.idFromName(boardId);
      const stub = env.BOARDS.get(id);
      const { board } = await stub.initializeBoard({
        boardId,
        createdBy: 'person',
        title: body.title ?? template?.title,
        ...(template ? { notes: template.elements, layout: 'freeform' as const } : {}),
      });
      const origin = getPublicOrigin(request, env);
      return jsonResponse(
        {
          id: boardId,
          url: buildBoardUrl(origin, boardId),
          board,
        },
        201
      );
    }

    // REST API: read board snapshot
    const boardGetMatch = pathname.match(/^\/api\/boards\/([^/]+)$/);
    if (boardGetMatch && request.method === 'GET') {
      const boardId = decodeURIComponent(boardGetMatch[1]);
      if (!isValidBoardSlug(boardId)) {
        return jsonResponse({ error: 'Invalid board ID' }, 400);
      }
      const id = env.BOARDS.idFromName(boardId);
      const stub = env.BOARDS.get(id);
      const snapshot = await stub.getSnapshot(boardId);
      return jsonResponse(snapshot);
    }

    // REST API: HTTP fallback for submitting handoff to waiting agent
    const boardSubmitMatch = pathname.match(/^\/api\/boards\/([^/]+)\/submit$/);
    if (boardSubmitMatch && request.method === 'POST') {
      const boardId = decodeURIComponent(boardSubmitMatch[1]);
      if (!isValidBoardSlug(boardId)) {
        return jsonResponse({ error: 'Invalid board ID' }, 400);
      }
      const id = env.BOARDS.idFromName(boardId);
      const stub = env.BOARDS.get(id);
      const res = await stub.submitHandoff(boardId);
      return jsonResponse({
        delivered: res.delivered,
        queued: res.queued,
        summary: res.payload.diff.summary,
        revision: res.payload.board.revision,
      });
    }

    if (request.method === 'GET' || request.method === 'HEAD') {
      if (pathname === '/') return sharePage(request, env);
      const match = pathname.match(/^\/([^/]+)(\/walkthrough)?\/?$/);
      if (match && isValidBoardSlug(match[1])) return sharePage(request, env, match[1], Boolean(match[2]));
    }

    // Serve other static assets and SPA fallbacks.
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
