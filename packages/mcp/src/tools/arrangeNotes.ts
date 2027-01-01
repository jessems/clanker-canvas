import { z } from 'zod';
import { layoutGuide } from '../generated-guidance.js';
import { LayoutModeSchema } from '../schemas.js';
import { defineEditTool } from '../tool.js';

export const arrangeNotes = defineEditTool({
  name: 'arrange_notes',
  title: 'Arrange Existing Notes',
  description: 'Apply a layout to the whole board, preserving text. Only reorganize with permission. Use mutate_notes for individual moves. Freeform keeps existing positions.',
  input: {
    layout: LayoutModeSchema.describe(layoutGuide),
    groups: z
      .record(z.string(), z.array(z.string()))
      .optional()
      .describe('Map group names to note IDs. For flow, use one group per journey. Arranging preserves existing colors.'),
  },
  toEdit: (args) => ({ type: 'arrange', ...args }),
});
