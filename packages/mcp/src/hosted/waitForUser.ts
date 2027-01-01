import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { stillEditingReply, submittedReply } from '../replies.js';
import { boardIdInput, parseBoardId, type BoardHost } from './backend.js';

const PROGRESS_INTERVAL_MS = 10_000;

export function registerWaitForUser(server: McpServer, host: BoardHost) {
  server.registerTool('wait_for_user', {
    title: 'Wait for User Whiteboard Edits',
    description: 'Only use when the user explicitly asks you to wait while they work on the board. Blocks until the user clicks "Send" (shown on the board only while you wait) and returns the diff + spatial clusters, or status "still_editing" after ~45s so you can call it again. Normally use get_board at the start of each turn instead.',
    inputSchema: {
      ...boardIdInput,
      timeoutSeconds: z
        .number()
        .min(1)
        .max(55)
        .optional()
        .default(45)
        .describe('Seconds to hold this wait before returning still_editing (1-55, default 45)'),
    },
  }, async ({ boardId: rawBoardId, timeoutSeconds }, extra) => {
    const boardId = parseBoardId(rawBoardId);
    const progressToken = extra?._meta?.progressToken;
    let progress = 0;
    const keepalive = progressToken === undefined ? undefined : setInterval(() => {
      progress += 1;
      void extra.sendNotification({
        method: 'notifications/progress',
        params: { progressToken, progress, message: 'Waiting for user to click "Send" on the whiteboard...' },
      }).catch(() => {});
    }, PROGRESS_INTERVAL_MS);

    try {
      const result = await host.backend(boardId).waitForUser({ boardId, timeoutMs: Math.round(timeoutSeconds * 1000) });
      const session = host.session(boardId);
      return result.status === 'submitted'
        ? submittedReply(session, result, result.submittedAt)
        : stillEditingReply(session, result.board);
    } finally {
      clearInterval(keepalive);
    }
  });
}
