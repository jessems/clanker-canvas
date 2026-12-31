import { withoutLinks } from './links.js';
import type { SpatialAnalysis, SpatialCluster, StickyNote } from './types.js';
import { elementKind, isCard } from './types.js';
import { boxContents, isBox } from './boxes.js';

/**
 * Edge-to-edge Euclidean distance between two axis-aligned rectangles.
 * Returns 0 when boxes overlap or touch.
 */
function boxGapDistance(a: StickyNote, b: StickyNote): number {
  const dx = Math.max(0, Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width)));
  const dy = Math.max(0, Math.max(a.y - (b.y + b.height), b.y - (a.y + a.height)));
  return Math.hypot(dx, dy);
}

function classifyRegion(
  centerX: number,
  centerY: number,
  globalMinX: number,
  globalMaxX: number,
  globalMinY: number,
  globalMaxY: number,
  clusterCount: number
): string {
  if (clusterCount <= 1) return 'center';

  const spanX = globalMaxX - globalMinX;
  const spanY = globalMaxY - globalMinY;

  let horiz = 'center';
  if (spanX > 120) {
    const nx = (centerX - globalMinX) / spanX;
    if (nx < 0.33) horiz = 'left';
    else if (nx > 0.67) horiz = 'right';
  }

  let vert = 'middle';
  if (spanY > 120) {
    const ny = (centerY - globalMinY) / spanY;
    if (ny < 0.33) vert = 'top';
    else if (ny > 0.67) vert = 'bottom';
  }

  if (vert === 'middle' && horiz === 'center') return 'center';
  if (vert === 'middle') return horiz;
  if (horiz === 'center') return vert;
  return `${vert}-${horiz}`;
}

function truncate(text: string, maxLen = 40): string {
  const clean = withoutLinks(text).replace(/\s+/g, ' ').trim();
  if (!clean) return '(empty)';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

/**
 * Detects spatial constellations/clusters among sticky notes via single-linkage
 * connected components on bounding-box gap distance.
 *
 * Default gap threshold of 110px groups notes positioned in neat rows/piles
 * (typically 16–80px apart) while keeping separate visual groups (typically
 * 160px+ apart) distinct.
 */
export function detectSpatialClusters(
  elements: StickyNote[],
  gapThreshold = 110
): SpatialAnalysis {
  // Only sticky notes form clusters. A wide release line or a heading would otherwise
  // bridge unrelated groups; they are listed separately in the summary.
  const notes = elements.filter(isCard);
  const markers = describeMarkers(elements);
  const analysis = clusterNotes(notes, gapThreshold);
  return markers ? { ...analysis, summary: `${analysis.summary}\n${markers}` } : analysis;
}

/** Text labels, lines and boxes, top to bottom, so an agent can relate notes to them by y. */
function describeMarkers(elements: StickyNote[]): string {
  const items = elements
    .filter((e) => !isCard(e))
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((e) => {
      if (isBox(e)) {
        const inside = boxContents(elements, new Set([e.id])).map((c) => `"${truncate(c.text)}"`);
        return `- Box "${truncate(e.text)}" at x ${Math.round(e.x)}–${Math.round(e.x + e.width)}, y ${Math.round(e.y)}–${Math.round(e.y + e.height)}, `
          + (inside.length ? `containing ${inside.join(', ')}` : 'empty');
      }
      const kind = elementKind(e) === 'line' ? 'Line' : 'Text label';
      const span = elementKind(e) === 'line' ? `, x ${Math.round(e.x)}–${Math.round(e.x + e.width)}` : `, x ${Math.round(e.x)}`;
      return `- ${kind} "${truncate(e.text)}" at y ${Math.round(e.y)}${span}`;
    });
  const heading = elements.some(isBox) ? 'Labels, lines and boxes' : 'Labels and lines';
  return items.length ? `${heading} (top to bottom):\n${items.join('\n')}` : '';
}

function clusterNotes(
  notes: StickyNote[],
  gapThreshold: number
): SpatialAnalysis {
  if (notes.length === 0) {
    return {
      clusters: [],
      summary: 'Board is empty (0 notes).',
    };
  }

  const n = notes.length;
  const parent = Array.from({ length: n }, (_, i) => i);

  function find(i: number): number {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }

  function union(a: number, b: number): void {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  }

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (boxGapDistance(notes[i], notes[j]) <= gapThreshold) {
        union(i, j);
      }
    }
  }

  const groups = new Map<number, StickyNote[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const list = groups.get(root);
    if (list) list.push(notes[i]);
    else groups.set(root, [notes[i]]);
  }

  let globalMinX = Infinity;
  let globalMaxX = -Infinity;
  let globalMinY = Infinity;
  let globalMaxY = -Infinity;

  for (const note of notes) {
    globalMinX = Math.min(globalMinX, note.x);
    globalMaxX = Math.max(globalMaxX, note.x + note.width);
    globalMinY = Math.min(globalMinY, note.y);
    globalMaxY = Math.max(globalMaxY, note.y + note.height);
  }

  const rawClusters = Array.from(groups.values()).map((memberNotes) => {
    // Reading order inside each cluster: top-to-bottom (row-ish), then left-to-right
    const sorted = [...memberNotes].sort((a, b) => {
      if (Math.abs(a.y - b.y) > 48) return a.y - b.y;
      return a.x - b.x;
    });

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const m of sorted) {
      minX = Math.min(minX, m.x);
      minY = Math.min(minY, m.y);
      maxX = Math.max(maxX, m.x + m.width);
      maxY = Math.max(maxY, m.y + m.height);
    }

    const centerX = Math.round((minX + maxX) / 2);
    const centerY = Math.round((minY + maxY) / 2);

    return {
      sorted,
      bounds: {
        minX: Math.round(minX),
        minY: Math.round(minY),
        maxX: Math.round(maxX),
        maxY: Math.round(maxY),
        centerX,
        centerY,
      },
    };
  });

  // Sort clusters in reading order across the canvas (top-to-bottom bands, then left-to-right)
  rawClusters.sort((a, b) => {
    if (Math.abs(a.bounds.minY - b.bounds.minY) > 140) {
      return a.bounds.minY - b.bounds.minY;
    }
    return a.bounds.minX - b.bounds.minX;
  });

  const clusters: SpatialCluster[] = rawClusters.map((raw, idx) => {
    const region = classifyRegion(
      raw.bounds.centerX,
      raw.bounds.centerY,
      globalMinX,
      globalMaxX,
      globalMinY,
      globalMaxY,
      rawClusters.length
    );

    const id = `cluster-${idx + 1}`;
    const kind = raw.sorted.length === 1 ? 'Solo note' : `Cluster ${idx + 1}`;
    const label = `${kind} (${region})`;

    return {
      id,
      label,
      region,
      size: raw.sorted.length,
      bounds: raw.bounds,
      noteIds: raw.sorted.map((m) => m.id),
      notes: raw.sorted.map((m) => ({
        id: m.id,
        text: m.text,
        color: m.color,
        x: Math.round(m.x),
        y: Math.round(m.y),
        width: Math.round(m.width),
        height: Math.round(m.height),
      })),
    };
  });

  const lines = clusters.map((c) => {
    const items = c.notes.map((n) => `"${truncate(n.text)}" [${n.color}]`).join(', ');
    return `- ${c.label} (${c.size} note${c.size === 1 ? '' : 's'}): ${items}`;
  });

  const summary =
    `Detected ${clusters.length} spatial group${clusters.length === 1 ? '' : 's'} across ${notes.length} note${notes.length === 1 ? '' : 's'}:\n` +
    lines.join('\n');

  return { clusters, summary };
}
