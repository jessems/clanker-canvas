import React, { useCallback, useEffect, useRef, useState } from 'react';
import { isValidBoardSlug } from '@clanker-canvas/core';
import { FeedbackDialog } from './components/FeedbackDialog.js';
import { LandingPage } from './components/LandingPage.js';
import { WhiteboardView } from './components/WhiteboardView.js';

function getBoardIdFromPath(pathname: string): string | null {
  const seg = pathname.replace(/^\/+|\/+$/g, '').split('/')[0] ?? '';
  if (!seg) return null;
  return isValidBoardSlug(seg) ? seg : null;
}

/** `/<board>/walkthrough` opens the board and plays its walkthrough. */
function isWalkthroughPath(pathname: string): boolean {
  return pathname.replace(/^\/+|\/+$/g, '').split('/')[1] === 'walkthrough';
}

export const App: React.FC = () => {
  const [boardId, setBoardId] = useState<string | null>(() =>
    getBoardIdFromPath(window.location.pathname)
  );
  const [startWalkthrough] = useState(() => isWalkthroughPath(window.location.pathname));
  useEffect(() => {
    document.title = boardId ? 'Join a shared whiteboard on Clanker Canvas' : 'Clanker Canvas — Think together with AI';
  }, [boardId]);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('tv:theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', darkMode ? '#161618' : '#f6f3ec');
    }
    try {
      window.localStorage.setItem('tv:theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  useEffect(() => {
    const onPopState = () => {
      setBoardId(getBoardIdFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToBoard = useCallback((id: string) => {
    window.history.pushState({}, '', `/${id}`);
    setBoardId(id);
  }, []);

  const navigateHome = useCallback(() => {
    window.history.pushState({}, '', '/');
    setBoardId(null);
  }, []);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((d) => !d);
  }, []);

  const feedback = useRef<HTMLDialogElement>(null);
  const openFeedback = useCallback(() => feedback.current?.showModal(), []);

  return (
    <>
      {boardId ? (
        <WhiteboardView
          key={boardId}
          boardId={boardId}
          startWalkthrough={startWalkthrough}
          darkMode={darkMode}
          onToggleDarkMode={toggleDarkMode}
          onGoHome={navigateHome}
          onFeedback={openFeedback}
        />
      ) : (
        <LandingPage
          darkMode={darkMode}
          onToggleDarkMode={toggleDarkMode}
          onOpenBoard={navigateToBoard}
          onFeedback={openFeedback}
        />
      )}
      <FeedbackDialog ref={feedback} />
    </>
  );
};
