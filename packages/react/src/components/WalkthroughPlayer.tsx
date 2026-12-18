import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, X } from 'lucide-react';
import { narrationTimeline, walkthroughDuration, type Walkthrough } from '@clanker-canvas/core';
import type { CameraFocus, FocusInsets } from './Whiteboard.js';

/** Narration starts this long after a step begins, while the camera is still landing. */
const LEAD_MS = 650;
const FLIGHT_MS = 900;
/** How long the intro card waits after its narration before the tour starts by itself. */
const INTRO_HOLD_MS = 1600;
const TITLE_ONLY_INTRO_MS = 2600;

type Phase = 'intro' | 'step' | 'end';

export interface WalkthroughPlayer {
  walkthrough: Walkthrough | undefined;
  active: boolean;
  phase: Phase;
  index: number;
  paused: boolean;
  /** Milliseconds into the current narration. Negative while the camera is moving. */
  elapsed: number;
  /** Pass to `<Whiteboard focus>`. */
  focus: CameraFocus | null;
  /** Pass to `<Whiteboard spotlightIds>`. Undefined until a walkthrough has played. */
  spotlight: ReadonlySet<string> | null | undefined;
  start: () => void;
  next: () => void;
  previous: () => void;
  togglePause: () => void;
  exit: () => void;
  /** The overlay reports the screen space its panels cover, so the camera frames around them. */
  setInsets: (insets: FocusInsets) => void;
}

