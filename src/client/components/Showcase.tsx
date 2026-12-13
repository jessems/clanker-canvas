import React, { useEffect, useRef, useState } from 'react';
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
  const [fitKey, setFitKey] = useState(0);
  const [moving, setMoving] = useState<Set<string>>();

  function takeOver() {
    local.current = true;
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
            if (lastRevision === undefined) setFitKey(1);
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
    <div className="showcase-board" onPointerDownCapture={takeOver}
      onWheelCapture={takeOver} onKeyDownCapture={takeOver}>
      <Whiteboard board={board} darkMode={darkMode} fitKey={fitKey} animatingIds={moving}/>
    </div>
  );
}
