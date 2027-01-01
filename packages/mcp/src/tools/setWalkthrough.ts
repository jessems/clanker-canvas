import { z } from 'zod';
import { WALKTHROUGH_LIMITS } from '@clanker-canvas/core';
import { walkthroughReply } from '../replies.js';
import { defineTool } from '../tool.js';

export const setWalkthrough = defineTool({
  name: 'set_walkthrough',
  title: 'Set Board Walkthrough',
  description: 'Create or replace the board\'s walkthrough: a narrated tour people play on the board. Each step zooms to its focus elements and shows its narration word by word. Plan it like a short talk: an intro, then one step per section in a sensible order, ending with the takeaway. Write narration to the viewer and keep each step short. Lay out the board first, then read it with view "full" for element IDs. Replaces any existing walkthrough.',
  input: {
    title: z.string().max(WALKTHROUGH_LIMITS.title).optional().describe('Walkthrough title for the intro card. Defaults to the board title.'),
    intro: z.string().max(WALKTHROUGH_LIMITS.intro).optional().describe('One or two sentences introducing the tour, shown before the first step.'),
    steps: z
      .array(z.object({
        text: z.string().max(WALKTHROUGH_LIMITS.text).describe('Narration for this stop, addressed to the viewer: one to three short sentences, about 15–40 words.'),
        focus: z.array(z.string().min(1)).max(WALKTHROUGH_LIMITS.focus).optional()
          .describe('IDs of the elements to frame and spotlight (from get_board view "full"). Omit to show the whole board.'),
      }))
      .max(WALKTHROUGH_LIMITS.steps)
      .optional()
      .describe('Stops in viewing order. Required unless remove is true.'),
    remove: z.boolean().optional().describe('Delete the walkthrough instead of replacing it.'),
  },
  async run(session, { title, intro, steps, remove }) {
    if (!remove && !steps?.length) throw new Error('Give at least one step, or remove: true to delete the walkthrough.');
    return walkthroughReply(session, await session.setWalkthrough(remove ? null : { title, intro, steps: steps! }));
  },
});