/** Plays a walkthrough: an intro, then each step's camera flight and narration, then an end card. */
export function useWalkthroughPlayer(
  walkthrough: Walkthrough | undefined,
  options: { autoStart?: boolean; onExit?: () => void } = {}
): WalkthroughPlayer {
  const [active, setActive] = useState(false);
  const [everPlayed, setEverPlayed] = useState(false);
  const [phase, setPhase] = useState<Phase>('intro');
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [focusSeq, setFocusSeq] = useState(0);
  const insetsRef = useRef<FocusInsets>({});
  const onExitRef = useRef(options.onExit);
  onExitRef.current = options.onExit;

  const steps = walkthrough?.steps ?? [];
  const step = phase === 'step' ? steps[Math.min(index, steps.length - 1)] : undefined;
  const text = phase === 'intro' ? walkthrough?.intro ?? '' : step?.text ?? '';
  const timeline = useMemo(() => narrationTimeline(text), [text]);
  const phaseLength = phase === 'intro'
    ? (text ? timeline.duration + INTRO_HOLD_MS : TITLE_ONLY_INTRO_MS)
    : timeline.duration;

  const start = useCallback(() => {
    if (!walkthrough?.steps.length) return;
    setActive(true);
    setEverPlayed(true);
    setPhase('intro');
    setIndex(0);
    setPaused(false);
    setElapsed(0);
    setFocusSeq((s) => s + 1);
  }, [walkthrough]);

  const goTo = useCallback((i: number) => {
    setPhase('step');
    setIndex(i);
    setElapsed(-LEAD_MS);
    setFocusSeq((s) => s + 1);
  }, []);

  const next = useCallback(() => {
    if (phase === 'intro') goTo(0);
    else if (phase === 'step' && index + 1 < steps.length) goTo(index + 1);
    else if (phase === 'step') {
      setPhase('end');
      setFocusSeq((s) => s + 1);
    }
  }, [phase, index, steps.length, goTo]);

  const previous = useCallback(() => {
    if (phase === 'end') goTo(steps.length - 1);
    else if (phase === 'step' && index > 0) goTo(index - 1);
    else if (phase === 'step') goTo(0);
    else setElapsed(0);
  }, [phase, index, steps.length, goTo]);

  const exit = useCallback(() => {
    setActive(false);
    setPaused(false);
    onExitRef.current?.();
  }, []);

  const togglePause = useCallback(() => setPaused((p) => !p), []);

  // Start by itself when opened from a walkthrough link, once the board has loaded.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (options.autoStart && walkthrough?.steps.length && !autoStarted.current) {
      autoStarted.current = true;
      start();
    }
  }, [options.autoStart, walkthrough, start]);

  // An agent can remove the walkthrough while it plays.
  useEffect(() => {
    if (active && !walkthrough?.steps.length) exit();
  }, [active, walkthrough, exit]);

  // The clock: runs while playing, frozen while paused and on the end card.
  useEffect(() => {
    if (!active || paused || phase === 'end') return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      // Take the delta now: React may run the updater later, after last has moved on.
      const delta = now - last;
      last = now;
      setElapsed((e) => e + delta);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [active, paused, phase, index]);

  useEffect(() => {
    if (active && phase !== 'end' && elapsed >= phaseLength) next();
  }, [active, phase, elapsed, phaseLength, next]);

  const stepFocusIds = step?.focus;
  const focus = useMemo<CameraFocus | null>(() => {
    if (!active) return null;
    return { key: focusSeq, ids: stepFocusIds ?? [], insets: insetsRef.current, duration: FLIGHT_MS };
    // A new sequence number is the only thing that moves the camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, focusSeq]);

  const spotlight = useMemo(() => {
    if (!everPlayed) return undefined;
    return active && stepFocusIds?.length ? new Set(stepFocusIds) : null;
  }, [everPlayed, active, stepFocusIds]);

  const setInsets = useCallback((insets: FocusInsets) => {
    insetsRef.current = insets;
  }, []);

  return {
    walkthrough, active, phase, index, paused, elapsed, focus, spotlight,
    start, next, previous, togglePause, exit, setInsets,
  };
}

/** Karaoke captions: the sentence being read, spoken words solid, the current word lit. */
function Caption({ text, elapsed, className }: { text: string; elapsed: number; className: string }) {
  const { words } = useMemo(() => narrationTimeline(text), [text]);
  const spoken = words.filter((w) => w.at <= elapsed).length;
  const current = Math.max(0, spoken - 1);
  const sentence = words[current]?.sentence ?? 0;
  return (
    <p className={className} aria-hidden>
      {words.map((w, i) => w.sentence !== sentence ? null : (
        <React.Fragment key={i}>
          <span
            className={[
              'rounded-md transition-[opacity,background-color,color] duration-200',
              i < spoken ? 'opacity-100' : 'opacity-25',
              i === current && spoken > 0 ? 'bg-amber-300 text-[#1f1d1a] shadow-[0_0_0_3px_rgb(252_211_77)]' : '',
            ].join(' ')}
          >
            {w.word}
          </span>{' '}
        </React.Fragment>
      ))}
    </p>
  );
}

function ControlButton({ label, onClick, children, primary }: {
  label: string; onClick: () => void; children: React.ReactNode; primary?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      className={[
        'flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition active:scale-95',
        primary
          ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] hover:bg-[var(--accent-primary-hover)]'
          : 'text-[var(--ink-primary)] hover:bg-black/5 dark:hover:bg-white/10',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

const minutes = (ms: number) => {
  const m = Math.round(ms / 60000);
  return m < 1 ? 'under a minute' : `about ${m} min`;
};

/**
 * The walkthrough's screen: an intro card, then captions with controls, then an end card.
 * Phones get a full-width bottom sheet with large captions; desktops a centered panel.
 * While it plays, taps on the board pause and swipes change step, so viewers can't edit
 * the board by accident.
 */
export function WalkthroughOverlay({ player, boardTitle, darkMode = false }: {
  player: WalkthroughPlayer; boardTitle?: string; darkMode?: boolean;
}) {
  const { walkthrough, active, phase, index, paused, elapsed } = player;
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const { setInsets, next, previous, togglePause, exit } = player;

  // Keep the camera clear of the panels: measure them whenever they change size.
  useEffect(() => {
    if (!active) return;
    const measure = () => {
      const h = window.innerHeight;
      const top = topRef.current?.getBoundingClientRect().bottom ?? 0;
      const bottom = bottomRef.current ? h - bottomRef.current.getBoundingClientRect().top : 0;
      const side = window.innerWidth < 640 ? 16 : 72;
      setInsets({ top: top + 16, bottom: bottom + 16, left: side, right: side });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    for (const el of [topRef.current, bottomRef.current]) if (el) observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [active, phase, setInsets]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"]')) return;
      if (e.key === 'Escape') exit();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') previous();
      else if (e.key === ' ' || e.key === 'k') togglePause();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, exit, next, previous, togglePause]);

  // Story-style gestures on the board: tap to pause, swipe to change step.
  const swipe = useRef<{ x: number; y: number } | null>(null);

  if (!active || !walkthrough) return null;
  const steps = walkthrough.steps;
  const step = steps[Math.min(index, steps.length - 1)];
  const title = walkthrough.title || boardTitle || 'Walkthrough';
  const timeline = phase === 'step' ? narrationTimeline(step.text) : null;
  const progress = (i: number) => phase === 'end' || (phase === 'step' && i < index) ? 1
    : phase === 'step' && i === index && timeline ? Math.max(0, Math.min(1, elapsed / timeline.duration)) : 0;

  return (
    // Its own canvas root: the package's styles are scoped to one, and the overlay is usually
    // rendered beside the <Whiteboard> rather than inside it.
    <div
      className={['clanker-canvas-root', darkMode && 'dark'].filter(Boolean).join(' ')}
      style={{ position: 'absolute', inset: 0, zIndex: 50, pointerEvents: 'none', width: 'auto', height: 'auto' }}
      role="dialog"
      aria-label={`Walkthrough: ${title}`}
    >
      {/* Full-screen gesture layer while playing; the board stays visible underneath. */}
      {phase !== 'end' && (
        <div
          className="pointer-events-auto absolute inset-0"
          style={{ touchAction: 'none' }}
          onPointerDown={(e) => { swipe.current = { x: e.clientX, y: e.clientY }; }}
          onPointerUp={(e) => {
            const s = swipe.current;
            swipe.current = null;
            if (!s) return;
            const dx = e.clientX - s.x;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - s.y)) {
              if (dx < 0) next(); else previous();
            } else if (Math.hypot(dx, e.clientY - s.y) < 10) togglePause();
          }}
        />
      )}

      {/* Screen readers get each stop's whole narration at once. */}
      <p className="sr-only" aria-live="polite">
        {phase === 'intro' ? `${title}. ${walkthrough.intro}` : phase === 'step' ? `Step ${index + 1} of ${steps.length}. ${step.text}` : 'End of the walkthrough.'}
      </p>

      {/* Top: title, story-style progress segments, close */}
      <div
        ref={topRef}
        className="pointer-events-auto absolute top-[max(0.5rem,env(safe-area-inset-top))] right-2 left-2 sm:top-4 sm:right-auto sm:left-1/2 sm:w-[min(640px,calc(100vw-2rem))] sm:-translate-x-1/2"
      >
        <div className="studio-panel flex items-center gap-2 rounded-2xl py-1.5 pr-1.5 pl-3.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-semibold tracking-wide text-[var(--ink-secondary)] uppercase">
              Walkthrough · {title}
            </p>
            <div className="mt-1.5 flex gap-1" aria-hidden>
              {steps.map((s, i) => (
                <span key={s.id} className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--ink-primary)]/15">
                  <span
                    className="block h-full rounded-full bg-[var(--ink-primary)]"
                    style={{ width: `${progress(i) * 100}%` }}
                  />
                </span>
              ))}
            </div>
          </div>
          <ControlButton label="Close walkthrough (Esc)" onClick={exit}>
            <X className="h-5 w-5" />
          </ControlButton>
        </div>
      </div>

      {/* Bottom: intro card, captions or end card */}
      <div
        ref={bottomRef}
        className="pointer-events-auto absolute right-0 bottom-0 left-0 sm:right-auto sm:bottom-6 sm:left-1/2 sm:w-[min(760px,calc(100vw-3rem))] sm:-translate-x-1/2"
      >
        <div className="studio-panel rounded-t-3xl px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-3xl sm:px-7 sm:pt-5 sm:pb-5">
          {phase === 'intro' && (
            <>
              <p className="text-[12px] font-semibold tracking-wide text-[var(--ink-secondary)] uppercase">
                {steps.length} stops · {minutes(walkthroughDuration(walkthrough))}
              </p>
              <h2 className="font-display mt-1 text-[26px] leading-tight font-bold text-[var(--ink-primary)] sm:text-[32px]">
                {title}
              </h2>
              {walkthrough.intro && (
                <Caption
                  text={walkthrough.intro}
                  elapsed={elapsed}
                  className="font-display mt-2 text-[18px] leading-snug font-semibold text-[var(--ink-primary)] sm:text-[21px]"
                />
              )}
              <div className="mt-4 flex items-center gap-3">
                <button
                  type="button"
                  onClick={next}
                  className="relative h-12 flex-1 overflow-hidden rounded-full bg-[var(--accent-primary)] px-6 text-[15px] font-semibold text-[var(--accent-primary-ink)] transition active:scale-[0.98] sm:flex-none"
                >
                  {/* Fills up until the tour starts by itself. */}
                  <span
                    aria-hidden
                    className="absolute inset-y-0 left-0 bg-white/20"
                    style={{
                      width: `${Math.min(100, (elapsed / (walkthrough.intro ? narrationTimeline(walkthrough.intro).duration + INTRO_HOLD_MS : TITLE_ONLY_INTRO_MS)) * 100)}%`,
                    }}
                  />
                  <span className="relative">{paused ? 'Start' : 'Starting…'}</span>
                </button>
                <span className="hidden text-[12px] text-[var(--ink-muted)] sm:inline">
                  Space pauses · ← → change stop · Esc closes
                </span>
              </div>
            </>
          )}

          {phase === 'step' && (
            <>
              <p className="text-[12px] font-semibold tracking-wide text-[var(--ink-secondary)] uppercase">
                {index + 1} / {steps.length}{paused ? ' · Paused' : ''}
              </p>
              <Caption
                key={step.id}
                text={step.text}
                elapsed={elapsed}
                className="font-display mt-1.5 min-h-[3lh] text-[22px] leading-[1.35] font-bold text-[var(--ink-primary)] sm:min-h-[2lh] sm:text-[28px]"
              />
              <div className="mt-3 flex items-center justify-center gap-2 sm:justify-end">
                <ControlButton label="Previous stop (←)" onClick={previous}>
                  <ChevronLeft className="h-6 w-6" />
                </ControlButton>
                <ControlButton label={paused ? 'Play (Space)' : 'Pause (Space)'} onClick={togglePause} primary>
                  {paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
                </ControlButton>
                <ControlButton label="Next stop (→)" onClick={next}>
                  <ChevronRight className="h-6 w-6" />
                </ControlButton>
              </div>
            </>
          )}

          {phase === 'end' && (
            <>
              <p className="text-[12px] font-semibold tracking-wide text-[var(--ink-secondary)] uppercase">
                End of the walkthrough
              </p>
              <h2 className="font-display mt-1 text-[24px] leading-tight font-bold text-[var(--ink-primary)] sm:text-[28px]">
                {title}
              </h2>
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={exit}
                  className="h-12 rounded-full bg-[var(--accent-primary)] px-6 text-[15px] font-semibold text-[var(--accent-primary-ink)] transition active:scale-[0.98]"
                >
                  Explore the board
                </button>
                <button
                  type="button"
                  onClick={player.start}
                  className="flex h-12 items-center justify-center gap-2 rounded-full px-6 text-[15px] font-semibold text-[var(--ink-primary)] transition hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <RotateCcw className="h-4 w-4" /> Watch again
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
