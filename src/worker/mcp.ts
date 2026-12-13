import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createHostedBoardTools } from '@clanker-canvas/mcp';
import { buildBoardUrl, getPublicOrigin, type Env } from './env.js';

export { parseBoardId } from '@clanker-canvas/mcp';

export async function handleMcpRequest(request: Request, env: Env): Promise<Response> {
  const origin = getPublicOrigin(request, env);

  if (request.method === 'GET' || request.method === 'DELETE') {
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Stateless MCP endpoint: send JSON-RPC requests via HTTP POST.',
        },
        id: null,
      }),
      {
        status: 405,
        headers: {
          'Content-Type': 'application/json',
          Allow: 'POST, OPTIONS',
        },
      }
    );
  }

  const server = createHostedBoardTools(
    id => env.BOARDS.get(env.BOARDS.idFromName(id)),
    id => buildBoardUrl(origin, id),
    'clanker-canvas',
  );
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  await server.connect(transport);

  try {
    return await transport.handleRequest(request);
  } finally {
    // Wait until response stream closes naturally for SSE; close server safely on error
  }
}
