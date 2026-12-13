import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LayoutNoteInput, StickyNote } from '@clanker-canvas/core';
import { Whiteboard, useWhiteboard } from '@clanker-canvas/react';

interface Snapshot {
  title: string;
  revision: number;
  updatedAt: number;
  notes: StickyNote[];
}

const sample: LayoutNoteInput[] = [
  { id: 'menu', text: '**On the menu**\n\nCardamom cold brew', x: 0, y: 35, color: 'yellow' },
  { id: 'music', text: '**Soundtrack**\n\nVinyl requests after 10', x: 275, y: 0, color: 'sky' },
  { id: 'window', text: 'A window seat for every night owl', x: 546, y: 45, color: 'mint' },
  { id: 'name', text: '**Name idea**\n\nThe Second Wind', x: 30, y: 252, color: 'lavender' },
  { id: 'club', text: 'Midnight sketch club ✎', x: 290, y: 215, color: 'coral' },
  { id: 'treat', text: 'Warm cookies on the hour', x: 560, y: 245, color: 'peach' },
];

export function Showcase({ darkMode }: { darkMode: boolean }) {
  const board = useWhiteboard({ title: 'A café for night owls', initialNotes: sample });
  const local = useRef(false);
  const intro = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState<Set<string>>();
  const [fitKey, setFitKey] = useState(0);
  const [inset, setInset] = useState<number>();

  // Position the opening view below the floating headline without clipping the canvas.
  useLayoutEffect(() => {
    const measure = () => {
      if (local.current || !intro.current) return;
      const bottom = intro.current.getBoundingClientRect().bottom;
      setInset(bottom ? Math.ceil(bottom) + 28 : undefined);
      setFitKey(key => key + 1);
    };
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(intro.current!);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  function takeOver() {
    local.current = true;
    setEditing(true);
    setMoving(undefined);
  }

  useEffect(() => board.onCommit(takeOver), [board]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    let lastRevision: number | undefined;
    async function poll() {
      if (!document.hidden && !local.current) {
        try {
          const response = await fetch('/api/showcase', { signal: controller.signal });
          if (!response.ok) throw Error();
          const next: Snapshot | null = await response.json();
          if (next?.notes && !controller.signal.aborted && !local.current && next.revision !== lastRevision) {
            if (lastRevision === undefined) setFitKey(key => key + 1);
            else if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
              setMoving(new Set(next.notes.map(n => n.id)));
            }
            board.receive({ ...board.getState(), ...next });
            lastRevision = next.revision;
          }
        } catch {
          // Keep the current canvas usable during a network outage.
        }
      }
      if (!controller.signal.aborted && !local.current) timer = window.setTimeout(poll, 15000);
    }
    poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [board]);

  return (
    <div className={editing ? 'showcase-board' : 'showcase-board idle'} onPointerDownCapture={takeOver}
      onWheelCapture={takeOver} onKeyDownCapture={takeOver}>
      <div className="home-intro" ref={intro} aria-hidden={editing}>
        <h1>Think <em>together.<svg viewBox="0 0 300 20" preserveAspectRatio="none" aria-hidden><path d="M5 15 Q120 -3 294 10 M58 17 Q160 6 242 15" /></svg></em></h1>
        <p>A whiteboard for you and your AI. <span className="desktop-hint">Drag a note to try it.</span><span className="touch-hint">Hold a note to move it.</span></p>
      </div>
      <Whiteboard board={board} fitTopInset={inset} darkMode={darkMode} fitKey={fitKey} animatingIds={moving}/>
    </div>
  );
}
