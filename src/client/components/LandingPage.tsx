import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, Clock, Copy, Moon, Plus, Sun, Terminal, X } from 'lucide-react';
import { NOTE_PALETTE } from '@clanker-canvas/react';
import { forgetBoard, formatRelativeTime, loadRecentBoards, type RecentBoard } from '../recentBoards.js';

interface LandingPageProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenBoard: (boardId: string) => void;
}

type ClientTab = 'claude' | 'cursor' | 'json';

export const LandingPage: React.FC<LandingPageProps> = ({
  darkMode,
  onToggleDarkMode,
  onOpenBoard,
}) => {
  const [creating, setCreating] = useState(false);
  const [recentBoards, setRecentBoards] = useState<RecentBoard[]>(() => loadRecentBoards());
  const [showAllRecent, setShowAllRecent] = useState(false);
  const visibleRecent = showAllRecent ? recentBoards : recentBoards.slice(0, 6);
  const [activeTab, setActiveTab] = useState<ClientTab>('claude');
  const [copied, setCopied] = useState(false);

  const mcpUrl = useMemo(() => {
    if (typeof window === 'undefined') return 'https://clankercanvas.com/mcp';
    return `${window.location.origin}/mcp`;
  }, []);

  const snippets: Record<ClientTab, { label: string; code: string }> = useMemo(
    () => ({
      claude: {
        label: 'Claude Code',
        code: `claude mcp add --transport http clanker-canvas ${mcpUrl}`,
      },
      cursor: {
        label: 'Cursor / Windsurf',
        code: JSON.stringify(
          {
            mcpServers: {
              'clanker-canvas': {
                url: mcpUrl,
              },
            },
          },
          null,
          2
        ),
      },
      json: {
        label: 'MCP JSON',
        code: JSON.stringify(
          {
            mcpServers: {
              'clanker-canvas': {
                type: 'http',
                url: mcpUrl,
              },
            },
          },
          null,
          2
        ),
      },
    }),
    [mcpUrl]
  );

  const handleCreateBoard = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const res = await fetch('/api/boards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Untitled Brainstorm' }),
      });
      if (!res.ok) throw new Error('Failed to create board');
      const data = (await res.json()) as { id: string };
      onOpenBoard(data.id);
    } catch {
      setCreating(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(snippets[activeTab].code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const previewNotes = [
    {
      text: '1. Agent lays out initial UX post-its on a live link',
      color: 'yellow' as const,
      rotate: '-1.5deg',
    },
    {
      text: '2. You rearrange, cluster, edit & delete on the canvas',
      color: 'sky' as const,
      rotate: '1.2deg',
    },
    {
      text: '3. Just keep chatting — your agent reads the changes every turn',
      color: 'mint' as const,
      rotate: '-0.8deg',
    },
  ];

  return (
    <div
      style={{
        backgroundColor: 'var(--canvas-bg)',
        backgroundImage: 'radial-gradient(circle, var(--canvas-dot) 1.15px, transparent 1.15px)',
        backgroundSize: '24px 24px',
      }}
      className="flex min-h-full flex-col"
    >
      {/* Top nav */}
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4 sm:px-6 sm:py-5">
        <div className="flex items-center gap-2.5">
          <span className="inline-block h-5 w-5 rounded-[4px] border border-amber-600/60 bg-amber-300 shadow-xs" />
          <span className="font-display text-[16px] font-bold tracking-tight text-[var(--ink-primary)]">
            Clanker Canvas
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          title={darkMode ? 'Switch to light studio' : 'Switch to dark studio'}
          className="studio-panel flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)] sm:h-9 sm:w-9"
        >
          {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </header>

      {/* Main studio hero */}
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-4 pt-3 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-4 sm:pb-16">
        <div className="max-w-2xl">
          <h1 className="font-display text-3xl leading-[1.12] font-bold tracking-tight text-[var(--ink-primary)] sm:text-5xl">
            Sticky-note whiteboards connected to your AI session.
          </h1>
          <p className="mt-3.5 text-[15px] leading-relaxed text-[var(--ink-secondary)] sm:mt-4 sm:text-[16px]">
            Let your agent arrange ideas into a live constellation on a shareable URL. Move post-its around, rewrite, add, or cut—your agent{' '}
            <span className="font-semibold text-[var(--ink-primary)]">picks up every change</span> with your next message. No send button.
          </p>

          <div className="mt-6 flex flex-col items-stretch gap-3 sm:mt-7 sm:flex-row sm:flex-wrap sm:items-center">
            <button
              type="button"
              disabled={creating}
              onClick={handleCreateBoard}
              className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] px-5 text-[15px] font-semibold text-[var(--accent-primary-ink)] shadow-sm transition hover:bg-[var(--accent-primary-hover)] active:scale-[0.99] disabled:opacity-60 sm:h-11 sm:text-[14.5px]"
            >
              <Plus className="h-4 w-4" />
              <span>{creating ? 'Creating board…' : 'New Board'}</span>
              <ArrowRight className="h-4 w-4 opacity-75" />
            </button>
            <span className="text-center text-[13px] text-[var(--ink-muted)] sm:text-left">
              No login required · Instant capability link
            </span>
          </div>
        </div>

        {/* Boards this browser opened before */}
        {recentBoards.length > 0 && (
          <section className="mt-8 sm:mt-10" aria-label="Recent boards">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ink-primary)]">
                <Clock className="h-4 w-4 text-[var(--ink-secondary)]" />
                Recent boards
              </h2>
              {recentBoards.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllRecent((v) => !v)}
                  className="text-[12.5px] font-medium text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
                >
                  {showAllRecent ? 'Show fewer' : `Show all ${recentBoards.length}`}
                </button>
              )}
            </div>
            <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {visibleRecent.map((b) => (
                <li key={b.id} className="group relative">
                  <a
                    href={`/${b.id}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                      e.preventDefault();
                      onOpenBoard(b.id);
                    }}
                    className="studio-panel flex min-h-[64px] flex-col justify-center rounded-xl px-3.5 py-2.5 pr-10 transition hover:border-amber-500/60"
                  >
                    <span className="truncate text-[14px] font-semibold text-[var(--ink-primary)]">
                      {b.title || 'Untitled board'}
                    </span>
                    <span className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
                      {b.noteCount} {b.noteCount === 1 ? 'note' : 'notes'} · {formatRelativeTime(b.lastOpened)}
                    </span>
                  </a>
                  <button
                    type="button"
                    title="Remove from recent boards (the board itself is not deleted)"
                    aria-label={`Remove ${b.title || 'board'} from recent boards`}
                    onClick={() => setRecentBoards(forgetBoard(b.id))}
                    className="absolute top-1/2 right-2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] opacity-100 transition hover:bg-black/5 hover:text-[var(--ink-primary)] sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 dark:hover:bg-white/10"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Tactile 3-note visual flow */}
        <div className="mt-8 grid grid-cols-1 gap-3.5 sm:mt-10 sm:grid-cols-3 sm:gap-4">
          {previewNotes.map((item) => {
            const c = NOTE_PALETTE[item.color];
            return (
              <div
                key={item.text}
                style={{
                  backgroundColor: darkMode ? c.darkBg : c.lightBg,
                  borderColor: darkMode ? c.darkBorder : c.lightBorder,
                  color: darkMode ? c.darkText : c.lightText,
                  transform: `rotate(${item.rotate})`,
                }}
                className="sticky-note-shadow relative min-h-[96px] rounded-[6px] border p-4 text-[14px] leading-[1.48] font-medium transition-transform duration-200 hover:rotate-0 sm:min-h-[118px]"
              >
                {item.text}
                <div
                  style={{
                    background: `linear-gradient(135deg, ${darkMode ? c.darkFold : c.lightFold} 0%, ${darkMode ? c.darkFold : c.lightFold} 50%, transparent 50%)`,
                  }}
                  className="absolute right-0 bottom-0 h-4 w-4 rounded-br-[5px] opacity-80"
                />
              </div>
            );
          })}
        </div>

        {/* 1-click MCP setup card */}
        <section className="studio-panel mt-8 overflow-hidden rounded-2xl sm:mt-10">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--surface-border)] px-3.5 py-3 sm:px-4">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ink-primary)]">
              <Terminal className="h-4 w-4 text-[var(--ink-secondary)]" />
              <span>Connect via Remote MCP</span>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-0.5 rounded-lg bg-black/5 p-0.5 dark:bg-white/10">
                {(['claude', 'cursor', 'json'] as ClientTab[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    className={[
                      'rounded-md px-2 py-1 text-[12px] font-medium transition sm:px-2.5',
                      activeTab === tab
                        ? 'bg-[var(--canvas-bg)] text-[var(--ink-primary)] shadow-xs'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]',
                    ].join(' ')}
                  >
                    {snippets[tab].label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleCopy}
                className="studio-panel flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="p-3.5 sm:p-4">
            <pre className="font-mono-code overflow-x-auto text-[12px] leading-relaxed text-[var(--ink-primary)] sm:text-[12.5px]">
              <code>{snippets[activeTab].code}</code>
            </pre>
          </div>
        </section>
      </main>
    </div>
  );
};
