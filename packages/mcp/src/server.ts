import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CanvasBoard } from '@clanker-canvas/core';
import { boardIdInput, createHost, parseBoardId, type BoardBackend } from './hosted/backend.js';
import { registerCreateBoard } from './hosted/createBoard.js';
import { registerWaitForUser } from './hosted/waitForUser.js';
import { instructions, registerWorkshops } from './instructions.js';
import { createLocalSession } from './localSession.js';
import { boardTools } from './tools/index.js';

const VERSION = '0.1.0';

/** One server for many boards. Every tool takes a boardId. */
export function createHostedBoardTools(
  getBackend: (id: string) => BoardBackend,
  getUrl: (id: string) => string,
  name = 'clanker-canvas',
): McpServer {
  const server = new McpServer({ name, version: VERSION }, { instructions: instructions(true), capabilities: { tools: {} } });
  const host = createHost(getBackend, getUrl);
  registerWorkshops(server);
  registerCreateBoard(server, host);
  for (const { name, title, description, input, run } of boardTools) {
    server.registerTool(name, { title, description, inputSchema: { ...input, ...boardIdInput } },
      ({ boardId, ...args }) => run(host.session(parseBoardId(String(boardId))), args));
  }
  registerWaitForUser(server, host);
  return server;
}

/** Bind one editor to a transport-independent MCP server. Each server remembers its own last read. */
export function createBoardTools(board: CanvasBoard): McpServer {
  const server = new McpServer({ name: 'clanker-canvas', version: VERSION }, { instructions: instructions(false) });
  const session = createLocalSession(board);
  registerWorkshops(server);
  for (const { name, title, description, input, run } of boardTools) {
    server.registerTool(name, { title, description, inputSchema: input }, (args) => run(session, args));
  }
  return server;
}
