import { layoutConstellation, type NoteColor, type StickyNote } from '@clanker-canvas/core';

// These are local suggestions. Only material from the source board is kept between visits.
const topics = [
  { title: 'Menu', color: 'yellow', match: /menu|cookie|brew|coffee|tea\b|pastry|drink|toast|latte|cake|snack/i,
    ideas: ['Honey toast at midnight', 'A flight of tiny lattes', 'Moon-shaped shortbread', 'Espresso floats', 'Last call for waffles'] },
  { title: 'Space', color: 'mint', match: /seat|window|name|light|room|table|lamp|sofa|booth|decor/i,
    ideas: ['Reading lamps at every table', 'A booth for two', 'A ceiling full of stars', 'Plants in the windows', 'A tiny lending library'] },
  { title: 'Events', color: 'sky', match: /music|club|vinyl|song|sketch|event|game|show|poetry|jazz/i,
    ideas: ['Poetry by candlelight', 'Bring your own vinyl', 'Late-night chess league', 'Zine swap at midnight', 'Open mic in the dark'] },
] as const;

export function planShowcase(title: string, notes: StickyNote[]) {
  if (notes.length < 2 || notes.length > 12) return;
  const cafe = /caf[eé]|coffee/i.test(title);
  const buckets = new Map<string, { color: NoteColor; ideas: readonly string[]; cards: StickyNote[] }>();
  const ordered = [...notes].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const note of ordered) {
    const topic = cafe && topics.find(t => t.match.test(note.text));
    const label = topic ? topic.title : cafe ? 'More ideas' :
      ['yellow', 'peach', 'coral'].includes(note.color) ? 'Warm colors' :
      ['mint', 'sky'].includes(note.color) ? 'Cool colors' : 'Other colors';
    const bucket = buckets.get(label) ?? {
      color: topic ? topic.color : note.color, ideas: topic ? topic.ideas : [], cards: [] as StickyNote[],
    };
    bucket.cards.push(note);
    buckets.set(label, bucket);
  }

  const width = Math.max(220, ...notes.map(n => n.width));
  const height = Math.max(160, ...notes.map(n => n.height));
  const x0 = Math.min(...notes.map(n => n.x));
  const y0 = Math.min(...notes.map(n => n.y));
  const jobs: Job[] = [];
  for (const [col, [label, group]] of [...buckets].entries()) {
    const count = group.ideas.length ? 2 : 1;
    const total = group.cards.length + count;
    // Stagger each nest of cards. Allow the edges to overlap and leave a few outliers.
    const place = (index: number, scatter = true) => {
      const right = index % 2;
      const loose = index === total - 1;
      return {
        x: Math.round(x0 + (col - (buckets.size - 1) / 2) * width * 1.84
          + width * (1.15 + right * .83) + (scatter ? jitter(loose ? 56 : 30) : 0)),
        y: Math.round(y0 + height * (Math.floor(index / 2) + right * .46 + (col % 2 ? -.25 : .15))
          + (scatter ? jitter(loose ? 42 : 22) : 0)),
      };
    };
    for (let i = 0; i < total; i++) {
      const card = group.cards[i];
      const create = (round: number) => layoutConstellation([{
        text: group.ideas.length ? group.ideas[(round * count + i - group.cards.length) % group.ideas.length] : label,
        color: i % 2 ? group.color : 'lavender', width: 188, height: 124,
      }], 'freeform')[0];
      jobs.push({ card, create, place: (round, scatter) => place((i + round) % total, scatter) });
    }
  }
  // Keep the camera fixed while local notes appear and trade places.
  const bounds = [...notes, ...jobs.map(job => ({ ...notes[0], ...job.place(0, false), width, height }))];
  return { jobs, bounds };
}

interface Job {
  card?: StickyNote;
  create: (round: number) => StickyNote;
  place: (round: number, scatter?: boolean) => { x: number; y: number };
}

function jitter(radius: number) {
  return (Math.random() * 2 - 1) * radius;
}

export const agents = ['#6941d7', '#047857', '#dd4b16', '#1470d4', '#b12e78', '#957311', '#008ba2', '#c63131'];

export type Pointer = { x: number; y: number };

// A queue lets one cursor pick up a card while several others are still carrying theirs.
export function* swarm(jobs: Job[], source: StickyNote[]): Generator<{
  pointers: Pointer[]; notes: StickyNote[] | undefined; delay: number;
}, never> {
  const cards = jobs.map(job => job.card);
  const pending = new Map<number, { agent: number; index: number; target: StickyNote }>();
  const pointers: Pointer[] = agents.map((_, i) => {
    const note = source[i % source.length];
    return { x: note.x + note.width / 2 + jitter(110), y: note.y + note.height / 2 + jitter(90) };
  });
  let tick = 0;
  for (let round = 0; ; round++) {
    const order = jobs.map((_, index) => index);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    while (order.length || pending.size) {
      const agent = tick % agents.length;
      const delivery = pending.get(tick);
      if (delivery) {
        const { index, target } = delivery;
        cards[index] = target;
        pointers[delivery.agent] = grip(target);
        pending.delete(tick);
      }
      const index = order.pop();
      if (index !== undefined) {
        const job = jobs[index];
        const target = { ...(job.card ?? job.create(round)), ...job.place(round) };
        pointers[agent] = cards[index] ? grip(cards[index]) : grip(target);
        pending.set(tick + 3, { agent, index, target });
      }
      tick++;
      yield {
        pointers: [...pointers],
        notes: delivery ? cards.filter((n): n is StickyNote => !!n) : undefined,
        delay: !order.length && !pending.size ? 850 + Math.random() * 1100 : 112 + Math.random() * 55,
      };
    }
  }
}

function grip(note: StickyNote) {
  return { x: note.x + note.width * .68, y: note.y + note.height * .76 };
}
