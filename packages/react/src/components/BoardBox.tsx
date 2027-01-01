import React from 'react';
import { Trash2 } from 'lucide-react';
import { NOTE_PALETTE } from '../palette.js';
import { NoteTextEditor, NoteTextView } from './NoteText.js';
import type { StickyNoteCardProps } from './StickyNoteCard.js';

/**
 * A titled rectangle to group elements in. It sits behind everything else, and dragging it
 * takes along whatever is completely inside. Same gestures as sticky notes.
 */
export const BoardBox: React.FC<StickyNoteCardProps> = ({
  note, darkMode, isMobile, isSelected, isEditing, isDragging, isAgentAnimating, isHighlighted,
  onPointerDownMove, onPointerDownResize, onStartEdit, onEndEdit, onTextChange, onDelete,
}) => {
  const colors = NOTE_PALETTE[note.color] ?? NOTE_PALETTE.sand;
  const showInlineEdit = isEditing && !isMobile;
  const titleClass = 'font-display text-[17px] font-bold leading-[1.35] tracking-tight';
  const edge = darkMode ? colors.darkText : colors.lightText;

  return (
    <div
      data-note-id={note.id}
      data-kind="box"
      onPointerDown={(e) => onPointerDownMove(e, note)}
      style={{
        transform: `translate3d(${note.x}px, ${note.y}px, 0)`,
        width: note.width,
        height: note.height,
        // Behind arrows and notes, whatever its place in the stacking order.
        zIndex: 0,
        backgroundColor: `color-mix(in srgb, ${darkMode ? colors.darkBg : colors.lightBg} 45%, transparent)`,
        borderColor: isSelected ? (darkMode ? '#f59e0b' : '#b45309') : `color-mix(in srgb, ${edge} 45%, transparent)`,
        color: darkMode ? colors.darkText : colors.lightText,
        touchAction: 'none',
      }}
      className={[
        'group absolute top-0 left-0 rounded-[10px] border-2 select-none',
        isDragging ? 'cursor-grabbing' : 'cursor-grab',
        isSelected ? 'ring-2 ring-amber-500/70' : '',
        isAgentAnimating ? 'note-agent-transition' : '',
        isHighlighted ? 'agent-highlight-ring' : '',
      ].join(' ')}
    >
      {/* Double-clicking the title edits it. Anywhere else in the box adds a note, as on the canvas. */}
      <div
        data-box-title
        onPointerDown={(e) => { if (showInlineEdit) e.stopPropagation(); }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onStartEdit(note.id);
        }}
        className="max-h-full overflow-hidden px-3.5 pt-2.5 pr-10 pb-1.5"
      >
        {showInlineEdit ? (
          <NoteTextEditor
            text={note.text}
            autoFocusKey={note.id}
            onChange={(text) => onTextChange(note.id, text)}
            onBlur={onEndEdit}
            onDone={onEndEdit}
            placeholder="Name this box…"
            className={`relative min-h-full w-full ${titleClass}`}
          />
        ) : note.text ? (
          <NoteTextView text={note.text} className={`w-full whitespace-pre-wrap break-words ${titleClass}`} />
        ) : (
          <div data-editor-only className={`${titleClass} italic transition-opacity ${isSelected ? 'opacity-45' : 'opacity-0 group-hover:opacity-45'}`}>
            {isMobile ? 'Tap to name' : 'Double-click to name'}
          </div>
        )}
      </div>

      {!isMobile && (
        <button
          type="button"
          title="Delete box, keep its contents"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(note.id);
          }}
          className={[
            'absolute top-2 right-2 rounded p-1 transition hover:bg-black/10',
            isSelected ? 'opacity-70 hover:opacity-100' : 'opacity-0 group-hover:opacity-60',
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
        className="absolute -right-3 -bottom-3 flex h-8 w-8 cursor-nwse-resize items-center justify-center"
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
