import React, { useMemo, useState } from 'react';
import { Check, Clock, Copy, LayoutTemplate, MessageSquare, Moon, Plus, Sun, Terminal, X } from 'lucide-react';
import { BOARD_TEMPLATES, elementKind, type BoardTemplate } from '@clanker-canvas/core';
import { NOTE_PALETTE } from '@clanker-canvas/react';
import { Features } from './Features.js';
import { Showcase } from './Showcase.js';
import { forgetBoard, formatRelativeTime, loadRecentBoards, type RecentBoard } from '../recentBoards.js';

interface LandingPageProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenBoard: (boardId: string) => void;
  onFeedback: () => void;
}

type ClientTab = 'claude' | 'cursor' | 'json';

/** A small picture of a template's layout, drawn from its elements. */
const TemplatePreview: React.FC<{ template: BoardTemplate; darkMode: boolean }> = ({ template, darkMode }) => {
  const els = template.elements;
  const maxX = Math.max(...els.map((e) => (e.x ?? 0) + (e.width ?? 0)));
  const maxY = Math.max(...els.map((e) => (e.y ?? 0) + (e.height ?? 44)));
  return (
    <svg viewBox={`-20 -20 ${maxX + 40} ${maxY + 40}`} className="h-full w-full" aria-hidden="true">
      {els.map((e, i) => {
        const x = e.x ?? 0, y = e.y ?? 0, w = e.width ?? 200;
        const kind = elementKind(e);
        if (kind === 'line') {
          return <line key={i} x1={x} x2={x + w} y1={y + 29} y2={y + 29} stroke="currentColor" strokeWidth={6} strokeDasharray="18 12" opacity={0.45} />;
        }
        if (kind === 'text') {
          return <rect key={i} x={x} y={y + 10} width={Math.min(w, e.text.length * 22)} height={18} rx={9} fill="currentColor" opacity={0.55} />;
        }
        const p = NOTE_PALETTE[e.color ?? 'yellow'];
        return <rect key={i} x={x} y={y} width={w} height={e.height ?? 110} rx={6} fill={darkMode ? p.darkBg : p.lightBg} stroke={darkMode ? p.darkBorder : p.lightBorder} strokeWidth={3} />;
      })}
    </svg>
  );
};

export const LandingPage: React.FC<LandingPageProps> = ({
  darkMode,
  onToggleDarkMode,
  onOpenBoard,
  onFeedback,
}) => {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [panel, setPanel] = useState<'recent' | 'connect' | 'templates'>('connect');
  const open = (next: typeof panel) => { setPanel(next); dialog.current?.showModal(); };
  const [createFailed, setCreateFailed] = useState(false);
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

  const handleCreateBoard = async (template?: string) => {
    if (creating) return;
    setCreateFailed(false);
    setCreating(true);
    try {
      const res = await fetch('/api/boards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(template ? { template } : { title: 'Untitled Brainstorm' }),
      });
      if (!res.ok) throw new Error('Failed to create board');
      const data = (await res.json()) as { id: string };
      onOpenBoard(data.id);
    } catch {
      dialog.current?.close();
      setCreateFailed(true);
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

  return (
    <div className="home">
      <header className="home-nav">
        <div className="brand"><img src="/favicon.svg" alt="" width="30" height="30"/>Clanker Canvas</div>
        <div className="home-tools studio-panel">
          {recentBoards.length > 0 && <button onClick={() => open('recent')} aria-label="Recent boards"><Clock/><span>Recent</span></button>}
          <button onClick={() => open('templates')} aria-label="Templates"><LayoutTemplate/><span>Templates</span></button>
          <button onClick={() => open('connect')} aria-label="Connect your AI"><Terminal/><span>Connect AI</span></button>
          <button onClick={onFeedback} aria-label="Send feedback"><MessageSquare/><span>Feedback</span></button>
          <button onClick={onToggleDarkMode} aria-label="Toggle dark mode">{darkMode ? <Sun/> : <Moon/>}</button>
          <button className="new-board" disabled={creating} onClick={() => handleCreateBoard()}>
            <Plus/>{creating ? 'Creating…' : 'New board'}
          </button>
        </div>
      </header>
      <main className="home-main">
        {createFailed && <p role="alert" className="studio-panel fixed top-20 left-1/2 z-50 -translate-x-1/2 rounded-lg p-3">Couldn’t create a board. Check your connection and try again.</p>}
        <Showcase darkMode={darkMode}/>
      </main>
      <Features creating={creating} onNewBoard={() => handleCreateBoard()} onConnect={() => open('connect')}/>
      <dialog className="home-dialog" ref={dialog} aria-label={panel === 'recent' ? 'Recent boards' : panel === 'templates' ? 'Templates' : 'Connect AI'}
        onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}>
        <div className="p-4 sm:p-6">
          <button aria-label="Close" className="float-right p-1" onClick={() => dialog.current?.close()}><X size={18}/></button>
          {panel === 'templates' ? <>
          <h2 className="font-display text-xl font-bold">Start from a template</h2>
          <p className="mt-2 text-sm text-[var(--ink-secondary)]">Opens a new board with sample content you can edit, or hand to your AI.</p>
          <ul className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {BOARD_TEMPLATES.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => handleCreateBoard(t.id)}
                  className="studio-panel flex w-full flex-col overflow-hidden rounded-xl text-left transition hover:border-amber-500/60 disabled:opacity-60"
                >
                  <span className="block h-36 w-full border-b border-[var(--surface-border)] bg-black/[0.03] p-3 text-[var(--ink-secondary)] dark:bg-white/[0.04]">
                    <TemplatePreview template={t} darkMode={darkMode} />
                  </span>
                  <span className="block px-3.5 py-3">
                    <span className="block text-[14px] font-semibold text-[var(--ink-primary)]">{creating ? 'Creating…' : t.name}</span>
                    <span className="mt-1 block text-[12.5px] leading-snug text-[var(--ink-secondary)]">{t.description}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          </> : panel === 'recent' ? <>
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

          </> : <>
          <h2 className="font-display text-xl font-bold">Connect your AI</h2>
          <p className="mt-2 text-sm">Add this MCP server to your agent, then ask it to create a board or give it your board link.</p>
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
          </>}
        </div>
      </dialog>
    </div>
  );
};
