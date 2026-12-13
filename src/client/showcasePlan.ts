import { layoutConstellation, type NoteColor, type StickyNote } from '@clanker-canvas/core';

// These are local suggestions. Only material from the source board is kept between visits.
const topics = [
  { title: 'Menu', color: 'yellow', match: /menu|cookie|brew|coffee|tea\b|pastry|drink|toast|latte|cake|snack/i,
    ideas: ['Honey toast at midnight', 'A flight of tiny lattes', 'Moon-shaped shortbread'] },
  { title: 'Space', color: 'mint', match: /seat|window|name|light|room|table|lamp|sofa|booth|decor/i,
    ideas: ['Reading lamps at every table', 'A booth for two', 'A ceiling full of stars'] },
  { title: 'Events', color: 'sky', match: /music|club|vinyl|song|sketch|event|game|show|poetry|jazz/i,
    ideas: ['Poetry by candlelight', 'Bring your own vinyl', 'Late-night chess league'] },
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
  const columns = [...buckets.entries()];
  const width = Math.max(220, ...notes.map(n => n.width));
  const height = Math.max(...notes.map(n => n.height));
  const gap = 22;
  const x0 = Math.min(...notes.map(n => n.x));
  const y0 = Math.min(...notes.map(n => n.y));
  const columnX = (col: number) => x0 + col * (width + 64);
  const slot = (col: number, row: number) => ({ x: columnX(col), y: y0 + row * (height + gap) });
  const groups = columns.map(([label, bucket], col) => {
    const header = (round: number) => layoutConstellation([{
      text: bucket.ideas.length ? `**${label}**\n\n${bucket.ideas[round % bucket.ideas.length]}` : `**${label}**`,
      color: bucket.color, width, height: 140, x: columnX(col), y: y0 - 168,
    }], 'freeform')[0];
    return { header, cards: bucket.cards, col };
  });
  // Fill slots in current reading order, then swap occupied slots to avoid piles.
  const targets = groups.flatMap(g => g.cards.map((card, row) => ({ card, ...slot(g.col, row) })));
  const slots = [...targets].sort((a, b) => a.y - b.y || a.x - b.x);
  const aligned = ordered.map((n, i) => ({ ...n, x: slots[i].x, y: slots[i].y }));
  const bounds = [...notes, ...aligned, ...groups.map(g => g.header(0))];
  return { groups, aligned, bounds, slot };
}

export function swapInto(notes: StickyNote[], id: string, target: { x: number; y: number }) {
  const from = notes.find(n => n.id === id)!;
  if (from.x === target.x && from.y === target.y) return notes;
  return notes.map(n => {
    if (n.id === id) return { ...n, x: target.x, y: target.y };
    if (n.x === target.x && n.y === target.y) return { ...n, x: from.x, y: from.y };
    return n;
  });
}
