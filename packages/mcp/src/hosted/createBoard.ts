import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { BOARD_TEMPLATES, CONNECTOR_LIMITS, findTemplate, generateBoardSlug } from '@clanker-canvas/core';
import { layoutGuide } from '../generated-guidance.js';
import { createdReply } from '../replies.js';
import { ConnectorInputSchema, LayoutModeSchema, LayoutNoteInputSchema } from '../schemas.js';
import type { BoardHost } from './backend.js';

export function registerCreateBoard(server: McpServer, host: BoardHost) {
  server.registerTool('create_board', {
    title: 'Create Whiteboard',
    description: 'Create a new board and share the edit URL privately. For brainstorming start with 5–12 short ideas. For open sorting use a neutral grid and one color. Anyone with the link can edit.',
    inputSchema: {
      title: z.string().max(120).optional().describe('Board title shown in the top bar'),
      layout: LayoutModeSchema.optional()
        .default('clusters')
        .describe(layoutGuide),
      notes: z
        .array(LayoutNoteInputSchema)
        .max(200)
        .optional()
        .describe('Optional initial sticky notes to place on the canvas'),
      connectors: z.array(ConnectorInputSchema).max(CONNECTOR_LIMITS.count).optional()
        .describe('Arrows between the initial notes. Give notes an id to refer to them.'),
      template: z
        .enum(BOARD_TEMPLATES.map((t) => t.id) as [string, ...string[]])
        .optional()
        .describe(
          'Start from a template instead of notes: ' +
            BOARD_TEMPLATES.map((t) => `"${t.id}" (${t.description})`).join('; ') +
            ' Replace its sample content with the user\'s own.'
        ),
    },
  }, async ({ title, layout, notes, connectors, template: templateId }) => {
    const boardId = generateBoardSlug();
    const template = findTemplate(templateId);
    const { board } = await host.backend(boardId).initializeBoard({
      boardId,
      createdBy: 'agent',
      title: title ?? template?.title,
      notes: template ? template.elements : notes,
      connectors: template ? undefined : connectors,
      layout: template ? 'freeform' : layout,
    });
    return createdReply(host.session(boardId), board);
  });
}
