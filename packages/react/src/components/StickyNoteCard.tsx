import React from 'react';
import { Trash2 } from 'lucide-react';
import {
  MAX_NOTE_HEIGHT,
  MIN_NOTE_HEIGHT,
  type StickyNote,
} from '@clanker-canvas/core';
import { NOTE_PALETTE } from '../palette.js';
import { NoteTextEditor, NoteTextView } from './NoteText.js';

interface StickyNoteCardProps {
  note: StickyNote;
  darkMode: boolean;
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

export const StickyNoteCard: React.FC<StickyNoteCardProps> = ({
  note,
  darkMode,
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
  const colors = NOTE_PALETTE[note.color] ?? NOTE_PALETTE.yellow;
  const showInlineEdit = isEditing && !isMobile;


  const bg = darkMode ? colors.darkBg : colors.lightBg;
  const border = darkMode ? colors.darkBorder : colors.lightBorder;
  const ink = darkMode ? colors.darkText : colors.lightText;
  const fold = darkMode ? colors.darkFold : colors.lightFold;

  const handleEditorChange = (nextText: string, el: HTMLDivElement) => {
    // Measure content height without the min-h-full stretch.
    const prevMin = el.style.minHeight;
    el.style.minHeight = '0';
    const contentHeight = el.scrollHeight;
    el.style.minHeight = prevMin;
    const desiredNoteHeight = Math.min(
      MAX_NOTE_HEIGHT,
      Math.max(MIN_NOTE_HEIGHT, contentHeight + 44)
    );
    const nextHeight = desiredNoteHeight > note.height ? desiredNoteHeight : undefined;
    onTextChange(note.id, nextText, nextHeight);
  };

  return (
    <div
      data-note-id={note.id}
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
        transform: `translate3d(${note.x}px, ${note.y}px, 0) rotate(var(--tilt, 0deg))`,
        width: note.width,
        height: note.height,
        zIndex: isDragging ? 9999 : note.zIndex,
        backgroundColor: bg,
        borderColor: isSelected ? (darkMode ? '#f59e0b' : '#b45309') : border,
        color: ink,
        touchAction: 'none',
      }}
      className={[
        'group absolute top-0 left-0 flex flex-col rounded-[6px] border select-none',
        isDragging ? 'sticky-note-shadow-lifted cursor-grabbing' : 'sticky-note-shadow cursor-grab',
        isSelected ? 'ring-2 ring-amber-500/70' : '',
        isAgentAnimating ? 'note-agent-transition' : '',
        isHighlighted ? 'agent-highlight-ring' : '',
      ].join(' ')}
    >
      {/* Desktop quick delete strip (on mobile these live in the big thumb-friendly dock) */}
      {!isMobile && (
        <div
          className={[
            'flex h-6 shrink-0 items-center justify-end px-2.5 pt-1 transition-opacity duration-150',
            isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
          ].join(' ')}
        >
          <button
            type="button"
            title="Delete note"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDelete(note.id);
            }}
            className="rounded p-0.5 opacity-60 transition hover:bg-black/10 hover:opacity-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Note body */}
      <div
        className={[
          'relative flex-1 overflow-hidden px-3.5 pb-3.5',
          isMobile ? 'pt-3' : 'pt-0.5',
        ].join(' ')}
      >
        {showInlineEdit ? (
          <NoteTextEditor
            text={note.text}
            autoFocusKey={note.id}
            onChange={handleEditorChange}
            onBlur={onEndEdit}
            onDone={onEndEdit}
            placeholder="Write a thought…"
            style={{ color: ink }}
            className="relative min-h-full w-full font-note text-[15px] leading-[1.45] font-medium"
          />
        ) : note.text ? (
          <NoteTextView
            text={note.text}
            className="h-full w-full overflow-hidden whitespace-pre-wrap break-words font-note text-[15px] leading-[1.45] font-medium"
          />
        ) : (
          <div className="font-note text-[15px] leading-[1.45] font-medium">
            <span className="italic opacity-45">
              {isMobile ? 'Tap to edit…' : 'Double-click to write…'}
            </span>
          </div>
        )}
      </div>

      {/* Bottom-right tactile corner fold with generous touch resize hit zone */}
      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          onPointerDownResize(e, note);
        }}
        title={isMobile ? 'Hold and drag to resize' : 'Drag to resize'}
        className="absolute -right-2 -bottom-2 flex h-9 w-9 cursor-nwse-resize items-end justify-end p-2"
      >
        <div
          style={{
            background: `linear-gradient(135deg, ${fold} 0%, ${fold} 50%, transparent 50%)`,
          }}
          className={[
            'h-4 w-4 rounded-br-[5px] transition-opacity',
            isSelected ? 'opacity-100' : 'opacity-75 group-hover:opacity-100',
          ].join(' ')}
        />
      </div>
    </div>
  );
};
