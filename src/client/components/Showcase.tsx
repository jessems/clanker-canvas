import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MousePointer2, Pause, Play, RotateCcw } from 'lucide-react';
import { layoutConstellation, type StickyNote } from '@clanker-canvas/core';
import { Whiteboard, useWhiteboard } from '@clanker-canvas/react';
import { formatRelativeTime } from '../recentBoards.js';

interface Reel {
  title: string;
  revision: number;
  updatedAt: number;
  frames: StickyNote[][];
}

const sample = layoutConstellation([
  { id: 'menu', text: '**On the menu**\n\nCardamom cold brew', x: 0, y: 35, color: 'yellow' },
  { id: 'music', text: '**Soundtrack**\n\nVinyl requests after 10', x: 275, y: 0, color: 'sky' },
  { id: 'window', text: 'A window seat for every night owl', x: 546, y: 45, color: 'mint' },
  { id: 'name', text: '**Name idea**\n\nThe Second Wind', x: 30, y: 252, color: 'lavender' },
  { id: 'club', text: 'Midnight sketch club ✎', x: 290, y: 215, color: 'coral' },
  { id: 'treat', text: 'Warm cookies on the hour', x: 560, y: 245, color: 'peach' },
], 'freeform');

const example: Reel = {
  title: 'A café for night owls', revision: 0, updatedAt: 0,
  frames: [sample, sample.map(n => n.id === 'club' ? { ...n, x: 265, y: 285 } : n)],
};

export function Showcase({ darkMode }: { darkMode: boolean }) {
  const board = useWhiteboard({ title: example.title, initialNotes: sample });
  const [reel, setReel] = useState(example);
  const [mode, setMode] = useState<'play' | 'paused' | 'local'>(() =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'paused' : 'play');
  const [cursor, setCursor] = useState<StickyNote>();
  const [offline, setOffline] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [reset, setReset] = useState(0);
  const [pausedByUser, setPausedByUser] = useState(false);
  const frame = useRef(0);
  const busy = useRef(false);
  const dirty = useRef(false);
  const bounds = useMemo(() => reel.frames.flat(), [reel]);
  const ids = useMemo(() => new Set(bounds.map(n => n.id)), [bounds]);

  function takeOver() {
    busy.current = true;
    setMode('local');
  }

  useEffect(() => board.onCommit(() => {
    dirty.current = true;
    takeOver();
  }), [board]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function poll() {
      if (!document.hidden && !busy.current && !pausedByUser) {
        try {
          const response = await fetch('/api/showcase', { signal: controller.signal });
          if (!response.ok) throw Error();
          const next: Reel | null = await response.json();
          if (!controller.signal.aborted && !busy.current) {
            setOffline(false);
            setNow(Date.now());
            setReel(previous => next?.frames.length && next.revision !== previous.revision ? next : previous);
          }
        } catch {
          if (!controller.signal.aborted) setOffline(true);
        }
      }
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 15000);
    }
    poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [reset, pausedByUser]);

  useEffect(() => {
    if (busy.current) return;
    frame.current = reel.frames.length - 1;
    board.receive({ ...board.getState(), title: reel.title, notes: reel.frames[frame.current] });
    setCursor(reel.frames[frame.current][0]);
  }, [board, reel, reset]);

  useEffect(() => {
    if (mode !== 'play' || reel.frames.length < 2) return;
    const timer = window.setInterval(() => {
      if (document.hidden || busy.current) return;
      const prev = reel.frames[frame.current];
      frame.current = (frame.current + 1) % reel.frames.length;
      const notes = reel.frames[frame.current];
      const changed = notes.find(n => !prev.some(p => p.id === n.id && p.x === n.x && p.y === n.y && p.text === n.text && p.color === n.color));
      setCursor(changed);
      board.receive({ ...board.getState(), notes });
    }, 3100);
    return () => window.clearInterval(timer);
  }, [board, mode, reel]);

  function restart() {
    if (dirty.current && !window.confirm('Discard your local edits and return to the public board?')) return;
    dirty.current = busy.current = false;
    setReset(n => n + 1);
    setPausedByUser(false);
    setMode('play');
  }

  const local = mode === 'local';
  return <>
    <div className="showcase-strip">
      <button onClick={() => {
        if (local) return restart();
        setPausedByUser(mode === 'play');
        setMode(mode === 'play' ? 'paused' : 'play');
      }}>
        {local ? <RotateCcw/> : mode === 'play' ? <Pause/> : <Play/>}
        {local ? 'Reset demo' : mode === 'play' ? 'Pause' : 'Play'}
      </button>
      <strong>{reel.title}</strong>
      <span>{local ? 'Your local copy' : offline ? 'Offline demo' : reel.updatedAt
        ? (mode === 'paused' ? 'Paused' : reel.frames.length > 1 ? 'Replay' : 'Updated') + ' · ' + formatRelativeTime(reel.updatedAt, now)
        : 'Demo'}</span>
    </div>
    <div className={'showcase-board ' + (local ? '' : 'presenting')} onPointerDownCapture={takeOver}
      onWheelCapture={takeOver} onKeyDownCapture={takeOver}>
      <Whiteboard key={reset} board={board} darkMode={darkMode} animatingIds={mode === 'play' ? ids : undefined}
        presentation={{ bounds, overlay: mode === 'play' && reel.frames.length > 1 && cursor && (
          <div aria-hidden className="replay-pointer" style={{transform: `translate(${cursor.x + cursor.width * .68}px,${cursor.y + cursor.height * .83}px)`}}>
            <MousePointer2 size={32} fill="currentColor" stroke="white" strokeWidth={1.5}/>
            <span>Replay</span>
          </div>
        ) }}/>
    </div>
  </>;
}
