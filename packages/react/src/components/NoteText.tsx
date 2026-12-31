import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { htmlToText, textToHtml } from '../noteText.js';

/** Read-only rendering that matches the editor's paragraph layout exactly. */
export const NoteTextView: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  // textToHtml escapes all text and only emits <p>, <br>, <strong>, <em> and web links.
  const html = useMemo(() => textToHtml(text, true), [text]);
  return (
    <div
      className={['note-text', className].filter(Boolean).join(' ')}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

/** Only bold and italic are allowed; every other formatting input is blocked. */
const ALLOWED_FORMATS = new Set(['formatBold', 'formatItalic']);

interface NoteTextEditorProps {
  text: string;
  placeholder: string;
  className?: string;
  style?: React.CSSProperties;
  onChange: (text: string, el: HTMLDivElement) => void;
  onBlur?: () => void;
  onDone: () => void;
  autoFocusKey?: unknown;
}

/**
 * Minimal paragraph editor. Enter starts a new paragraph (small gap),
 * Shift+Enter inserts a soft line break, Cmd/Ctrl+B bold, Cmd/Ctrl+I italic.
 * Stored as Markdown-flavoured plain text via noteText.ts.
 */
export const NoteTextEditor: React.FC<NoteTextEditorProps> = ({
  text,
  placeholder,
  className,
  style,
  onChange,
  onBlur,
  onDone,
  autoFocusKey,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const lastText = useRef<string | null>(null);

  // Sync external text into the DOM only when it differs from what we emitted,
  // so the caret isn't disturbed while typing.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || text === lastText.current) return;
    el.innerHTML = textToHtml(text);
    lastText.current = text;
    el.dataset.empty = text === '' ? 'true' : 'false';
  }, [text]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    try {
      document.execCommand('defaultParagraphSeparator', false, 'p');
      document.execCommand('styleWithCSS', false, 'false');
    } catch {
      /* not supported: htmlToText handles <div> too */
    }
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, [autoFocusKey]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const guard = (e: InputEvent) => {
      if (e.inputType.startsWith('format') && !ALLOWED_FORMATS.has(e.inputType)) {
        e.preventDefault();
      }
      // Rich drops would bring in foreign markup; onDrop inserts plain text instead.
      if (e.inputType === 'insertFromDrop') e.preventDefault();
    };
    el.addEventListener('beforeinput', guard);
    return () => el.removeEventListener('beforeinput', guard);
  }, []);

  const emit = () => {
    const el = ref.current;
    if (!el) return;
    const next = htmlToText(el);
    el.dataset.empty = next === '' ? 'true' : 'false';
    if (next === lastText.current) return;
    lastText.current = next;
    onChange(next, el);
  };

  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      data-placeholder={placeholder}
      spellCheck
      style={style}
      className={['note-text note-text-editor outline-none select-text', className].filter(Boolean).join(' ')}
      onInput={emit}
      onBlur={onBlur}
      onDrop={(e) => {
        const plain = e.dataTransfer.getData('text/plain');
        e.preventDefault();
        if (plain) document.execCommand('insertText', false, plain.replace(/\r\n?/g, '\n'));
      }}
      onPaste={(e) => {
        e.preventDefault();
        // Every inserted newline starts a paragraph, so a blank line must not add an empty one.
        const plain = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n{2,}/g, '\n');
        document.execCommand('insertText', false, plain);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'Enter')) {
          e.preventDefault();
          onDone();
          return;
        }
        if (e.metaKey || e.ctrlKey) {
          const k = e.key.toLowerCase();
          if (k === 'b' || k === 'i') {
            e.preventDefault();
            document.execCommand(k === 'b' ? 'bold' : 'italic');
            emit();
            return;
          }
          // Block every other formatting shortcut (underline, etc.).
          if (k === 'u') {
            e.preventDefault();
            return;
          }
        }
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          document.execCommand(e.shiftKey ? 'insertLineBreak' : 'insertParagraph');
        }
      }}
    />
  );
};
