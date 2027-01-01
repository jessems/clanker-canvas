import { connectorGeometry, connectorPlaces, type BoardState, type Rect } from '@clanker-canvas/core';

const MARGIN = 48;
/** Half the widest arrow label. */
const LABEL_REACH = 110;

/** The area an export covers: every element and arrow, with a margin. */
export function exportBounds({ notes, connectors = [] }: Pick<BoardState, 'notes' | 'connectors'>): Rect {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const places = connectorPlaces(notes, connectors);
  const corners = notes.flatMap((n) => [{ x: n.x, y: n.y }, { x: n.x + n.width, y: n.y + n.height }]);
  const turns = connectors.flatMap((c) => {
    const [from, to] = [byId.get(c.from), byId.get(c.to)];
    if (!from || !to) return [];
    const { points, label } = connectorGeometry(from, to, c, places.get(c.id));
    return c.label ? [...points, { x: label.x - LABEL_REACH, y: label.y }, { x: label.x + LABEL_REACH, y: label.y }] : points;
  });
  const points = [...corners, ...turns];
  const x = Math.floor(Math.min(...points.map((p) => p.x)) - MARGIN);
  const y = Math.floor(Math.min(...points.map((p) => p.y)) - MARGIN);
  return {
    x, y,
    width: Math.ceil(Math.max(...points.map((p) => p.x)) + MARGIN - x),
    height: Math.ceil(Math.max(...points.map((p) => p.y)) + MARGIN - y),
  };
}

const MAX_SCALE = 3;
const MAX_SIDE = 16000;

/** As sharp as the browser can draw. Phones refuse canvases over about 16 million pixels. */
export function exportScale({ width, height }: Pick<Rect, 'width' | 'height'>, maxPixels: number): number {
  return Math.min(MAX_SCALE, Math.sqrt(maxPixels / (width * height)), MAX_SIDE / width, MAX_SIDE / height);
}
