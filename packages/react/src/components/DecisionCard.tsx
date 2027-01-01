import React from 'react';
import { Trash2 } from 'lucide-react';
import { DECISION_TEXT, ELEMENT_SIZE } from '@clanker-canvas/core';
import { NOTE_PALETTE } from '../palette.js';
import { NoteTextEditor, NoteTextView } from './NoteText.js';
import type { StickyNoteCardProps } from './StickyNoteCard.js';

/** A sticky note shaped as a diamond, for a question with several ways on. */
export const DecisionCard: React.FC<StickyNoteCardProps> = ({
  note, darkMode, isMobile, isSelected, isEditing, isDragging, isAgentAnimating, isHighlighted,
  onPointerDownMove, onPointerDownResize, onStartEdit, onEndEdit, onTextChange, onDelete,
}) => {
  const colors = NOTE_PALETTE[note.color] ?? NOTE_PALETTE.yellow;
  const showInlineEdit = isEditing && !isMobile;
  const textClass = 'font-note text-[15px] leading-[1.45] font-medium text-center';

  const handleEditorChange = (nextText: string, el: HTMLDivElement) => {
    const { maxHeight } = ELEMENT_SIZE.decision;
    const wanted = Math.min(maxHeight, Math.ceil(el.scrollHeight / DECISION_TEXT.height));
    onTextChange(note.id, nextText, wanted > note.height ? wanted : undefined);
  };

  const { width: w, height: h } = note;
  return (
    // Only the diamond takes clicks. The corners around it belong to the canvas.
    <div
      data-note-id={note.id}
      data-kind="decision"
      onPointerDown={(e) => {
        if (showInlineEdit) e.stopPropagation();
        else onPointerDownMove(e, note);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onStartEdit(note.id);
      }}
      style={{
        transform: `translate3d(${note.x}px, ${note.y}px, 0)`,
        width: w,
        height: h,
        zIndex: isDragging ? 9999 : note.zIndex,
        color: darkMode ? colors.darkText : colors.lightText,
        touchAction: 'none',
      }}
      className={[
        'group decision-card absolute top-0 left-0 select-none',
        isDragging ? 'decision-lifted cursor-grabbing' : 'cursor-grab',
        isAgentAnimating ? 'note-agent-transition' : '',
      ].join(' ')}
    >
      <svg width={w} height={h} className="absolute inset-0 overflow-visible" aria-hidden>
        {(isSelected || isHighlighted) && (
          <polygon data-editor-only points={`${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`} className="decision-ring" />
        )}
        <polygon
          points={`${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`}
          className="decision-shape"
          style={{
            fill: darkMode ? colors.darkBg : colors.lightBg,
            stroke: isSelected ? (darkMode ? '#f59e0b' : '#b45309') : darkMode ? colors.darkBorder : colors.lightBorder,
          }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
        <div className="pointer-events-auto max-h-full" style={{ width: w * DECISION_TEXT.width }}>
          {showInlineEdit ? (
            <NoteTextEditor
              text={note.text}
              autoFocusKey={note.id}
              onChange={handleEditorChange}
              onBlur={onEndEdit}
              onDone={onEndEdit}
              placeholder="Ask a question…"
              className={`relative w-full ${textClass}`}
            />
          ) : note.text ? (
            <NoteTextView text={note.text} className={`w-full whitespace-pre-wrap break-words ${textClass}`} />
          ) : (
            <div data-editor-only className={`${textClass} italic opacity-45`}>{isMobile ? 'Tap to edit…' : 'Double-click to write…'}</div>
          )}
        </div>
      </div>

      {!isMobile && (
        <button
          type="button"
          title="Delete decision"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(note.id);
          }}
          style={{ left: w * 0.75, top: h * 0.25 }}
          className={[
            'pointer-events-auto absolute -mt-6 ml-1 rounded bg-[var(--surface-panel)] p-1 text-[var(--ink-secondary)] shadow-xs transition hover:text-[var(--ink-primary)]',
            isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
          ].join(' ')}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}

      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          onPointerDownResize(e, note);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        title={isMobile ? 'Hold and drag to resize' : 'Drag to resize'}
        style={{ left: w * 0.75, top: h * 0.75 }}
        className="pointer-events-auto absolute -mt-2 -ml-2 flex h-8 w-8 cursor-nwse-resize items-center justify-center"
      >
        <div
          className={[
            'h-2.5 w-2.5 rounded-[2px] border-2 border-amber-600 bg-[var(--canvas-bg)] transition-opacity',
            isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
          ].join(' ')}
        />
      </div>
    </div>
  );
};
