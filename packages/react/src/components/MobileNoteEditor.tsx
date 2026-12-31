import React from 'react';
import { Check, Diamond, Square, Trash2 } from 'lucide-react';
import { elementKind, isBox, isCard, NOTE_COLORS, type CardKind, type NoteColor, type StickyNote } from '@clanker-canvas/core';
import { NOTE_PALETTE } from '../palette.js';
import { NoteTextEditor } from './NoteText.js';

interface MobileNoteEditorProps {
  note: StickyNote;
  historyControls: React.ReactNode;
  darkMode: boolean;
  onTextChange: (id: string, text: string) => void;
  onColorChange: (id: string, color: NoteColor) => void;
  onShapeChange: (note: StickyNote, kind: CardKind) => void;
  onDelete: (id: string) => void;
  onDone: () => void;
}

export const MobileNoteEditor: React.FC<MobileNoteEditorProps> = ({
  note,
  historyControls,
  darkMode,
  onTextChange,
  onColorChange,
  onShapeChange,
  onDelete,
  onDone,
}) => {
  const colors = NOTE_PALETTE[note.color] ?? NOTE_PALETTE.yellow;

  const bg = darkMode ? colors.darkBg : colors.lightBg;
  const border = darkMode ? colors.darkBorder : colors.lightBorder;
  const ink = darkMode ? colors.darkText : colors.lightText;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isBox(note) ? 'Edit box title' : 'Edit sticky note'}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          onDone();
        }
      }}
      className="absolute inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/35 px-3 pt-[calc(max(0.75rem,env(safe-area-inset-top))+3.5rem)] pb-3 backdrop-blur-[2px]"
    >
      <div
        style={{
          backgroundColor: bg,
          borderColor: border,
          color: ink,
        }}
        className="sticky-note-shadow-lifted flex w-full max-w-md flex-col overflow-hidden rounded-2xl border"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-black/10 px-2 py-1 dark:border-white/10">
          {historyControls}
          <button
            type="button"
            onClick={onDone}
            className="flex h-10 items-center gap-1.5 rounded-xl bg-black/85 px-4 text-[14px] font-semibold text-white transition active:scale-[0.98] dark:bg-white/90 dark:text-stone-950"
          >
            <Check className="h-4 w-4" />
            <span>Done</span>
          </button>
        </div>

        {/* Textarea uses 16px font to prevent iOS Safari auto-zoom */}
        <div className="p-4 pb-2">
          <NoteTextEditor
            text={note.text}
            autoFocusKey={note.id}
            onChange={(text) => onTextChange(note.id, text)}
            onDone={onDone}
            placeholder={isBox(note) ? 'Name this box…' : 'Write a thought…'}
            style={{ color: ink }}
            className="relative max-h-[35dvh] min-h-[108px] w-full overflow-y-auto font-note text-[16px] leading-[1.5] font-medium"
          />
        </div>

        {/* Large touch-friendly color picker */}
        <div className="flex items-center justify-between gap-2 border-t border-black/10 px-4 py-3 dark:border-white/10">
          <div className="flex items-center gap-2">
            {NOTE_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={NOTE_PALETTE[c].name}
                onClick={() => onColorChange(note.id, c)}
                style={{ backgroundColor: NOTE_PALETTE[c].swatch }}
                className={[
                  'h-7 w-7 rounded-full border border-black/20 transition-transform active:scale-95',
                  note.color === c
                    ? 'scale-110 ring-2 ring-black/60 ring-offset-2 ring-offset-transparent dark:ring-white/80'
                    : '',
                ].join(' ')}
              />
            ))}
          </div>
        </div>

        {/* Action row */}
        <div className="flex items-center justify-between border-t border-black/10 bg-black/[0.03] px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.04]">
          <button
            type="button"
            onClick={() => onDelete(note.id)}
            className="flex h-10 items-center gap-1.5 rounded-xl px-3 text-[14px] font-semibold text-rose-700 transition active:bg-rose-500/15 dark:text-rose-300"
          >
            <Trash2 className="h-4 w-4" />
            <span>Delete</span>
          </button>
          {isCard(note) && (
            <button
              type="button"
              onClick={() => onShapeChange(note, elementKind(note) === 'decision' ? 'note' : 'decision')}
              className="flex h-10 items-center gap-1.5 rounded-xl px-3 text-[14px] font-semibold transition active:bg-black/10 dark:active:bg-white/10"
            >
              {elementKind(note) === 'decision' ? <Square className="h-4 w-4" /> : <Diamond className="h-4 w-4" />}
              <span>{elementKind(note) === 'decision' ? 'Make it a note' : 'Make it a decision'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
