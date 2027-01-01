import React from 'react';
import { Trash2 } from 'lucide-react';
import { ELEMENT_SIZE, elementKind, type StickyNote } from '@clanker-canvas/core';
import { NoteTextEditor, NoteTextView } from './NoteText.js';

interface BoardMarkerProps {
  note: StickyNote;
  isMobile: boolean;
  isSelected: boolean;
  isEditing: boolean;
  isDragging: boolean;
  isAgentAnimating: boolean;
  isHighlighted: boolean;
  onPointerDownMove: (e: React.PointerEvent, note: StickyNote) => void;
  onPointerDownResize: (e: React.PointerEvent, note: StickyNote) => void;
  onStartEdit: (id: string) => void;
  onEndEdit: () => void;
  onTextChange: (id: string, text: string, autoHeight?: number) => void;
  onDelete: (id: string) => void;
}

/**
 * Non-note board elements: a free-standing text label, or a horizontal line with an
 * optional label (e.g. a release line in a story map). Same gestures as sticky notes.
 */
export const BoardMarker: React.FC<BoardMarkerProps> = ({
  note,
  isMobile,
  isSelected,
  isEditing,
  isDragging,
  isAgentAnimating,
  isHighlighted,
  onPointerDownMove,
  onPointerDownResize,
  onStartEdit,
  onEndEdit,
  onTextChange,
  onDelete,
}) => {
  const isLine = elementKind(note) === 'line';
  const showInlineEdit = isEditing && !isMobile;

  const handleEditorChange = (nextText: string, el: HTMLDivElement) => {
    if (isLine) {
      onTextChange(note.id, nextText);
      return;
    }
    // Labels grow with their text, like notes.
    const prevMin = el.style.minHeight;
    el.style.minHeight = '0';
    const contentHeight = el.scrollHeight;
    el.style.minHeight = prevMin;
    const { minHeight, maxHeight } = ELEMENT_SIZE.text;
    const desired = Math.min(maxHeight, Math.max(minHeight, contentHeight + 8));
    onTextChange(note.id, nextText, desired > note.height ? desired : undefined);
  };

  const textClass = isLine
    ? 'font-display text-[13px] font-bold uppercase leading-[1.35] tracking-[0.06em]'
    : 'font-display text-[20px] font-bold leading-[1.35] tracking-tight';
  const placeholder = isLine ? 'Name this release…' : 'Label…';

  const text = showInlineEdit ? (
    <NoteTextEditor
      text={note.text}
      autoFocusKey={note.id}
      onChange={handleEditorChange}
      onBlur={onEndEdit}
      onDone={onEndEdit}
      placeholder={placeholder}
      className={`relative min-h-full w-full ${textClass}`}
    />
  ) : note.text ? (
    <NoteTextView
      text={note.text}
      className={`h-full w-full overflow-hidden whitespace-pre-wrap break-words ${textClass}`}
    />
  ) : (
    <div
      data-editor-only
      className={[
        textClass,
        'italic opacity-40 transition-opacity',
        // An unnamed line shows its hint only on hover or selection.
        isLine && !isSelected ? 'opacity-0 group-hover:opacity-40' : '',
      ].join(' ')}
    >
      {isLine ? (isMobile ? 'Tap to name' : 'Double-click to name') : isMobile ? 'Tap to edit' : 'Double-click to write'}
    </div>
  );

  return (
    <div
      data-note-id={note.id}
      data-kind={isLine ? 'line' : 'text'}
      onPointerDown={(e) => {
        if (showInlineEdit) {
          e.stopPropagation();
          return;
        }
        onPointerDownMove(e, note);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onStartEdit(note.id);
      }}
      style={{
        transform: `translate3d(${note.x}px, ${note.y}px, 0)`,
        width: note.width,
        height: note.height,
        zIndex: isDragging ? 9999 : note.zIndex,
        color: 'var(--ink-primary)',
        touchAction: 'none',
      }}
      className={[
        'group absolute top-0 left-0 rounded-md select-none',
        isDragging ? 'cursor-grabbing' : 'cursor-grab',
        isSelected
          ? 'outline-2 outline-offset-2 outline-amber-500/70 outline'
          : 'hover:outline hover:outline-1 hover:outline-offset-2 hover:outline-dashed hover:outline-[var(--ink-muted)]',
        isAgentAnimating ? 'note-agent-transition' : '',
        isHighlighted ? 'agent-highlight-ring' : '',
      ].join(' ')}
    >
      {isLine ? (
        <>
          {/* Label sits above the rule, at its left end. */}
          <div className="absolute inset-x-0 top-0 h-[22px] overflow-hidden px-1 text-[var(--ink-secondary)]">
            {text}
          </div>
          <div
            aria-hidden
            className="absolute inset-x-0 bottom-[7px] border-t-2 border-dashed border-[var(--ink-secondary)] opacity-70"
          />
        </>
      ) : (
        <div className="h-full w-full overflow-hidden px-1.5 py-0.5">{text}</div>
      )}

      {/* Delete (desktop; on mobile the dock has it) */}
      {!isMobile && (
        <button
          type="button"
          title={isLine ? 'Delete line' : 'Delete label'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(note.id);
          }}
          className={[
            'absolute -top-3 right-5 flex h-6 w-6 items-center justify-center rounded-md bg-[var(--surface-panel)] text-[var(--ink-secondary)] shadow-xs transition hover:text-[var(--ink-primary)]',
            isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
          ].join(' ')}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}

      {/* Resize: lines stretch from their right end; labels from the corner. */}
      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          onPointerDownResize(e, note);
        }}
        title={isMobile ? 'Hold and drag to resize' : isLine ? 'Drag to lengthen' : 'Drag to resize'}
        className={[
          'absolute flex items-center justify-center',
          isLine ? '-right-3 bottom-[-4px] h-6 w-6 cursor-ew-resize' : '-right-2 -bottom-2 h-6 w-6 cursor-nwse-resize',
        ].join(' ')}
      >
        <div
          className={[
            'h-2.5 w-2.5 border-2 border-amber-600 bg-[var(--canvas-bg)] transition-opacity',
            isLine ? 'rounded-full' : 'rounded-[2px]',
            isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
          ].join(' ')}
        />
      </div>
    </div>
  );
};
