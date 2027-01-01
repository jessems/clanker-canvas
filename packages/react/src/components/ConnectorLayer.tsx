import React, { memo, useMemo, useRef, useState } from 'react';
import {
  connectorGeometry, connectorPlaces, CONNECTOR_LIMITS,
  type Box, type Connector, type ConnectorGeometry, type ConnectorPlace, type ConnectorSide, type Point, type StickyNote,
} from '@clanker-canvas/core';

export type ConnectorEnd = 'from' | 'to';

/** An arrow being drawn, or an end being dragged somewhere else. */
export interface ConnectorDraft {
  /** The connector whose end is being moved. Absent for a new arrow. */
  id?: string;
  route: Connector['route'];
  /** Element, or a free point while the pointer is over the empty canvas. */
  from: string | Point;
  to: string | Point;
  fromSide?: ConnectorSide;
  toSide?: ConnectorSide;
  fromAt?: number;
  toAt?: number;
}

interface ConnectorLayerProps {
  notes: readonly StickyNote[];
  connectors: readonly Connector[];
  zoom: number;
  isMobile: boolean;
  selectedId: string | null;
  editingId: string | null;
  draft: ConnectorDraft | null;
  /** Elements gliding to a new place. Their arrows fade back in once they arrive. */
  animatingIds?: ReadonlySet<string>;
  spotlightIds?: ReadonlySet<string> | null;
  onPointerDown: (e: React.PointerEvent, id: string) => void;
  onEndPointerDown: (e: React.PointerEvent, id: string, end: ConnectorEnd) => void;
  onBendPointerDown: (e: React.PointerEvent, id: string, axis: 'x' | 'y') => void;
  onStartEdit: (id: string) => void;
  onLabelDone: (id: string, label: string | null) => void;
}

const CORNER = 12;
const HEAD = 11;

