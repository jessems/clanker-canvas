import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CopyPlus,
  Maximize2,
  Minus,
  Pencil,
  Plus,
  Redo2,
  SeparatorHorizontal,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import {
  DEFAULT_NOTE_HEIGHT,
  DEFAULT_NOTE_WIDTH,
  generateNoteId,
  ELEMENT_SIZE,
  elementKind,
  NOTE_COLORS,
  type ElementKind,
  type NoteColor,
  type StickyNote,
  type BoardOptions,
  type BoardState,
  type CanvasBoard,
  snapMove, snapResize, type Guide, type Rect, type SpacingGuide,
} from '@clanker-canvas/core';
import { useBoardState, useWhiteboard } from '../hooks.js';
import { NOTE_PALETTE } from '../palette.js';
import { MobileHistory } from './MobileHistory.js';
import { MobileNoteEditor } from './MobileNoteEditor.js';
import { BoardMarker } from './BoardMarker.js';
import { StickyNoteCard } from './StickyNoteCard.js';

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

/** Snap distance in screen pixels (converted to world units by zoom). */
const SNAP_THRESHOLD_PX = 6;
const NOTE_HOLD_MS = 350;
const PAN_THRESHOLD_PX = 5;

interface MarqueeBox {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

/** Screen space to keep clear around a focus, e.g. for captions over the board. */
export interface FocusInsets {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

/** Animate the camera to frame these elements (all elements when empty). Change `key` to move. */
export interface CameraFocus {
  key: number | string;
  ids: readonly string[];
  insets?: FocusInsets;
  /** Milliseconds. 0 jumps. Reduced-motion users always jump. */
  duration?: number;
}

interface PinchState {
  ids: [number, number];
  startDist: number;
  startMid: { x: number; y: number };
  startCam: Camera;
}

export interface WhiteboardProps extends BoardOptions {
  board?: CanvasBoard;
  onChange?: (state: BoardState) => void;
  darkMode?: boolean;
  cameraStorageKey?: string;
  animatingIds?: ReadonlySet<string>;
  highlightedIds?: ReadonlySet<string>;
  fitKey?: number;
  /** Screen space to leave above notes on auto-fit. The canvas still fills its container. */
  fitTopInset?: number;
  /** Reserve world space for incoming notes and render non-interactive annotations. */
  fitBounds?: StickyNote[];
  worldOverlay?: React.ReactNode;
  /** Fly the camera to a set of elements, e.g. for a walkthrough step. */
  focus?: CameraFocus | null;
  /** When set, every other element fades into the background. */
  spotlightIds?: ReadonlySet<string> | null;
  /** Hide the editing toolbar, e.g. while a walkthrough's panel sits over it. */
  hideToolbar?: boolean;
  emptyHint?: string;
  style?: React.CSSProperties;
  className?: string;
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.4;
/** Closest a focus zooms in, so a single note doesn't fill the screen. */
const FOCUS_MAX_ZOOM = 1.5;

/** The camera that frames `notes` inside the screen area left free by `insets`. */
export function cameraForBounds(
  notes: readonly StickyNote[],
  width: number,
  height: number,
  insets: FocusInsets = {}
): Camera {
  const compact = width < 640;
  const pad = compact ? 20 : 96;
  const top = insets.top ?? pad;
  const bottom = insets.bottom ?? pad;
  const left = insets.left ?? pad;
  const right = insets.right ?? pad;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of notes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.width);
    maxY = Math.max(maxY, n.y + n.height);
  }
  const availW = Math.max(120, width - left - right);
  const availH = Math.max(120, height - top - bottom);
  const zoom = Math.min(FOCUS_MAX_ZOOM, Math.max(MIN_ZOOM,
    Math.min(availW / Math.max(1, maxX - minX), availH / Math.max(1, maxY - minY))));
  return {
    x: left + availW / 2 - ((minX + maxX) / 2) * zoom,
    y: top + availH / 2 - ((minY + maxY) / 2) * zoom,
    zoom,
  };
}

export function Whiteboard(props: WhiteboardProps) {
  if (props.board) return <Editor {...props} board={props.board} />;
  return <LocalWhiteboard {...props} />;
}

function LocalWhiteboard(props: WhiteboardProps) {
  const board = useWhiteboard(props);
  return <Editor {...props} board={board} />;
}

function Editor({
  board: editor, onChange, darkMode = false, cameraStorageKey,
  animatingIds, highlightedIds, fitKey = 0, fitTopInset, fitBounds, worldOverlay, focus, spotlightIds, hideToolbar = false, emptyHint, style,
  className,
}: WhiteboardProps & { board: CanvasBoard }) {
  const board = useBoardState(editor);
  const { canUndo, canRedo, pushHistory, createNote, updateNote, batchUpdateNotes,
    deleteNotes, undo, redo } = editor;
  const rootRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isMobile, setIsMobile] = useState(false);
  useLayoutEffect(() => {
    const el = containerRef.current!;
    const measure = () => setIsMobile(el.clientWidth > 0 && el.clientWidth < 640);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (onChange) return editor.onCommit((_, state) => onChange(state));
  }, [editor, onChange]);

  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const cameraRef = useRef<Camera>(camera);
  cameraRef.current = camera;

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const selectedIdsRef = useRef<Set<string>>(selectedIds);
  selectedIdsRef.current = selectedIds;

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [activeColor, setActiveColor] = useState<NoteColor>('yellow');
  const [showMobileColors, setShowMobileColors] = useState(false);
  const [draggingIds, setDraggingIds] = useState<Set<string>>(() => new Set());
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [snapGuides, setSnapGuides] = useState<Guide[]>([]);
  const [spacingGuides, setSpacingGuides] = useState<SpacingGuide[]>([]);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  const textHistoryRecordedRef = useRef<string | null>(null);

