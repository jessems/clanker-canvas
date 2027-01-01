import { z } from 'zod';
import {
  CONNECTOR_LIMITS, CONNECTOR_ROUTES, CONNECTOR_SIDES, ELEMENT_KINDS, LAYOUT_MODES, NOTE_COLORS,
} from '@clanker-canvas/core';

export const NoteColorSchema = z.enum(NOTE_COLORS);
export const LayoutModeSchema = z.enum(LAYOUT_MODES);

export const NoteTextSchema = z.string().max(4000).describe('One concrete idea per note, usually 3–12 words. Separate paragraphs with a blank line ("\\n\\n"). Only **bold**, *italic* and [label](https://…) links are supported (escape a literal asterisk as \\*); no other Markdown is rendered.');

export const KindSchema = z
  .enum(ELEMENT_KINDS)
  .optional()
  .describe('Element kind. "note" (default): a sticky note. "decision": a note shaped as a diamond, for a question with several ways on. "text": a free-standing label, e.g. a heading. "line": a horizontal divider whose text is its label, e.g. a release line in a story map. A line without x and y goes below all content, spanning it. "box": a rectangle behind other elements whose text is its title, for grouping them. Give a box "around" to fit it to elements.');

export const SizeDescription = {
  width: 'Optional width in pixels. Notes and decisions 150-640 (default 220, decisions 240), text 80-1600 (default 260), lines 120-8000 (default: span the content), boxes 120-8000 (default 520).',
  height: 'Optional height in pixels. Notes 100-640 (default: fits the text, at least 160), text 32-480 (default: fits the text), boxes 80-8000 (default 340). Elements you add on top of others move down until they no longer overlap. Lines have a fixed height.',
};

export const AroundSchema = z.array(z.string().min(1).max(64)).max(200).optional()
  .describe('Boxes only: IDs of elements to draw the box around, including ones added in this call. Sets its position and size, so omit x, y, width and height.');

export const LayoutNoteInputSchema = z.object({
  id: z.string().min(1).max(64).optional().describe('Optional stable note ID to preserve across replacements'),
  kind: KindSchema,
  text: NoteTextSchema,
  color: NoteColorSchema.optional().describe('Sticky note color: yellow, coral, sky, mint, peach, lavender, or sand'),
  group: z.string().max(64).optional().describe('Group for clusters, columns or flow. For flow, give every step in the same journey the same group name. Add a heading note if the group needs a visible label.'),
  x: z.number().finite().optional().describe('Optional explicit X coordinate (used in freeform layout)'),
  y: z.number().finite().optional().describe('Optional explicit Y coordinate (used in freeform layout)'),
  width: z.number().finite().optional().describe(SizeDescription.width),
  height: z.number().finite().optional().describe(SizeDescription.height),
  around: AroundSchema,
});

export const connectorFields = {
  from: z.string().min(1).max(64).describe('ID of the element the arrow starts at'),
  to: z.string().min(1).max(64).describe('ID of the element the arrow points to'),
  label: z.string().max(CONNECTOR_LIMITS.label).optional().describe('Short label on the arrow, e.g. "Yes" or "No". An empty string removes it.'),
  route: z.enum(CONNECTOR_ROUTES).optional().describe('"straight" (default): one line. "elbow": horizontal and vertical stretches with right-angled turns, best for flowcharts.'),
  fromSide: z.enum([...CONNECTOR_SIDES, 'auto']).optional().describe('Side the arrow leaves from. Default "auto": the side facing the other element.'),
  toSide: z.enum([...CONNECTOR_SIDES, 'auto']).optional().describe('Side the arrow arrives at. Default "auto": the side facing the other element.'),
  fromAt: z.number().min(0).max(1).optional().describe('Place along fromSide, from 0 (left or top) to 1. Usually omit it: arrows sharing a side space themselves out. Needs fromSide.'),
  toAt: z.number().min(0).max(1).optional().describe('Place along toSide, from 0 (left or top) to 1. Usually omit it. Needs toSide.'),
};
export const ConnectorInputSchema = z.object({ id: z.string().min(1).max(64).optional(), ...connectorFields });
