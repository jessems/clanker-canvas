import type { LayoutNoteInput, NoteColor } from './types.js';

export interface BoardTemplate {
  id: string;
  name: string;
  description: string;
  /** Board title for a new board started from this template. */
  title: string;
  /** Elements with explicit coordinates, laid out with the freeform mode. */
  elements: LayoutNoteInput[];
}

// Story map geometry: a label column on the left, then one column per step.
const COL = 200;
const GAP = 24;
const FIRST_COL_X = 240;
const NOTE_H = 110;
const ROW_GAP = 16;
const colX = (i: number) => FIRST_COL_X + i * (COL + GAP);

const storyMapActivities: { name: string; steps: { name: string; releases: string[][] }[] }[] = [
  {
    name: 'Find groceries',
    steps: [
      { name: 'Search products', releases: [['Search by product name'], ['Filter by dietary needs'], ['Voice search']] },
      { name: 'Browse categories', releases: [['Browse aisles by category'], ['See weekly offers'], ['Personal recommendations']] },
    ],
  },
  {
    name: 'Fill the basket',
    steps: [
      { name: 'Add to basket', releases: [['Add item from search results', 'See running basket total'], ['Reorder a past basket'], []] },
      { name: 'Adjust basket', releases: [['Change quantity or remove item'], ['Choose substitutes for sold-out items'], []] },
    ],
  },
  {
    name: 'Check out',
    steps: [
      { name: 'Choose delivery slot', releases: [['Pick a next-day slot'], ['Reserve a slot a week ahead'], ['Green delivery slots']] },
      { name: 'Pay', releases: [['Pay by card'], ['Save card for next time', 'Apple Pay and Google Pay'], []] },
    ],
  },
  {
    name: 'Get the delivery',
    steps: [
      { name: 'Track order', releases: [['Order confirmation email'], ['Live driver tracking'], ['Text message on arrival']] },
      { name: 'Report a problem', releases: [['Contact support form'], ['Refund missing items in the app'], []] },
    ],
  },
];

const releaseNames = ['Release 1 · MVP', 'Release 2', 'Later'];

function buildStoryMap(): LayoutNoteInput[] {
  const steps = storyMapActivities.flatMap((a) => a.steps);
  const lastX = colX(steps.length - 1) + COL;
  const out: LayoutNoteInput[] = [
    { kind: 'text', text: 'Grocery delivery app', x: 0, y: 0, width: 600, color: 'sand' },
    { kind: 'text', text: 'Activities', x: 0, y: 112, width: 200, color: 'sand' },
    { kind: 'text', text: 'Steps', x: 0, y: 252, width: 200, color: 'sand' },
  ];
  const note = (text: string, x: number, y: number, color: NoteColor): LayoutNoteInput => ({
    text, x, y, width: COL, height: NOTE_H, color,
  });

  let col = 0;
  for (const activity of storyMapActivities) {
    out.push(note(activity.name, colX(col), 80, 'coral'));
    col += activity.steps.length;
  }
  steps.forEach((step, i) => out.push(note(step.name, colX(i), 220, 'sky')));

  // Each release slice gets a line, then as many rows as its fullest column.
  let y = 370;
  releaseNames.forEach((name, r) => {
    out.push({ kind: 'line', text: name, x: 0, y, width: lastX, color: 'sand' });
    y += 50;
    const rows = Math.max(1, ...steps.map((s) => s.releases[r].length));
    steps.forEach((step, i) => {
      step.releases[r].forEach((story, row) => {
        out.push(note(story, colX(i), y + row * (NOTE_H + ROW_GAP), 'yellow'));
      });
    });
    y += rows * (NOTE_H + ROW_GAP) + 20;
  });
  return out;
}

export const BOARD_TEMPLATES: readonly BoardTemplate[] = [
  {
    id: 'story-map',
    name: 'User story map',
    description:
      'Activities and steps across the top, user stories below, sliced into releases. Starts with a sample grocery app to replace with your own.',
    title: 'User story map',
    elements: buildStoryMap(),
  },
];

export const TEMPLATE_IDS = BOARD_TEMPLATES.map((t) => t.id);

export function findTemplate(id: string | undefined): BoardTemplate | undefined {
  return id ? BOARD_TEMPLATES.find((t) => t.id === id) : undefined;
}
