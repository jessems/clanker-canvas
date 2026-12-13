// Run as a stdio MCP server with one app-owned JSON snapshot per process.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createBoard } from '@clanker-canvas/core';
import { createBoardTools } from '@clanker-canvas/mcp';

if (!process.argv[2]) throw new Error('Usage: node examples/local-mcp.mjs /path/to/board.json');
const file = resolve(process.argv[2]);
let initialState;
try {
  initialState = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(initialState?.notes) || typeof initialState?.revision !== 'number') {
    throw new Error('Expected a Clanker Canvas BoardState snapshot');
  }
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const board = createBoard({ initialState });
board.onCommit((_, state) => {
  const temp = file + '.' + process.pid + '.tmp';
  writeFileSync(temp, JSON.stringify(state, null, 2), { flag: 'wx', mode: 0o600 });
  renameSync(temp, file);
});
await createBoardTools(board).connect(new StdioServerTransport());
