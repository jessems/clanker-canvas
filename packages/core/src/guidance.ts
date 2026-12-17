import { countOverlaps } from './layout.js';
import type { BoardDiff, BoardState, SpatialAnalysis } from './types.js';

/** Observations only. Never change the board or infer a participant's intent. */
export function boardGuidance(board: BoardState, spatial: SpatialAnalysis, diff?: BoardDiff): string[] {
  const hints: string[] = [];
  const moved = diff?.updated.filter(entry => entry.changes.moved).length;
  if (moved) {
    const groups = spatial.clusters.length;
    hints.push(`${moved} note${moved === 1 ? '' : 's'} moved. ${groups} spatial group${groups === 1 ? '' : 's'} now. Preserve positions and ask about the move before inferring a theme.`);
  }

  const verbose = board.notes.filter(note => (note.text.match(/\S+/g)?.length ?? 0) > 30).length;
  if (verbose) {
    hints.push(`${verbose === 1 ? '1 note exceeds' : verbose + ' notes exceed'} 30 words. Consider splitting new ideas. Ask before rewriting participant text.`);
  }

  // Compare total note area to the group's footprint. Stacking can push the ratio above 1.
  const crowded = spatial.clusters.some(({ size, bounds, notes }) => {
    if (size < 6) return false;
    const footprint = (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY);
    const area = notes.reduce((sum, note) => sum + note.width * note.height, 0);
    return area > 0.85 * footprint;
  });
  if (crowded) {
    hints.push('Some notes are tightly packed. Leave space for additions and check before spreading out a group.');
  }
  const overlapping = countOverlaps(board.notes);
  if (overlapping) {
    hints.push(`${overlapping === 1 ? '1 pair of elements overlaps' : overlapping + ' pairs of elements overlap'}, so some text is hidden. Ask before moving people's notes apart.`);
  }
  return hints;
}
