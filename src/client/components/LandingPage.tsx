import React, { useMemo, useState } from 'react';
import { Check, Clock, Copy, Moon, Plus, Sun, Terminal, X } from 'lucide-react';
import { Showcase } from './Showcase.js';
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
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [panel, setPanel] = useState<'recent' | 'connect'>('connect');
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

  const handleCreateBoard = async () => {
    if (creating) return;
    setCreateFailed(false);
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
        {recentBoards.length > 0 && <button onClick={() => open('recent')} aria-label="Recent boards"><Clock/><span>Recent</span></button>}
        <button onClick={() => open('connect')} aria-label="Connect your AI"><Terminal/><span>Connect AI</span></button>
        <button onClick={onToggleDarkMode} aria-label="Toggle dark mode">{darkMode ? <Sun/> : <Moon/>}</button>
        <button className="new-board" disabled={creating} onClick={handleCreateBoard}>
          <Plus/>{creating ? 'Creating…' : 'New board'}
        </button>
      </header>
      <main className="home-main">
        <div className="home-intro">
          <h1>Think <em>together.<svg viewBox="0 0 300 20" preserveAspectRatio="none" aria-hidden><path d="M5 15 Q120 -3 294 10 M58 17 Q160 6 242 15" /></svg></em></h1>
          <p>A whiteboard for you and your AI. <span className="desktop-hint">Drag a note to try it.</span><span className="touch-hint">Hold a note to move it.</span></p>
        </div>
        {createFailed && <p role="alert" className="text-center">Couldn’t create a board. Check your connection and try again.</p>}
        <Showcase darkMode={darkMode}/>
      </main>
      <dialog className="home-dialog" ref={dialog} aria-label={panel === 'recent' ? 'Recent boards' : 'Connect AI'}
        onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}>
        <div className="p-4 sm:p-6">
          <button aria-label="Close" className="float-right p-1" onClick={() => dialog.current?.close()}><X size={18}/></button>
          {panel === 'recent' ? <>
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
