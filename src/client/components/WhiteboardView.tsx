import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, MessageSquare, Moon, Play, Send, Sun } from 'lucide-react';
import {
  Whiteboard, WalkthroughOverlay, useBoardState, useWalkthroughPlayer, useWhiteboard,
} from '@clanker-canvas/react';
import { useBoardSocket } from '../hooks/useBoardSocket.js';
import { rememberBoard } from '../recentBoards.js';

interface WhiteboardViewProps {
  boardId: string;
  /** Opened from `/<board>/walkthrough`: play the walkthrough as soon as the board loads. */
  startWalkthrough?: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onGoHome: () => void;
  onFeedback: () => void;
}

export const WhiteboardView: React.FC<WhiteboardViewProps> = ({
  boardId,
  startWalkthrough = false,
  darkMode,
  onToggleDarkMode,
  onGoHome,
  onFeedback,
}) => {
  const editor = useWhiteboard({ id: boardId });
  const state = useBoardState(editor);
  const {
    ready, status, agentWaiting, hasUnsentEdits, isSending, toast, animatingIds,
    highlightedIds, fitKey, submitToAgent,
  } = useBoardSocket(boardId, editor);
  const board = ready ? state : null;
  const [copiedUrl, setCopiedUrl] = useState(false);
  const { setTitle } = editor;

  // The address bar shows the walkthrough link while it plays, so it can be copied and shared.
  const walkthrough = board?.walkthrough;
  const player = useWalkthroughPlayer(walkthrough, {
    autoStart: startWalkthrough,
    onExit: () => window.history.replaceState({}, '', `/${boardId}`),
  });
  useEffect(() => {
    if (player.active) window.history.replaceState({}, '', `/${boardId}/walkthrough`);
  }, [player.active, boardId]);
  const [missingWalkthrough, setMissingWalkthrough] = useState(false);
  useEffect(() => {
    if (!startWalkthrough || !ready || walkthrough) return;
    window.history.replaceState({}, '', `/${boardId}`);
    setMissingWalkthrough(true);
    const timer = window.setTimeout(() => setMissingWalkthrough(false), 4000);
    return () => window.clearTimeout(timer);
  }, [startWalkthrough, ready, walkthrough, boardId]);

  // Remember this board for the "Recent boards" list on the front page.
  const recentTitle = board?.title;
  const recentNoteCount = board?.notes.length;
  useEffect(() => {
    if (recentTitle === undefined || recentNoteCount === undefined) return;
    rememberBoard({ id: boardId, title: recentTitle, noteCount: recentNoteCount });
  }, [boardId, recentTitle, recentNoteCount]);

  const handleCopyUrl = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore
    }
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--canvas-bg)]">
      {ready && (
        <Whiteboard
          board={editor}
          darkMode={darkMode}
          cameraStorageKey={`think-visually:camera:${boardId}`}
          animatingIds={animatingIds}
          highlightedIds={highlightedIds}
          fitKey={fitKey}
          focus={player.focus}
          spotlightIds={player.spotlight}
          hideToolbar={player.active}
          emptyHint="Double-click anywhere to drop a sticky note, or share this link with your AI agent to populate a constellation."
        />
      )}
      {/* Subtle Floating Top Bar — compact & safe-area aware on phones */}
      <WalkthroughOverlay player={player} boardTitle={board?.title} darkMode={darkMode} />
      {missingWalkthrough && (
        <div className="pointer-events-none absolute top-[calc(max(0.75rem,env(safe-area-inset-top))+3.5rem)] right-3 left-3 z-50 flex justify-center sm:top-16">
          <p role="status" className="studio-panel rounded-xl px-3.5 py-2.5 text-[13px] text-[var(--ink-primary)]">
            This board doesn&rsquo;t have a walkthrough yet.
          </p>
        </div>
      )}
      <header hidden={player.active} className="pointer-events-none absolute top-[max(0.75rem,env(safe-area-inset-top))] right-3 left-3 z-40 flex items-center justify-between gap-2 sm:top-4 sm:right-4 sm:left-4 sm:gap-3">
        {/* Left: Home icon + editable board title */}
        <div className="studio-panel pointer-events-auto flex min-w-0 flex-1 items-center gap-1.5 rounded-xl px-2 py-1.5 sm:max-w-xs sm:flex-initial sm:gap-2 sm:px-2.5">
          <button
            type="button"
            onClick={onGoHome}
            title="Clanker Canvas home"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition hover:bg-black/5 sm:h-7 sm:w-7 dark:hover:bg-white/10"
          >
            <span className="inline-block h-4 w-4 rounded-[3px] border border-amber-600/60 bg-amber-300 shadow-xs" />
          </button>

          <input
            type="text"
            aria-label="Board title"
            disabled={!ready}
            value={board?.title ?? 'Loading…'}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
            className="font-display min-w-0 flex-1 bg-transparent px-1 py-0.5 text-[16px] font-semibold text-[var(--ink-primary)] outline-none focus:rounded focus:bg-black/5 sm:w-56 sm:flex-initial sm:px-1.5 sm:text-[14px] dark:focus:bg-white/10"
            placeholder="Untitled Brainstorm"
          />

          <span
            title={
              status === 'connected'
                ? 'Live sync connected'
                : status === 'connecting'
                  ? 'Connecting…'
                  : 'Reconnecting…'
            }
            className={[
              'mr-1 h-2 w-2 shrink-0 rounded-full',
              status === 'connected' ? 'bg-emerald-500' : 'animate-pulse bg-amber-500',
            ].join(' ')}
          />
        </div>

        {/* Right: Copy URL + Theme toggle + agent sync status (Send button only while an agent waits) */}
        <div className="studio-panel pointer-events-auto flex shrink-0 items-center gap-1 rounded-xl p-1 sm:gap-1.5 sm:p-1.5">
          {walkthrough && (
            <button
              type="button"
              onClick={player.start}
              title={`Play the walkthrough: ${walkthrough.title || board?.title || ''}`}
              className="flex h-9 w-9 items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-semibold text-[var(--ink-primary)] transition hover:bg-black/5 sm:h-8 sm:w-auto sm:px-2.5 dark:hover:bg-white/10"
            >
              <Play className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Walkthrough</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopyUrl}
            title="Copy board link"
            className="flex h-9 w-9 items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-medium text-[var(--ink-secondary)] transition hover:bg-black/5 hover:text-[var(--ink-primary)] sm:h-8 sm:w-auto sm:px-2.5 dark:hover:bg-white/10"
          >
            {copiedUrl ? (
              <>
                <Check className="h-4 w-4 text-emerald-600 sm:h-3.5 sm:w-3.5 dark:text-emerald-400" />
                <span className="hidden sm:inline">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                <span className="hidden sm:inline">Copy link</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleDarkMode}
            title={darkMode ? 'Switch to light studio' : 'Switch to dark studio'}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--ink-secondary)] transition hover:bg-black/5 hover:text-[var(--ink-primary)] sm:h-8 sm:w-8 dark:hover:bg-white/10"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onFeedback}
            title="Send feedback"
            aria-label="Send feedback"
            className="flex h-9 w-9 items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-medium text-[var(--ink-secondary)] transition hover:bg-black/5 hover:text-[var(--ink-primary)] sm:h-8 sm:w-auto sm:px-2.5 dark:hover:bg-white/10"
          >
            <MessageSquare className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            <span className="hidden md:inline">Feedback</span>
          </button>

          <div className="mx-0.5 h-5 w-px bg-[var(--surface-border)]" />

          {agentWaiting || isSending ? (
            // Only shown while an agent is explicitly blocked in wait_for_user.
            <button
              type="button"
              disabled={isSending}
              onClick={submitToAgent}
              title="The agent is waiting for you. Send the board now."
              className="relative flex h-9 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 text-[13px] font-semibold text-[var(--accent-primary-ink)] shadow-xs transition hover:bg-[var(--accent-primary-hover)] active:scale-[0.98] disabled:opacity-60 sm:h-8 sm:px-3.5"
            >
              <Send className="h-3.5 w-3.5" />
              <span className="sm:hidden">{isSending ? '…' : 'Send'}</span>
              <span className="hidden sm:inline">
                {isSending ? 'Sending…' : 'Agent waiting · Send'}
              </span>
              <span className="ml-0.5 h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
            </button>
          ) : (
            <div
              title={
                hasUnsentEdits
                  ? 'Your agent will read these changes with your next message'
                  : 'Your agent has seen everything on this board'
              }
              className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-[var(--ink-secondary)] sm:h-8"
            >
              <span
                className={[
                  'h-2 w-2 rounded-full',
                  hasUnsentEdits ? 'bg-amber-400' : 'bg-emerald-500',
                ].join(' ')}
              />
              <span className="hidden sm:inline">
                {hasUnsentEdits ? 'Agent reads on next message' : 'Agent up to date'}
              </span>
            </div>
          )}
        </div>
      </header>

      {/* Confirmation Toast on Send to Agent */}
      {toast && (
        <div className="pointer-events-none absolute top-[calc(max(0.75rem,env(safe-area-inset-top))+3.5rem)] right-3 left-3 z-50 flex justify-center sm:top-16 sm:right-4 sm:left-auto sm:justify-end">
          <div className="studio-panel pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-[12.5px]">
            <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-[var(--ink-primary)]">
                {toast.title ?? (toast.delivered ? 'Sent to agent' : 'Queued for agent')}
              </p>
              <p className="mt-0.5 line-clamp-2 text-[11.5px] text-[var(--ink-secondary)]">
                {toast.summary}
              </p>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
