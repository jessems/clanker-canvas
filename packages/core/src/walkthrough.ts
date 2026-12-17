import type { StickyNote, Walkthrough } from './types.js';

export const WALKTHROUGH_LIMITS = { steps: 40, title: 120, intro: 600, text: 600, focus: 60 } as const;

export interface WalkthroughInput {
  title?: string;
  intro?: string;
  steps: Array<{ id?: string; text: string; focus?: string[] }>;
}

/**
 * Validate a walkthrough against the board it lives on. Unknown element IDs are dropped
 * with a warning rather than rejected, so a tour survives a deleted note. Throws when the
 * walkthrough is unusable (no steps, empty narration, too long).
 */
export function normalizeWalkthrough(
  input: WalkthroughInput,
  notes: readonly StickyNote[],
  now = Date.now()
): { walkthrough: Walkthrough; warnings: string[] } {
  const L = WALKTHROUGH_LIMITS;
  const warnings: string[] = [];
  const known = new Set(notes.map((n) => n.id));
  if (!input.steps?.length) throw new Error('A walkthrough needs at least one step.');
  if (input.steps.length > L.steps) throw new Error(`A walkthrough can have at most ${L.steps} steps.`);
  const title = (input.title ?? '').trim();
  const intro = (input.intro ?? '').trim();
  if (title.length > L.title) throw new Error(`The title can be at most ${L.title} characters.`);
  if (intro.length > L.intro) throw new Error(`The intro can be at most ${L.intro} characters.`);
  const ids = new Set<string>();
  const steps = input.steps.map((step, i) => {
    const text = step.text?.trim() ?? '';
    if (!text) throw new Error(`Step ${i + 1} has no narration.`);
    if (text.length > L.text) throw new Error(`Step ${i + 1} narration can be at most ${L.text} characters.`);
    const focus = [...new Set(step.focus ?? [])].slice(0, L.focus);
    const missing = focus.filter((id) => !known.has(id));
    if (missing.length) warnings.push(`Step ${i + 1}: unknown element ID${missing.length > 1 ? 's' : ''} ${missing.join(', ')} dropped.`);
    let id = step.id?.trim() || `step-${i + 1}`;
    while (ids.has(id)) id += '-' + (i + 1);
    ids.add(id);
    return { id, text, focus: focus.filter((f) => known.has(f)) };
  });
  return { walkthrough: { title, intro, steps, updatedAt: now }, warnings };
}

/** The elements a step frames: its focus, or the whole board when none remain. */
export function stepFocus(focus: readonly string[], notes: readonly StickyNote[]): StickyNote[] {
  const wanted = new Set(focus);
  const found = notes.filter((n) => wanted.has(n.id));
  return found.length ? found : [...notes];
}

export interface NarrationWord {
  word: string;
  /** Milliseconds from the start of the narration when the word lights up. */
  at: number;
  /** Index of the sentence the word belongs to. */
  sentence: number;
}

/**
 * Word timings for karaoke-style captions, at a comfortable reading pace with pauses after
 * punctuation. `duration` includes a short hold after the last word.
 */
export function narrationTimeline(text: string, wordsPerMinute = 190): { words: NarrationWord[]; duration: number } {
  const perWord = 60000 / wordsPerMinute;
  const words: NarrationWord[] = [];
  let at = 0;
  let sentence = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    words.push({ word, at, sentence });
    // Longer words take a little longer to read.
    at += perWord * Math.min(1.6, Math.max(0.8, word.length / 6));
    if (/[.!?…]["'”’)]*$/.test(word)) { at += 420; sentence++; }
    else if (/[,;:—–]["'”’)]*$/.test(word)) at += 180;
  }
  return { words, duration: Math.round(at + 1100) };
}

/** Rough playing time of a whole walkthrough, for the intro card. */
export function walkthroughDuration(walkthrough: Walkthrough, cameraMs = 900): number {
  const parts = [walkthrough.intro, ...walkthrough.steps.map((s) => s.text)];
  return parts.reduce((sum, text) => sum + (text ? narrationTimeline(text).duration : 0), 0)
    + walkthrough.steps.length * cameraMs;
}