  // Multi-touch pinch-zoom & gesture cancellation refs
  const touchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<PinchState | null>(null);
  const activeGestureCancelRef = useRef<(() => void) | null>(null);
  const lastCanvasTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  const fitViewToNotes = useCallback((notes: StickyNote[], topInset?: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (notes.length === 0) {
      setCamera({ x: 0, y: 0, zoom: 1 });
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of notes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + n.height);
    }

    const compact = rect.width < 640;
    const padX = compact ? 24 : 110;
    const top = topInset ?? (compact ? 92 : 120);
    const bottom = topInset === undefined ? top : 92;
    const contentW = Math.max(220, maxX - minX);
    const contentH = Math.max(160, maxY - minY);
    const availW = Math.max(160, rect.width - padX * 2);
    const availH = Math.max(topInset === undefined ? 180 : 120, rect.height - top - bottom);

    const zoom = Math.min(1.1, Math.max(MIN_ZOOM, Math.min(availW / contentW, availH / contentH)));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    setCamera({
      x: rect.width / 2 - centerX * zoom,
      y: (rect.height + top - bottom) / 2 - centerY * zoom,
      zoom,
    });
  }, []);

  // Saving the camera is opt-in. Local embeds never touch browser storage by default.
  const restoredCameraRef = useRef(false);

  useLayoutEffect(() => {
    restoredCameraRef.current = false;
    if (!cameraStorageKey) return;
    try {
      const raw = window.localStorage.getItem(cameraStorageKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as { cx: number; cy: number; zoom: number };
      if (![saved.cx, saved.cy, saved.zoom].every(Number.isFinite)) return;
      const el = containerRef.current;
      const w = el?.clientWidth || window.innerWidth;
      const h = el?.clientHeight || window.innerHeight;
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, saved.zoom));
      setCamera({ x: w / 2 - saved.cx * zoom, y: h / 2 - saved.cy * zoom, zoom });
      restoredCameraRef.current = true;
    } catch {
      // storage unavailable or corrupt: fall back to fit-to-notes
    }
  }, [cameraStorageKey]);

  useEffect(() => {
    if (!cameraStorageKey) return;
    const timer = window.setTimeout(() => {
      const el = containerRef.current;
      if (!el || !el.clientWidth) return;
      const cx = (el.clientWidth / 2 - camera.x) / camera.zoom;
      const cy = (el.clientHeight / 2 - camera.y) / camera.zoom;
      try {
        window.localStorage.setItem(
          cameraStorageKey,
          JSON.stringify({ cx: +cx.toFixed(2), cy: +cy.toFixed(2), zoom: +camera.zoom.toFixed(4) })
        );
      } catch {
        // ignore quota / privacy-mode errors
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [camera, cameraStorageKey]);

  useLayoutEffect(() => {
    if (!restoredCameraRef.current || fitKey > 0) fitViewToNotes(fitBounds ?? editor.getState().notes, fitTopInset);
  }, [editor, fitKey, fitTopInset, fitBounds, fitViewToNotes]);

  useEffect(() => () => activeGestureCancelRef.current?.(), [editor]);

  // ---- Focus: fly the camera to a set of elements ----
  const flightRef = useRef<number | null>(null);
  const stopFlight = useCallback(() => {
    if (flightRef.current !== null) cancelAnimationFrame(flightRef.current);
    flightRef.current = null;
  }, []);
  useEffect(() => stopFlight, [stopFlight]);
  // Any pan, pinch or wheel takes the camera back from a flight in progress.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.addEventListener('pointerdown', stopFlight);
    el.addEventListener('wheel', stopFlight, { passive: true });
    return () => {
      el.removeEventListener('pointerdown', stopFlight);
      el.removeEventListener('wheel', stopFlight);
    };
  }, [stopFlight]);

  const focusKey = focus?.key;
  useEffect(() => {
    const el = containerRef.current;
    if (!focus || !el) return;
    const all = editor.getState().notes;
    if (all.length === 0) return;
    const wanted = new Set(focus.ids);
    const framed = all.filter((n) => wanted.has(n.id));
    const target = cameraForBounds(framed.length ? framed : all, el.clientWidth, el.clientHeight, focus.insets);
    const reduced = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = reduced ? 0 : focus.duration ?? 900;
    stopFlight();
    if (duration <= 0) {
      setCamera(target);
      return;
    }
    // Travel between world-space centers with zoom interpolated on a log scale, dipping
    // out a little on long trips so the viewer keeps their bearings.
    const w = el.clientWidth;
    const h = el.clientHeight;
    const from = cameraRef.current;
    const center = (c: Camera) => ({ x: (w / 2 - c.x) / c.zoom, y: (h / 2 - c.y) / c.zoom });
    const a = center(from);
    const b = center(target);
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    const view = Math.hypot(w, h) / Math.min(from.zoom, target.zoom);
    const dip = Math.min(0.45, distance / (view * 2.5));
    const start = performance.now();
    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const zoom = Math.exp(Math.log(from.zoom) + (Math.log(target.zoom) - Math.log(from.zoom)) * e)
        * (1 - dip * Math.sin(Math.PI * e));
      const cx = a.x + (b.x - a.x) * e;
      const cy = a.y + (b.y - a.y) * e;
      setCamera(t >= 1 ? target : { x: w / 2 - cx * zoom, y: h / 2 - cy * zoom, zoom });
      flightRef.current = t < 1 ? requestAnimationFrame(frame) : null;
    };
    flightRef.current = requestAnimationFrame(frame);
    // Only a new key starts a flight; the focus object is otherwise read as of that change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, editor, stopFlight]);

  const notes = board.notes;
  // Undo can remove the selected note, including one still open for editing.
  useLayoutEffect(() => {
    if (!editingNoteId && !selectedIds.size) return;
    const ids = new Set(notes.map(note => note.id));
    if (editingNoteId && !ids.has(editingNoteId)) setEditingNoteId(null);
    if (Array.from(selectedIds).some(id => !ids.has(id))) {
      setSelectedIds(new Set(Array.from(selectedIds).filter(id => ids.has(id))));
    }
  }, [notes, editingNoteId, selectedIds]);

  const notesRef = useRef<StickyNote[]>(notes);
  notesRef.current = notes;

  // Close mobile color drawer whenever selection changes
  useEffect(() => {
    setShowMobileColors(false);
  }, [selectedIds]);

  const screenToWorld = useCallback((clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const cam = cameraRef.current;
    const sx = clientX - (rect?.left ?? 0);
    const sy = clientY - (rect?.top ?? 0);
    return {
      x: (sx - cam.x) / cam.zoom,
      y: (sy - cam.y) / cam.zoom,
    };
  }, []);

  const nextZIndex = useCallback(() => {
    return notesRef.current.reduce((m, n) => Math.max(m, n.zIndex), 0) + 1;
  }, []);

  const addNoteAt = useCallback(
    (worldX: number, worldY: number, color = activeColor) => {
      const now = Date.now();
      const note: StickyNote = {
        id: generateNoteId(),
        text: '',
        x: Math.round(worldX - DEFAULT_NOTE_WIDTH / 2),
        y: Math.round(worldY - DEFAULT_NOTE_HEIGHT / 2),
        width: DEFAULT_NOTE_WIDTH,
        height: DEFAULT_NOTE_HEIGHT,
        color,
        zIndex: nextZIndex(),
        createdAt: now,
        updatedAt: now,
      };
      createNote(note);
      setSelectedIds(new Set([note.id]));
      setEditingNoteId(note.id);
    },
    [activeColor, createNote, nextZIndex]
  );

  const addNoteCenter = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    const cam = cameraRef.current;
    const cx = ((rect?.width ?? 900) / 2 - cam.x) / cam.zoom;
    const cy = ((rect?.height ?? 600) / 2 - cam.y) / cam.zoom;
    const jitter = (notesRef.current.length % 5) * 20 - 40;
    addNoteAt(cx + jitter, cy + jitter);
  }, [addNoteAt]);

  /** Add a text label or a release line where the user is looking, then name it. */
  const addMarkerCenter = useCallback(
    (kind: Exclude<ElementKind, 'note'>) => {
      const rect = containerRef.current?.getBoundingClientRect();
      const cam = cameraRef.current;
      const viewW = (rect?.width ?? 900) / cam.zoom;
      const left = -cam.x / cam.zoom;
      const cy = ((rect?.height ?? 600) / 2 - cam.y) / cam.zoom;
      const size = ELEMENT_SIZE[kind];
      // Lines span most of the visible width; labels use their default size, centred.
      const width = kind === 'line'
        ? Math.round(Math.min(size.maxWidth, Math.max(size.minWidth, viewW - 160 / cam.zoom)))
        : size.defaultWidth;
      const now = Date.now();
      const note: StickyNote = {
        id: generateNoteId(),
        kind,
        text: '',
        x: Math.round(kind === 'line' ? left + (viewW - width) / 2 : left + viewW / 2 - width / 2),
        y: Math.round(cy - size.defaultHeight / 2),
        width,
        height: size.defaultHeight,
        color: 'sand',
        zIndex: nextZIndex(),
        createdAt: now,
        updatedAt: now,
      };
      createNote(note);
      setSelectedIds(new Set([note.id]));
      setEditingNoteId(note.id);
    },
    [createNote, nextZIndex]
  );

  const duplicateSelected = useCallback(() => {
    const ids = selectedIdsRef.current;
    if (ids.size === 0) return;
    const targets = notesRef.current.filter((n) => ids.has(n.id));
    if (targets.length === 0) return;
    const now = Date.now();
    let z = nextZIndex();
    const newIds: string[] = [];
    for (const orig of targets) {
      const dup: StickyNote = {
        ...orig,
        id: generateNoteId(),
        x: orig.x + 28,
        y: orig.y + 28,
        zIndex: z++,
        createdAt: now,
        updatedAt: now,
      };
      createNote(dup);
      newIds.push(dup.id);
    }
    setSelectedIds(new Set(newIds));
  }, [createNote, nextZIndex]);

  // Global multi-touch tracking for smooth 2-finger pinch-to-zoom + pan anywhere on canvas
  useEffect(() => {
    const handlePointerMove = (ev: PointerEvent) => {
      if (ev.pointerType !== 'touch') return;
      const pointers = touchPointersRef.current;
      if (!pointers.has(ev.pointerId)) return;
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

      const pinch = pinchStateRef.current;
      if (!pinch) return;
      const p1 = pointers.get(pinch.ids[0]);
      const p2 = pointers.get(pinch.ids[1]);
      if (!p1 || !p2) return;

      const rect = containerRef.current?.getBoundingClientRect();
      const left = rect?.left ?? 0;
      const top = rect?.top ?? 0;

      const newDist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const newMid = {
        x: (p1.x + p2.x) / 2 - left,
        y: (p1.y + p2.y) / 2 - top,
      };

      const scaleFactor = newDist / pinch.startDist;
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, pinch.startCam.zoom * scaleFactor));

      const worldMidX = (pinch.startMid.x - pinch.startCam.x) / pinch.startCam.zoom;
      const worldMidY = (pinch.startMid.y - pinch.startCam.y) / pinch.startCam.zoom;

      setCamera({
        zoom: nextZoom,
        x: newMid.x - worldMidX * nextZoom,
        y: newMid.y - worldMidY * nextZoom,
      });
    };

    const handlePointerEnd = (ev: PointerEvent) => {
      if (ev.pointerType !== 'touch') return;
      const pointers = touchPointersRef.current;
      if (!pointers.has(ev.pointerId)) return;
      pointers.delete(ev.pointerId);

      if (pinchStateRef.current && pointers.size < 2) {
        pinchStateRef.current = null;
        setIsPanning(false);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, []);

  // Capture touch pointerdowns on the canvas to seamlessly initiate 2-finger pinch-zoom
  const handleCanvasPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!(e.target as HTMLElement).closest('button, input, textarea, [contenteditable]')) {
      rootRef.current?.focus({ preventScroll: true });
    }
    if (e.pointerType !== 'touch') return;

    const pointers = touchPointersRef.current;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2) {
      lastCanvasTapRef.current = null;
      // Cancel any active single-finger drag, resize, or pan before starting pinch
      activeGestureCancelRef.current?.();
      activeGestureCancelRef.current = null;

      const entries = Array.from(pointers.entries());
      const [id1, p1] = entries[0];
      const [id2, p2] = entries[1];
      const rect = containerRef.current?.getBoundingClientRect();
      const left = rect?.left ?? 0;
      const top = rect?.top ?? 0;

      pinchStateRef.current = {
        ids: [id1, id2],
        startDist: Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
        startMid: {
          x: (p1.x + p2.x) / 2 - left,
          y: (p1.y + p2.y) / 2 - top,
        },
        startCam: { ...cameraRef.current },
      };
      setIsPanning(true);
    }
  };

  // Wheel pan & zoom (desktop trackpad / mouse)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const pointerX = e.clientX - rect.left;
      const pointerY = e.clientY - rect.top;

      if (e.ctrlKey || e.metaKey) {
        setCamera((prev) => {
          const factor = Math.exp(-e.deltaY * 0.004);
          const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.zoom * factor));
          const ratio = nextZoom / prev.zoom;
          return {
            zoom: nextZoom,
            x: pointerX - (pointerX - prev.x) * ratio,
            y: pointerY - (pointerY - prev.y) * ratio,
          };
        });
      } else {
        setCamera((prev) => ({
          ...prev,
          x: prev.x - e.deltaX,
          y: prev.y - e.deltaY,
        }));
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const isTypingInInput = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      return (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return;
      if (e.code === 'Space' && !isTypingInInput(e.target)) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }

      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === 'z' && !isTypingInInput(e.target)) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }

      if (mod && e.key.toLowerCase() === 'd' && !isTypingInInput(e.target)) {
        e.preventDefault();
        duplicateSelected();
        return;
      }

      if (mod && e.key.toLowerCase() === 'a' && !isTypingInInput(e.target)) {
        e.preventDefault();
        setSelectedIds(new Set(notesRef.current.map((n) => n.id)));
        return;
      }

      if (mod && e.key === '0') {
        e.preventDefault();
        fitViewToNotes(notesRef.current);
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && !isTypingInInput(e.target)) {
        if (selectedIdsRef.current.size > 0) {
          e.preventDefault();
          deleteNotes(Array.from(selectedIdsRef.current));
          setSelectedIds(new Set());
        }
        return;
      }

      if (e.key === 'Escape') {
        setEditingNoteId(null);
        setSelectedIds(new Set());
        setShowMobileColors(false);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };

    const root = rootRef.current!;
    root.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      root.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [deleteNotes, duplicateSelected, fitViewToNotes, redo, undo]);

  function beginPan(
    e: PointerEvent,
    target?: { id: string; onHold: (event: PointerEvent, note: StickyNote) => void },
  ) {
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const startCam = { ...cameraRef.current };
    let moved = false;
    let holdTimer: number | undefined;
    if (target) lastCanvasTapRef.current = null;

    const cleanup = () => {
      window.clearTimeout(holdTimer);
      setIsPanning(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (activeGestureCancelRef.current === cleanup) {
        activeGestureCancelRef.current = null;
      }
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId || pinchStateRef.current) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) > PAN_THRESHOLD_PX) {
        window.clearTimeout(holdTimer);
        lastCanvasTapRef.current = null;
        moved = true;
        setIsPanning(true);
      }
      if (moved) {
        setCamera({
          ...startCam,
          x: startCam.x + dx,
          y: startCam.y + dy,
        });
      }
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();

      if (moved || e.pointerType !== 'touch') return;
      if (target) {
        // A stationary tap selects. Tapping the selected note again edits it.
        const { id } = target;
        if (!notesRef.current.some(n => n.id === id)) return;
        if (selectedIdsRef.current.size === 1 && selectedIdsRef.current.has(id)) {
          setEditingNoteId(id);
        } else {
          setSelectedIds(new Set([id]));
        }
      } else {
        const now = Date.now();
        const prev = lastCanvasTapRef.current;
        if (prev && now - prev.time < 320 && Math.hypot(ev.clientX - prev.x, ev.clientY - prev.y) < 32) {
          lastCanvasTapRef.current = null;
          const world = screenToWorld(ev.clientX, ev.clientY);
          addNoteAt(world.x, world.y);
        } else {
          lastCanvasTapRef.current = { time: now, x: ev.clientX, y: ev.clientY };
          setSelectedIds(new Set());
        }
      }
    };

    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
    };

    // The first movement locks in panning. A stationary hold hands this
    // pointer to the same move/resize handlers used by the mouse.
    if (target) {
      holdTimer = window.setTimeout(() => {
        const note = notesRef.current.find(n => n.id === target.id);
        if (!note) return;
        cleanup();
        target.onHold(e, note);
      }, NOTE_HOLD_MS);
    }

    activeGestureCancelRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pinchStateRef.current || touchPointersRef.current.size > 1) return;
    if (editingNoteId) setEditingNoteId(null);
    setShowMobileColors(false);

    const pointerId = e.pointerId;
    if (e.pointerType === 'touch' || spacePressed || e.button === 1) {
      if (e.pointerType !== 'touch') e.preventDefault();
      beginPan(e.nativeEvent);
      return;
    }

    if (e.button !== 0) return;

    const worldStart = screenToWorld(e.clientX, e.clientY);
    if (!e.shiftKey) {
      setSelectedIds(new Set());
    }

    const box: MarqueeBox = {
      startX: worldStart.x,
      startY: worldStart.y,
      currentX: worldStart.x,
      currentY: worldStart.y,
    };
    let moved = false;

    const cleanup = () => {
      setMarquee(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (activeGestureCancelRef.current === cleanup) {
        activeGestureCancelRef.current = null;
      }
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const worldNow = screenToWorld(ev.clientX, ev.clientY);
      if (Math.hypot(worldNow.x - box.startX, worldNow.y - box.startY) > 4) {
        moved = true;
      }
      if (!moved) return;

      const updated: MarqueeBox = {
        ...box,
        currentX: worldNow.x,
        currentY: worldNow.y,
      };
      setMarquee(updated);

      const minX = Math.min(updated.startX, updated.currentX);
      const maxX = Math.max(updated.startX, updated.currentX);
      const minY = Math.min(updated.startY, updated.currentY);
      const maxY = Math.max(updated.startY, updated.currentY);

      const hits = notesRef.current
        .filter(
          (n) =>
            n.x + n.width >= minX &&
            n.x <= maxX &&
            n.y + n.height >= minY &&
            n.y <= maxY
        )
        .map((n) => n.id);
      setSelectedIds(new Set(hits));
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
    };

    activeGestureCancelRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Notes in (or near) the viewport that a moving/resizing note can snap to.
  const getSnapTargets = useCallback((exclude: Set<string>): Rect[] => {
    const el = containerRef.current;
    const cam = cameraRef.current;
    const w = el?.clientWidth ?? window.innerWidth;
    const h = el?.clientHeight ?? window.innerHeight;
    const margin = 200 / cam.zoom;
    const vx0 = -cam.x / cam.zoom - margin;
    const vy0 = -cam.y / cam.zoom - margin;
    const vx1 = vx0 + w / cam.zoom + 2 * margin;
    const vy1 = vy0 + h / cam.zoom + 2 * margin;
    return notesRef.current
      .filter(
        (n) =>
          !exclude.has(n.id) &&
          n.x < vx1 &&
          n.x + n.width > vx0 &&
          n.y < vy1 &&
          n.y + n.height > vy0
      )
      .map((n) => ({ x: n.x, y: n.y, width: n.width, height: n.height }));
  }, []);

  const startNoteMove = useCallback(
    (e: PointerEvent, note: StickyNote) => {
      const pointerId = e.pointerId;
      const isTouch = e.pointerType === 'touch';
      let nextSelection: Set<string>;
      if (e.shiftKey) {
        nextSelection = new Set(selectedIdsRef.current);
        if (nextSelection.has(note.id)) nextSelection.delete(note.id);
        else nextSelection.add(note.id);
        setSelectedIds(nextSelection);
      } else if (selectedIdsRef.current.has(note.id)) {
        nextSelection = new Set(selectedIdsRef.current);
      } else {
        nextSelection = new Set([note.id]);
        setSelectedIds(nextSelection);
      }

      const draggedNoteIds = nextSelection.has(note.id)
        ? Array.from(nextSelection)
        : [note.id];

      if (isTouch) setDraggingIds(new Set(draggedNoteIds));

      const initialPositions = new Map<string, { x: number; y: number }>();
      for (const n of notesRef.current) {
        if (draggedNoteIds.includes(n.id)) {
          initialPositions.set(n.id, { x: n.x, y: n.y });
        }
      }

      const snapTargets = getSnapTargets(new Set(draggedNoteIds));
      const draggedNotes = notesRef.current.filter((n) => draggedNoteIds.includes(n.id));
      const bx0 = Math.min(...draggedNotes.map((n) => n.x));
      const by0 = Math.min(...draggedNotes.map((n) => n.y));
      const startBBox: Rect = {
        x: bx0,
        y: by0,
        width: Math.max(...draggedNotes.map((n) => n.x + n.width)) - bx0,
        height: Math.max(...draggedNotes.map((n) => n.y + n.height)) - by0,
      };

      const startClientX = e.clientX;
      const startClientY = e.clientY;
      const dragThreshold = isTouch ? 7 : 4;
      let hasMoved = false;
      const topZ = nextZIndex();

      const commitIfMoved = () => {
        if (!hasMoved) return;
        const finalUpdates = draggedNoteIds
          .map((id) => {
            const cur = editor.getState().notes.find((n) => n.id === id);
            if (!cur) return null;
            return {
              id,
              patch: { x: cur.x, y: cur.y, zIndex: cur.zIndex },
            };
          })
          .filter((u): u is NonNullable<typeof u> => u !== null);
        batchUpdateNotes(finalUpdates, { recordHistory: false, persist: true });
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        setDraggingIds(new Set());
        setSnapGuides([]);
        setSpacingGuides([]);
        if (activeGestureCancelRef.current === cancelGesture) {
          activeGestureCancelRef.current = null;
        }
      };

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId || pinchStateRef.current) return;
        const dxScreen = ev.clientX - startClientX;
        const dyScreen = ev.clientY - startClientY;
        if (!hasMoved && Math.hypot(dxScreen, dyScreen) < dragThreshold) return;

        if (!hasMoved) {
          hasMoved = true;
          if (!isTouch) setDraggingIds(new Set(draggedNoteIds));
          pushHistory();
        }

        const zoom = cameraRef.current.zoom;
        let dx = Math.round(dxScreen / zoom);
        let dy = Math.round(dyScreen / zoom);

        // Snap to other notes by default; hold Cmd/Ctrl to move freely.
        if (!ev.metaKey && !ev.ctrlKey && snapTargets.length) {
          const snap = snapMove(
            { ...startBBox, x: startBBox.x + dx, y: startBBox.y + dy },
            snapTargets,
            SNAP_THRESHOLD_PX / zoom
          );
          dx += snap.dx;
          dy += snap.dy;
          setSnapGuides(snap.guides);
          setSpacingGuides(snap.spacing);
        } else {
          setSnapGuides([]);
          setSpacingGuides([]);
        }

        const updates = draggedNoteIds
          .map((id, i) => {
            const orig = initialPositions.get(id);
            if (!orig) return null;
            return {
              id,
              patch: {
                x: Math.round(orig.x + dx),
                y: Math.round(orig.y + dy),
                zIndex: topZ + i,
              },
            };
          })
          .filter((u): u is NonNullable<typeof u> => u !== null);

        batchUpdateNotes(updates, { recordHistory: false, persist: false });
      };

      const onEnd = (ev: PointerEvent) => {
        if (ev.pointerId === pointerId) cancelGesture();
      };

      // If a 2nd finger lands mid-drag to pinch, commit/clean up cleanly
      const cancelGesture = () => {
        cleanup();
        commitIfMoved();
      };

      activeGestureCancelRef.current = cancelGesture;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    },
    [editor, batchUpdateNotes, getSnapTargets, nextZIndex, pushHistory]
  );

  const startNoteResize = useCallback(
    (e: PointerEvent, note: StickyNote) => {
      if (e.pointerType === 'touch') setSelectedIds(new Set([note.id]));
      const pointerId = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      const startW = note.width;
      const startH = note.height;
      let historySaved = false;
      let latestW = startW;
      let latestH = startH;
      const snapTargets = getSnapTargets(new Set([note.id]));

      const commitIfResized = () => {
        if (historySaved) {
          updateNote(
            note.id,
            { width: latestW, height: latestH },
            { recordHistory: false, persist: true }
          );
        }
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setSnapGuides([]);
        if (activeGestureCancelRef.current === cancelGesture) {
          activeGestureCancelRef.current = null;
        }
      };

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId || pinchStateRef.current) return;
        const zoom = cameraRef.current.zoom;
        const size = ELEMENT_SIZE[elementKind(note)];
        const clampW = (w: number) => Math.min(size.maxWidth, Math.max(size.minWidth, w));
        const clampH = (h: number) => Math.min(size.maxHeight, Math.max(size.minHeight, h));
        let nextW = Math.round(clampW(startW + (ev.clientX - startX) / zoom));
        let nextH = Math.round(clampH(startH + (ev.clientY - startY) / zoom));

        // Snap right/bottom edges to other notes; hold Cmd/Ctrl to resize freely.
        if (!ev.metaKey && !ev.ctrlKey && snapTargets.length) {
          const snap = snapResize(
            { x: note.x, y: note.y, width: nextW, height: nextH },
            snapTargets,
            SNAP_THRESHOLD_PX / zoom
          );
          const snappedW = clampW(nextW + snap.dw);
          const snappedH = clampH(nextH + snap.dh);
          const keptW = snappedW === nextW + snap.dw;
          const keptH = snappedH === nextH + snap.dh;
          nextW = snappedW;
          nextH = snappedH;
          setSnapGuides(
            snap.guides.filter((g) => (g.axis === 'x' ? keptW : keptH))
          );
        } else {
          setSnapGuides([]);
        }
        if (nextW === latestW && nextH === latestH) return;
        if (!historySaved) {
          pushHistory();
          historySaved = true;
        }
        latestW = nextW;
        latestH = nextH;
        updateNote(note.id, { width: nextW, height: nextH }, { recordHistory: false, persist: false });
      };

      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        cleanup();
        commitIfResized();
      };

      const cancelGesture = () => {
        cleanup();
        commitIfResized();
      };

      activeGestureCancelRef.current = cancelGesture;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [getSnapTargets, pushHistory, updateNote]
  );

  function handleNotePointerDown(
    e: React.PointerEvent,
    note: StickyNote,
    start: (event: PointerEvent, note: StickyNote) => void,
  ) {
    if (pinchStateRef.current || touchPointersRef.current.size > 1) return;
    if (spacePressed || e.button !== 0) return;
    e.stopPropagation();
    if (editingNoteId && editingNoteId !== note.id) setEditingNoteId(null);
    setShowMobileColors(false);
    if (e.pointerType === 'touch') {
      beginPan(e.nativeEvent, { id: note.id, onHold: start });
    } else {
      start(e.nativeEvent, note);
    }
  }

  const handleTextChange = useCallback(
    (id: string, text: string, autoHeight?: number) => {
      if (textHistoryRecordedRef.current !== id) {
        pushHistory();
        textHistoryRecordedRef.current = id;
      }

      const patch = autoHeight ? { text, height: autoHeight } : { text };
      updateNote(id, patch, { recordHistory: false });
    },
    [pushHistory, updateNote]
  );

  const handleEndEdit = useCallback(() => {
    textHistoryRecordedRef.current = null;
    setEditingNoteId(null);
  }, []);

  // Typing after a history action starts a new edit, even with the sheet open.
  const mobileHistory = (
    <MobileHistory
      canUndo={canUndo}
      canRedo={canRedo}
      undo={() => { textHistoryRecordedRef.current = null; undo(); }}
      redo={() => { textHistoryRecordedRef.current = null; redo(); }}
    />
  );

  const handleColorSwatchClick = useCallback(
    (color: NoteColor) => {
      setActiveColor(color);
      if (selectedIdsRef.current.size > 0) {
        const updates = Array.from(selectedIdsRef.current).map((id) => ({
          id,
          patch: { color },
        }));
        batchUpdateNotes(updates, { recordHistory: true, persist: true });
      }
      setShowMobileColors(false);
    },
    [batchUpdateNotes]
  );

  const zoomBy = useCallback((factor: number) => {
    const el = containerRef.current;
    const cx = (el?.clientWidth ?? 900) / 2;
    const cy = (el?.clientHeight ?? 600) / 2;
    setCamera((prev) => {
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.zoom * factor));
      const ratio = nextZoom / prev.zoom;
      return {
        zoom: nextZoom,
        x: cx - (cx - prev.x) * ratio,
        y: cy - (cy - prev.y) * ratio,
      };
    });
  }, []);

  const editingNote = editingNoteId ? notes.find((n) => n.id === editingNoteId) ?? null : null;
  const singleSelectedId = selectedIds.size === 1 ? Array.from(selectedIds)[0] : null;
  const singleSelectedNote = singleSelectedId
    ? notes.find((n) => n.id === singleSelectedId) ?? null
    : null;
  const currentDotColor: NoteColor = singleSelectedNote?.color ?? activeColor;

  const gridSpacing = Math.max(12, 24 * camera.zoom);
  const dotRadius = Math.max(0.8, 1.15 * Math.min(1.2, camera.zoom));

  return (
    <div
      ref={rootRef}
      className={['clanker-canvas-root', darkMode && 'dark', className].filter(Boolean).join(' ')}
      style={style}
      tabIndex={0}
      role="region"
      aria-label={board.title || 'Whiteboard'}
    >
      <div className="whiteboard-viewport relative w-full overflow-hidden select-none">
        {/* Infinite dot-grid canvas */}
        <div
          ref={containerRef}
          onPointerDownCapture={handleCanvasPointerDownCapture}
          onPointerDown={handleCanvasPointerDown}
          onDoubleClick={(e) => {
            if (isMobile) return; // Mobile double-tap handled in touch pointer flow
            if ((e.target as HTMLElement).closest('[data-note-id]')) return;
            const world = screenToWorld(e.clientX, e.clientY);
            addNoteAt(world.x, world.y);
          }}
          style={{
            backgroundColor: 'var(--canvas-bg)',
            backgroundImage: `radial-gradient(circle, var(--canvas-dot) ${dotRadius}px, transparent ${dotRadius}px)`,
            backgroundSize: `${gridSpacing}px ${gridSpacing}px`,
            backgroundPosition: `${camera.x}px ${camera.y}px`,
            touchAction: 'none',
          }}
          className={[
            'relative h-full w-full',
            isPanning ? 'cursor-grabbing' : spacePressed ? 'cursor-grab' : 'cursor-default',
          ].join(' ')}
        >
          {/* World space transform layer */}
          <div
            style={{
              transform: `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.zoom})`,
              transformOrigin: '0 0',
            }}
            className="pointer-events-none absolute top-0 left-0 h-0 w-0"
          >
            <div className="pointer-events-auto">
              {notes.map((note) => {
                const Element = elementKind(note) === 'note' ? StickyNoteCard : BoardMarker;
                const dimmed = spotlightIds ? !spotlightIds.has(note.id) : false;
                return (
                // The wrapper only carries the spotlight fade; elements position themselves.
                <div
                  key={note.id}
                  style={spotlightIds !== undefined ? {
                    opacity: dimmed ? 0.16 : 1,
                    filter: dimmed ? 'saturate(0.4)' : undefined,
                    transition: 'opacity 450ms ease, filter 450ms ease',
                  } : undefined}
                >
                <Element
                  note={note}
                  darkMode={darkMode}
                  isMobile={isMobile}
                  isSelected={selectedIds.has(note.id)}
                  isEditing={editingNoteId === note.id}
                  isDragging={draggingIds.has(note.id)}
                  isAgentAnimating={animatingIds?.has(note.id) ?? false}
                  isHighlighted={highlightedIds?.has(note.id) ?? false}
                  onPointerDownMove={(e, note) => handleNotePointerDown(e, note, startNoteMove)}
                  onPointerDownResize={(e, note) => handleNotePointerDown(e, note, startNoteResize)}
                  onStartEdit={(id) => {
                    setSelectedIds(new Set([id]));
                    setEditingNoteId(id);
                  }}
                  onEndEdit={handleEndEdit}
                  onTextChange={handleTextChange}
                  onDelete={(id) => {
                    deleteNotes([id]);
                    setSelectedIds((prev) => {
                      const next = new Set(prev);
                      next.delete(id);
                      return next;
                    });
                  }}
                />
                </div>
                );
              })}
            </div>

            {worldOverlay}

            {/* Smart alignment guides while dragging/resizing */}
            {snapGuides.map((g, gi) => {
              const t = 1 / camera.zoom;
              const dot = 5 / camera.zoom;
              return (
                <React.Fragment key={`${g.axis}-${g.pos}-${gi}`}>
                  <div
                    style={
                      g.axis === 'x'
                        ? { transform: `translate3d(${g.pos - t / 2}px, ${g.start}px, 0)`, width: t, height: g.end - g.start }
                        : { transform: `translate3d(${g.start}px, ${g.pos - t / 2}px, 0)`, width: g.end - g.start, height: t }
                    }
                    className="snap-guide pointer-events-none absolute top-0 left-0"
                  />
                  {g.points.map((p, pi) => (
                    <div
                      key={pi}
                      style={{
                        transform:
                          g.axis === 'x'
                            ? `translate3d(${g.pos - dot / 2}px, ${p - dot / 2}px, 0) rotate(45deg)`
                            : `translate3d(${p - dot / 2}px, ${g.pos - dot / 2}px, 0) rotate(45deg)`,
                        width: dot,
                        height: dot,
                      }}
                      className="snap-guide pointer-events-none absolute top-0 left-0"
                    />
                  ))}
                </React.Fragment>
              );
            })}

            {/* Equal-spacing cues: measured gaps with end ticks and size label */}
            {spacingGuides.map((g, gi) => {
              const t = 1 / camera.zoom;
              const tick = 8 / camera.zoom;
              const len = g.to - g.from;
              const horizontal = g.axis === 'x';
              const mid = g.from + len / 2;
              return (
                <React.Fragment key={`sp-${g.axis}-${g.from}-${g.at}-${gi}`}>
                  <div
                    style={
                      horizontal
                        ? { transform: `translate3d(${g.from}px, ${g.at - t / 2}px, 0)`, width: len, height: t }
                        : { transform: `translate3d(${g.at - t / 2}px, ${g.from}px, 0)`, width: t, height: len }
                    }
                    className="snap-guide pointer-events-none absolute top-0 left-0"
                  />
                  {[g.from, g.to].map((p) => (
                    <div
                      key={p}
                      style={
                        horizontal
                          ? { transform: `translate3d(${p - t / 2}px, ${g.at - tick / 2}px, 0)`, width: t, height: tick }
                          : { transform: `translate3d(${g.at - tick / 2}px, ${p - t / 2}px, 0)`, width: tick, height: t }
                      }
                      className="snap-guide pointer-events-none absolute top-0 left-0"
                    />
                  ))}
                  <div
                    style={{
                      transform: horizontal
                        ? `translate3d(${mid}px, ${g.at}px, 0) scale(${1 / camera.zoom}) translate(-50%, 6px)`
                        : `translate3d(${g.at}px, ${mid}px, 0) scale(${1 / camera.zoom}) translate(6px, -50%)`,
                      transformOrigin: '0 0',
                    }}
                    className="snap-label pointer-events-none absolute top-0 left-0"
                  >
                    {Math.round(len)}
                  </div>
                </React.Fragment>
              );
            })}

            {/* Marquee multi-select rectangle (desktop) */}
            {marquee && (
              <div
                style={{
                  transform: `translate3d(${Math.min(marquee.startX, marquee.currentX)}px, ${Math.min(marquee.startY, marquee.currentY)}px, 0)`,
                  width: Math.abs(marquee.currentX - marquee.startX),
                  height: Math.abs(marquee.currentY - marquee.startY),
                }}
                className="pointer-events-none absolute top-0 left-0 rounded border border-amber-500/80 bg-amber-400/15"
              />
            )}
          </div>

          {/* Empty canvas subtle onboarding hint */}
          {notes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-5">
              <div className="max-w-sm rounded-2xl border border-dashed border-[var(--surface-border)] bg-[var(--surface-panel)] px-6 py-5 text-center backdrop-blur-sm">
                <p className="font-display text-[15px] font-semibold text-[var(--ink-primary)]">
                  Blank studio canvas
                </p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
                  {isMobile
                    ? 'Tap + Note or double-tap to add a note. Drag anywhere to pan. Hold a note, then drag to move it. Pinch to zoom.'
                    : emptyHint ?? 'Double-click anywhere to drop a sticky note.'}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Mobile Floating Bottom Dock (< 640px) — single-row, thumb-sized controls */}
        <footer
          hidden={isMobile && !!editingNote}
          style={hideToolbar ? { display: 'none' } : undefined}
          className="pointer-events-none absolute right-2 bottom-[max(0.875rem,env(safe-area-inset-bottom))] left-2 z-40 flex flex-col items-center gap-2 @min-[640px]:hidden"
        >
          {/* Popover color swatch strip */}
          {showMobileColors && (
            <div className="studio-panel pointer-events-auto flex items-center gap-2 rounded-2xl px-3 py-2">
              {NOTE_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={NOTE_PALETTE[color].name}
                  onClick={() => handleColorSwatchClick(color)}
                  style={{ backgroundColor: NOTE_PALETTE[color].swatch }}
                  className={[
                    'h-7 w-7 rounded-full border border-black/20 transition-transform active:scale-95',
                    currentDotColor === color
                      ? 'scale-110 ring-2 ring-[var(--ink-primary)] ring-offset-2 ring-offset-[var(--canvas-bg)]'
                      : '',
                  ].join(' ')}
                />
              ))}
            </div>
          )}

          <div className="studio-panel pointer-events-auto flex max-w-full items-center rounded-2xl p-1">
            {mobileHistory}
            <div className="mx-1 h-5 w-px shrink-0 bg-[var(--surface-border)]" />

            {singleSelectedNote && (
              <button
                type="button"
                onClick={() => setEditingNoteId(singleSelectedNote.id)}
                aria-label="Edit note"
                className="flex h-11 w-11 items-center justify-center gap-1 rounded-xl bg-[var(--accent-primary)] text-[13px] font-semibold text-[var(--accent-primary-ink)] active:scale-[0.98] @min-[420px]:w-[72px]"
              >
                <Pencil className="h-4 w-4" />
                <span className="hidden @min-[420px]:inline">Edit</span>
              </button>
            )}
            {selectedIds.size === 0 && (
              <button
                type="button"
                onClick={addNoteCenter}
                style={{
                  backgroundColor: NOTE_PALETTE[activeColor].swatch,
                  color: NOTE_PALETTE[activeColor].lightText,
                }}
                className="flex h-11 items-center gap-1 rounded-xl px-3 text-[13.5px] font-semibold shadow-xs transition active:scale-[0.98]"
              >
                <Plus className="h-4 w-4" />
                <span>Note</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowMobileColors(v => !v)}
              aria-label={selectedIds.size ? 'Change note color' : 'Pick default sticky note color'}
              aria-expanded={showMobileColors}
              className="flex h-11 w-11 items-center justify-center rounded-xl active:bg-black/5 dark:active:bg-white/10"
            >
              <span
                style={{ backgroundColor: NOTE_PALETTE[currentDotColor].swatch }}
                className="h-6 w-6 rounded-full border border-black/20 shadow-xs"
              />
            </button>

            {selectedIds.size > 0 ? (
              <>
                <button
                  type="button"
                  onClick={duplicateSelected}
                  aria-label="Duplicate selected"
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--ink-secondary)] active:bg-black/5 dark:active:bg-white/10"
                >
                  <CopyPlus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteNotes(Array.from(selectedIds));
                    setSelectedIds(new Set());
                  }}
                  aria-label="Delete selected"
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-rose-600 active:bg-rose-500/10 dark:text-rose-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  aria-label="Clear selection"
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--ink-secondary)] active:bg-black/5 dark:active:bg-white/10"
                >
                  <X className="h-4 w-4" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => fitViewToNotes(notes)}
                aria-label="Fit all notes"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--ink-secondary)] active:bg-black/5 dark:active:bg-white/10"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </footer>

        {/* Desktop Bottom Floating Studio Toolbar (>= 640px) */}
        <footer
          style={hideToolbar ? { display: 'none' } : undefined}
          className="pointer-events-none absolute right-4 bottom-5 left-4 z-40 hidden items-center justify-center @min-[640px]:flex"
        >
          <div className="studio-panel pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-2xl px-2.5 py-1.5">
            {/* Add Note */}
            <button
              type="button"
              onClick={addNoteCenter}
              title="Add sticky note (or double-click canvas)"
              className="flex h-8 items-center gap-1.5 rounded-xl bg-amber-300/90 px-3 text-[13px] font-semibold text-amber-950 transition hover:bg-amber-300 active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" />
              <span>Note</span>
            </button>
            <button
              type="button"
              onClick={() => addMarkerCenter('text')}
              title="Add a text label"
              aria-label="Add text label"
              className="flex h-8 items-center gap-1 rounded-xl px-2.5 text-[13px] font-semibold text-[var(--ink-secondary)] transition hover:bg-black/5 hover:text-[var(--ink-primary)] dark:hover:bg-white/10"
            >
              <Type className="h-4 w-4" />
              <span>Text</span>
            </button>
            <button
              type="button"
              onClick={() => addMarkerCenter('line')}
              title="Add a line, e.g. to mark a release"
              aria-label="Add line"
              className="flex h-8 items-center gap-1 rounded-xl px-2.5 text-[13px] font-semibold text-[var(--ink-secondary)] transition hover:bg-black/5 hover:text-[var(--ink-primary)] dark:hover:bg-white/10"
            >
              <SeparatorHorizontal className="h-4 w-4" />
              <span>Line</span>
            </button>

            {/* 7 Curated Color Swatches */}
            <div className="flex items-center gap-1.5 px-1.5">
              {NOTE_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  title={
                    selectedIds.size > 0
                      ? `Recolor selected to ${NOTE_PALETTE[color].name}`
                      : `Default color: ${NOTE_PALETTE[color].name}`
                  }
                  onClick={() => handleColorSwatchClick(color)}
                  style={{ backgroundColor: NOTE_PALETTE[color].swatch }}
                  className={[
                    'h-5 w-5 rounded-full border border-black/15 transition-transform hover:scale-115',
                    activeColor === color
                      ? 'scale-110 ring-2 ring-[var(--ink-primary)] ring-offset-2 ring-offset-[var(--canvas-bg)]'
                      : '',
                  ].join(' ')}
                />
              ))}
            </div>

            <div className="mx-0.5 h-5 w-px bg-[var(--surface-border)]" />

            {/* Undo / Redo */}
            <button
              type="button"
              onClick={undo}
              disabled={!canUndo}
              title="Undo (Cmd/Ctrl+Z)"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-secondary)] transition hover:bg-black/5 hover:text-[var(--ink-primary)] disabled:opacity-35 dark:hover:bg-white/10"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!canRedo}
              title="Redo (Cmd/Ctrl+Shift+Z)"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-secondary)] transition hover:bg-black/5 hover:text-[var(--ink-primary)] disabled:opacity-35 dark:hover:bg-white/10"
            >
              <Redo2 className="h-4 w-4" />
            </button>

            {/* Selection actions */}
            {selectedIds.size > 0 && (
              <>
                <div className="mx-0.5 h-5 w-px bg-[var(--surface-border)]" />
                <button
                  type="button"
                  onClick={duplicateSelected}
                  title="Duplicate selected (Cmd/Ctrl+D)"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-secondary)] transition hover:bg-black/5 hover:text-[var(--ink-primary)] dark:hover:bg-white/10"
                >
                  <CopyPlus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteNotes(Array.from(selectedIds));
                    setSelectedIds(new Set());
                  }}
                  title="Delete selected (Delete)"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-rose-600 transition hover:bg-rose-500/10 dark:text-rose-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}

            <div className="mx-0.5 h-5 w-px bg-[var(--surface-border)]" />

            {/* Zoom controls */}
            <button
              type="button"
              onClick={() => zoomBy(0.85)}
              title="Zoom out"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-secondary)] transition hover:bg-black/5 hover:text-[var(--ink-primary)] dark:hover:bg-white/10"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCamera((prev) => ({ ...prev, zoom: 1 }))}
              title="Reset zoom to 100%"
              className="min-w-[46px] rounded-lg px-1.5 py-1 text-center text-[12px] font-medium tabular-nums text-[var(--ink-secondary)] transition hover:bg-black/5 hover:text-[var(--ink-primary)] dark:hover:bg-white/10"
            >
              {Math.round(camera.zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => zoomBy(1.18)}
              title="Zoom in"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-secondary)] transition hover:bg-black/5 hover:text-[var(--ink-primary)] dark:hover:bg-white/10"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => fitViewToNotes(notes)}
              title="Fit all notes to screen (Cmd/Ctrl+0)"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-secondary)] transition hover:bg-black/5 hover:text-[var(--ink-primary)] dark:hover:bg-white/10"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </footer>

        {/* Dedicated Mobile Note Editor Sheet (< 640px) */}
        {isMobile && editingNote && (
          <MobileNoteEditor
            historyControls={mobileHistory}
            note={editingNote}
            darkMode={darkMode}
            onTextChange={(id, text) => handleTextChange(id, text)}
            onColorChange={(id, color) => {
              textHistoryRecordedRef.current = null;
              updateNote(id, { color }, { recordHistory: true, persist: true });
            }}
            onDelete={(id) => {
              deleteNotes([id]);
              setEditingNoteId(null);
              setSelectedIds(new Set());
            }}
            onDone={handleEndEdit}
          />
        )}
      </div>
    </div>
  );
}
