import { z } from 'zod';
import { CONNECTOR_LIMITS } from '@clanker-canvas/core';
import { layoutGuide } from '../generated-guidance.js';
import { ConnectorInputSchema, LayoutModeSchema, LayoutNoteInputSchema } from '../schemas.js';
import { defineEditTool } from '../tool.js';

export const setBoard = defineEditTool({
  name: 'set_board',
  title: 'Replace Board Constellation',
  description: 'Replace the entire board. Omitted notes disappear. Only use for initial setup on an empty board or an explicitly requested reset. Prefer mutate_notes for edits. Refused while the board has changes you have not read.',
  input: {
    title: z.string().max(120).optional().describe('Optional updated board title'),
    layout: LayoutModeSchema.optional()
      .default('clusters')
      .describe(layoutGuide),
    notes: z.array(LayoutNoteInputSchema).max(200).describe('Full set of sticky notes to render'),
    connectors: z.array(ConnectorInputSchema).max(CONNECTOR_LIMITS.count).optional()
      .describe('Arrows between these notes. Give notes an id to refer to them. Omitting this removes existing arrows.'),
  },
  toEdit: (args) => ({ type: 'replace', ...args }),
});