/** SVG path through the points, with rounded corners. */
export function connectorPath(points: readonly Point[]): string {
  const n = (v: number) => +v.toFixed(2);
  let d = `M${n(points[0].x)} ${n(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const before = Math.hypot(b.x - a.x, b.y - a.y);
    const after = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(CORNER, before / 2, after / 2);
    if (r < 0.5) { d += `L${n(b.x)} ${n(b.y)}`; continue; }
    d += `L${n(b.x + ((a.x - b.x) / before) * r)} ${n(b.y + ((a.y - b.y) / before) * r)}`
      + `Q${n(b.x)} ${n(b.y)} ${n(b.x + ((c.x - b.x) / after) * r)} ${n(b.y + ((c.y - b.y) / after) * r)}`;
  }
  const end = points[points.length - 1];
  return `${d}L${n(end.x)} ${n(end.y)}`;
}

function headPath(points: readonly Point[]): string {
  const tip = points[points.length - 1];
  const before = points[points.length - 2] ?? tip;
  const angle = Math.atan2(tip.y - before.y, tip.x - before.x);
  const wing = (turn: number) =>
    `${(tip.x - HEAD * Math.cos(angle + turn)).toFixed(2)} ${(tip.y - HEAD * Math.sin(angle + turn)).toFixed(2)}`;
  return `M${wing(0.5)}L${tip.x.toFixed(2)} ${tip.y.toFixed(2)}L${wing(-0.5)}`;
}

const boxOf = (end: string | Point, notes: ReadonlyMap<string, StickyNote>): Box | undefined =>
  typeof end === 'string' ? notes.get(end) : { ...end, width: 0, height: 0 };

interface ArrowProps extends Pick<ConnectorLayerProps, 'isMobile' | 'onPointerDown' | 'onStartEdit'> {
  connector: Connector;
  from: StickyNote;
  to: StickyNote;
  place: ConnectorPlace;
  selected: boolean;
  dimmed: boolean;
  settling: boolean;
}

const samePlace = (a: ConnectorPlace, b: ConnectorPlace) =>
  (['fromSide', 'toSide', 'from', 'to', 'rank', 'sharing', 'lane'] as const).every((k) => a[k] === b[k]);

/** Moving one element can shift arrows elsewhere on the board, but most stay as they were. */
function useStablePlaces(notes: readonly StickyNote[], connectors: readonly Connector[]): Map<string, ConnectorPlace> {
  const previous = useRef<Map<string, ConnectorPlace>>(new Map());
  return useMemo(() => {
    const next = connectorPlaces(notes, connectors);
    for (const [id, place] of next) {
      const before = previous.current.get(id);
      if (before && samePlace(before, place)) next.set(id, before);
    }
    previous.current = next;
    return next;
  }, [notes, connectors]);
}

/** Only redrawn when one of its two elements, or the arrow itself, changes. */
const Arrow = memo(function Arrow({
  connector, from, to, place, selected, dimmed, settling, onPointerDown, onStartEdit,
}: ArrowProps) {
  const { points } = connectorGeometry(from, to, connector, place);
  const d = connectorPath(points);
  return (
    <g
      data-connector-id={connector.id}
      className={[
        'connector', selected ? 'connector-selected' : '', settling ? 'connector-settling' : '',
      ].filter(Boolean).join(' ')}
      style={{ opacity: dimmed ? 0.12 : undefined }}
      onPointerDown={(e) => onPointerDown(e, connector.id)}
      onDoubleClick={(e) => { e.stopPropagation(); onStartEdit(connector.id); }}
    >
      <path d={d} className="connector-hit" />
      <path d={d} className="connector-line" />
      <path d={headPath(points)} className="connector-line" />
    </g>
  );
});

function LabelEditor({ label, onDone }: { label: string; onDone: (label: string | null) => void }) {
  const [text, setText] = useState(label);
  // Removing the field on Escape can still fire a blur.
  const finished = useRef(false);
  const finish = (next: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(next);
  };
  return (
    <input
      autoFocus
      aria-label="Arrow label"
      value={text}
      maxLength={CONNECTOR_LIMITS.label}
      size={Math.max(6, Math.min(36, text.length + 1))}
      placeholder="Label…"
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={() => finish(text)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
        if (e.key === 'Escape') finish(null);
      }}
      className="connector-label-input"
    />
  );
}

/**
 * Arrows between elements. Their paths are derived from where the two elements are, so they
 * follow every move, resize and layout, local or remote, without being saved again.
 */
export function ConnectorLayer(props: ConnectorLayerProps) {
  const {
    notes, connectors, zoom, isMobile, selectedId, editingId, draft, animatingIds, spotlightIds,
    onPointerDown, onEndPointerDown, onBendPointerDown, onStartEdit, onLabelDone,
  } = props;
  const byId = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);
  const places = useStablePlaces(notes, connectors);
  const shown = connectors.flatMap((connector) => {
    const from = byId.get(connector.from);
    const to = byId.get(connector.to);
    const place = places.get(connector.id);
    return from && to && place && connector.id !== draft?.id ? [{ connector, from, to, place }] : [];
  });
  const dim = (c: Connector) => (spotlightIds ? !(spotlightIds.has(c.from) && spotlightIds.has(c.to)) : false);
  const settling = (c: Connector) => Boolean(animatingIds?.has(c.from) || animatingIds?.has(c.to));

  const draftFrom = draft && boxOf(draft.from, byId);
  const draftTo = draft && boxOf(draft.to, byId);
  const draftPoints = draft && draftFrom && draftTo ? connectorGeometry(draftFrom, draftTo, draft).points : null;

  return (
    <>
      <svg className="connector-layer" width="1" height="1" aria-hidden>
        {shown.map(({ connector, from, to, place }) => (
          <Arrow
            key={connector.id}
            connector={connector}
            from={from}
            to={to}
            place={place}
            isMobile={isMobile}
            selected={connector.id === selectedId}
            dimmed={dim(connector)}
            settling={settling(connector)}
            onPointerDown={onPointerDown}
            onStartEdit={onStartEdit}
          />
        ))}
        {draftPoints && (
          <g className="connector connector-draft">
            <path d={connectorPath(draftPoints)} className="connector-line" />
            <path d={headPath(draftPoints)} className="connector-line" />
          </g>
        )}
      </svg>
      {shown.map(({ connector, from, to, place }) => {
        const editing = connector.id === editingId;
        if (!connector.label && !editing) return null;
        const { label } = connectorGeometry(from, to, connector, place);
        return (
          <div
            key={connector.id}
            data-connector-label={connector.id}
            style={{
              transform: `translate3d(${label.x}px, ${label.y}px, 0) translate(-50%, -50%)`,
              opacity: dim(connector) ? 0.12 : undefined,
              zIndex: editing ? 100000 : undefined,
            }}
            className={['connector-label', settling(connector) ? 'connector-settling' : ''].join(' ')}
            onPointerDown={(e) => onPointerDown(e, connector.id)}
            onDoubleClick={(e) => { e.stopPropagation(); onStartEdit(connector.id); }}
          >
            {editing
              ? <LabelEditor label={connector.label ?? ''} onDone={(text) => onLabelDone(connector.id, text)} />
              : connector.label}
          </div>
        );
      })}
      {shown.filter(({ connector }) => connector.id === selectedId && !editingId).map(({ connector, from, to, place }) => (
        <Handles
          key={connector.id}
          connector={connector}
          geometry={connectorGeometry(from, to, connector, place)}
          zoom={zoom}
          isMobile={isMobile}
          onEndPointerDown={onEndPointerDown}
          onBendPointerDown={onBendPointerDown}
        />
      ))}
    </>
  );
}

function Handles({ connector, geometry, zoom, isMobile, onEndPointerDown, onBendPointerDown }: {
  connector: Connector;
  geometry: ConnectorGeometry;
} & Pick<ConnectorLayerProps, 'zoom' | 'isMobile' | 'onEndPointerDown' | 'onBendPointerDown'>) {
  const { points, bend, label } = geometry;
  const size = (isMobile ? 36 : 22) / zoom;
  const handle = (p: Point, title: string, cursor: string, className: string, start: (e: React.PointerEvent) => void) => (
    <div
      title={title}
      onPointerDown={start}
      onDoubleClick={(e) => e.stopPropagation()}
      style={{ transform: `translate3d(${p.x - size / 2}px, ${p.y - size / 2}px, 0)`, width: size, height: size, cursor }}
      data-editor-only
      className="connector-handle"
    >
      <div className={className} style={{ transform: `scale(${1 / zoom})` }} />
    </div>
  );
  const mid = bend && { x: (bend.a.x + bend.b.x) / 2, y: (bend.a.y + bend.b.y) / 2 };
  // Keep the handle out from under a label on the same stretch.
  const covered = mid && connector.label && Math.hypot(mid.x - label.x, mid.y - label.y) < 1;
  const grip = bend && mid && (covered ? { x: (bend.a.x + 3 * bend.b.x) / 4, y: (bend.a.y + 3 * bend.b.y) / 4 } : mid);
  return (
    <>
      {bend && grip && handle(grip, 'Drag to move this turn', bend.axis === 'x' ? 'ew-resize' : 'ns-resize',
        'connector-dot connector-dot-bend', (e) => onBendPointerDown(e, connector.id, bend.axis))}
      {handle(points[0], 'Drag to another element, or along the edge', 'grab', 'connector-dot',
        (e) => onEndPointerDown(e, connector.id, 'from'))}
      {handle(points[points.length - 1], 'Drag to another element, or along the edge', 'grab', 'connector-dot',
        (e) => onEndPointerDown(e, connector.id, 'to'))}
    </>
  );
}
