import { z } from 'zod';
import { defineTool } from '../tool.js';
import { changesReply, fullBoardReply } from '../replies.js';

export const getBoard = defineTool({
  name: 'get_board',
  title: 'Get Board Changes',
  description: 'Read at the start of every turn. Use view "full" when opening a board, then read changes. Check edits, moves and deletions before responding. Spatial groups and guidance are tentative.',
  input: {
    view: z
      .enum(['changes', 'full'])
      .optional()
      .default('changes')
      .describe('"changes" (default): only what changed since your last read. "full": every note with text and coordinates, plus the changes.'),
  },
  async run(session, { view }) {
    const reading = await session.read();
    return view === 'full' || reading.firstRead ? fullBoardReply(session, reading) : changesReply(session, reading);
  },
});
