import diagram from './diagram.gif';
import diagramStill from './diagram.webp';
import notices from './notices.gif';
import noticesStill from './notices.webp';
import themes from './themes.gif';
import themesStill from './themes.webp';
import undo from './undo.gif';
import undoStill from './undo.webp';
import walkthrough from './walkthrough.gif';
import walkthroughStill from './walkthrough.webp';

export interface Feature {
  title: string;
  body: string;
  /** Recorded by scripts/feature-clips.mjs. */
  clip: string;
  /** Shown instead of the clip to people who prefer reduced motion. */
  still: string;
  alt: string;
}

export const FEATURES: Feature[] = [
  {
    title: 'Ask for a diagram, then fix it yourself',
    body: 'Your agent lays out flows, journeys and decisions with real notes and arrows. You can move and edit every piece, and so can it.',
    clip: diagram, still: diagramStill,
    alt: 'Asked to map a checkout, an agent adds a cart, a sign-in decision, a guest step and payment, joined by arrows.',
  },
  {
    title: 'It notices what you change',
    body: 'Move a note, cut an idea or reword one. Your agent reads your edits with your next message, so you don’t have to explain them.',
    clip: notices, still: noticesStill,
    alt: 'A person drags gift cards from Now to Later. The agent mentions the move and adds a new idea in the free spot.',
  },
  {
    title: 'Undo anything it does',
    body: 'Press ⌘Z or Ctrl+Z, or tap Undo, to take back an agent’s edit in one step. And it can’t replace your board while you have changes it hasn’t read.',
    clip: undo, still: undoStill,
    alt: 'An agent tidies a board by deleting half of the notes. One press of Command Z brings them all back.',
  },
  {
    title: 'Sort the mess together',
    body: 'Turn a wall of notes into themes, or let your agent guide you through a retrospective, a card sort or a story map, one question at a time.',
    clip: themes, still: themesStill,
    alt: 'Nine scattered interview notes slide into three columns named Speed, Price and Delivery.',
  },
  {
    title: 'Share a tour, not a wall of notes',
    body: 'Ask for a walkthrough and send the link. It flies through the board stop by stop, with captions people can read along.',
    clip: walkthrough, still: walkthroughStill,
    alt: 'A walkthrough zooms to the problem, lights up its caption word by word, then moves on to the fix.',
  },
];

export const ALSO = [
  'Export to PNG or PDF',
  'Story map template',
  'Works with Claude Code, Cursor and other MCP clients',
  'No sign-up, just a link',
];
