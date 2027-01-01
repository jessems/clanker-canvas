import { z } from 'zod';
import { CONNECTOR_LIMITS } from '@clanker-canvas/core';
import {
  AroundSchema, connectorFields, ConnectorInputSchema, KindSchema, NoteColorSchema, NoteTextSchema, SizeDescription,
} from '../schemas.js';
import { defineEditTool } from '../tool.js';

export const mutateNotes = defineEditTool({
  name: 'mutate_notes',
  title: 'Mutate Sticky Notes',
  description: 'Prefer this for incremental edits. Update only changed fields by ID. Use nearNoteId to add related ideas without moving existing notes. Confirm deletions when intent is unclear. Add arrows between elements with addConnectors. The reply lists what changed, what failed and layout issues to fix.',
  input: {
    title: z.string().max(120).optional().describe('Optional new board title'),
    add: z
      .array(
        z.object({
          id: z.string().min(1).max(64).optional(),
          kind: KindSchema,
          text: NoteTextSchema,
          color: NoteColorSchema.optional(),
          x: z.number().finite().optional(),
          y: z.number().finite().optional(),
          width: z.number().finite().optional().describe(SizeDescription.width),
          height: z.number().finite().optional().describe(SizeDescription.height),
          around: AroundSchema,
          nearNoteId: z
            .string()
            .optional()
            .describe('Optional existing note ID to place this new note cleanly beside'),
        })
      )
      .max(100)
      .optional()
      .describe('New elements to add: sticky notes by default, or text labels, lines and boxes via kind'),
    update: z
      .array(
        z.object({
          id: z.string().min(1),
          kind: z.enum(['note', 'decision']).optional().describe('Change a sticky note into a decision, or back'),
          text: NoteTextSchema.optional(),
          color: NoteColorSchema.optional(),
          x: z.number().finite().optional(),
          y: z.number().finite().optional(),
          width: z.number().finite().optional(),
          height: z.number().finite().optional(),
        })
      )
      .max(200)
      .optional()
      .describe('Existing elements to update by ID. Moving a box moves everything inside it, unless you also change its size.'),
    deleteIds: z
      .array(z.string().min(1))
      .max(200)
      .optional()
      .describe('IDs of sticky notes to delete. Arrows attached to them go too. Deleting a box keeps its contents.'),
    addConnectors: z.array(ConnectorInputSchema).max(200).optional()
      .describe('Arrows to add between elements, including notes added in this call with an id. Arrows follow the elements when they move.'),
    updateConnectors: z.array(z.object({
      id: z.string().min(1), ...connectorFields,
      from: connectorFields.from.optional(), to: connectorFields.to.optional(),
    })).max(200).optional().describe('Existing arrows to update by ID'),
    deleteConnectorIds: z.array(z.string().min(1)).max(CONNECTOR_LIMITS.count).optional().describe('IDs of arrows to delete'),
  },
  toEdit: (args) => ({ type: 'mutate', ...args }),
});
