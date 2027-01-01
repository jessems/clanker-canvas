import { useCallback, useEffect, useRef, useState } from 'react';
import type { BoardEdit, BoardState, CanvasBoard } from '@clanker-canvas/core';
import type { ClientMessage, ServerMessage } from '../../shared/protocol.js';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

export interface HandoffToast {
  id: number;
  title?: string;
  delivered: boolean;
  queued: boolean;
  summary: string;
}

export function useBoardSocket(boardId: string, editor: CanvasBoard) {
  const [ready, setReady] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [agentWaiting, setAgentWaiting] = useState(false);
  const [hasUnsentEdits, setHasUnsentEdits] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [toast, setToast] = useState<HandoffToast | null>(null);
  const [animatingIds, setAnimatingIds] = useState<Set<string>>(() => new Set());
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(() => new Set());

  const wsRef = useRef<WebSocket | null>(null);
  const animTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((next: Omit<HandoffToast, 'id'>) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ ...next, id: Date.now() });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 4200);
  }, []);

  const triggerAgentAnimations = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    const set = new Set(ids);
    setAnimatingIds(set);
    setHighlightedIds(set);

    if (animTimerRef.current) window.clearTimeout(animTimerRef.current);
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);

    animTimerRef.current = window.setTimeout(() => {
      setAnimatingIds(new Set());
    }, 520);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedIds(new Set());
    }, 1700);
  }, []);

  const sendMessage = useCallback((msg: ClientMessage): boolean => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }, []);

  // Keep local typing immediate, but coalesce text writes to the Durable Object.
  const pendingText = useRef<Extract<BoardEdit, { type: 'note:update' }> | null>(null);
  const textTimer = useRef<number | undefined>(undefined);
  const flushText = useCallback(() => {
    window.clearTimeout(textTimer.current);
    const edit = pendingText.current;
    pendingText.current = null;
    if (edit) sendMessage(edit);
  }, [sendMessage]);

  useEffect(() => {
    const unsubscribe = editor.onCommit(edit => {
      setHasUnsentEdits(true);
      if (edit.type === 'note:update' && edit.patch.text !== undefined) {
        if (pendingText.current?.id !== edit.id) flushText();
        window.clearTimeout(textTimer.current);
        pendingText.current = { ...edit, patch: { ...pendingText.current?.patch, ...edit.patch } };
        textTimer.current = window.setTimeout(flushText, 180);
      } else {
        flushText();
        sendMessage(edit);
      }
    });
    window.addEventListener('pagehide', flushText);
    return () => {
      unsubscribe();
      window.removeEventListener('pagehide', flushText);
      flushText();
    };
  }, [editor, flushText, sendMessage]);

  useEffect(() => {
    let active = true;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let attempt = 0;
    let loaded = false;

    /** Typing that is still waiting to be sent isn't in the board the server just sent. */
    const withPendingText = (board: BoardState): BoardState => {
      const pending = pendingText.current;
      return pending
        ? { ...board, notes: board.notes.map((n) => (n.id === pending.id ? { ...n, ...pending.patch } : n)) }
        : board;
    };

    const connect = () => {
      if (!active) return;
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/${encodeURIComponent(boardId)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.addEventListener('open', () => {
        if (!active) return;
        attempt = 0;
        setStatus('connected');
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' } satisfies ClientMessage));
          }
        }, 25000);
      });

      ws.addEventListener('message', (event) => {
        if (!active) return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'board:init') {
          if (loaded) editor.receiveEdit(withPendingText(msg.board), 'person');
          else editor.receive(msg.board);
          loaded = true;
          setReady(true);
          setAgentWaiting(msg.agentWaiting);
          setHasUnsentEdits(msg.hasPendingChanges);
        } else if (msg.type === 'board:state') {
          const prev = editor.getState();
          editor.receiveEdit(withPendingText(msg.board), msg.source === 'agent' ? 'agent' : 'person');

          if (msg.source === 'agent') {
            setHasUnsentEdits(pendingText.current !== null);
            const highlightList = [
              ...(msg.addedNoteIds ?? []),
              ...(msg.changedNoteIds ?? []),
            ];
            if (highlightList.length > 0) {
              triggerAgentAnimations(highlightList);
            } else {
              // Fallback: animate any moved/added notes
              const prevById = new Map((prev?.notes ?? []).map((n) => [n.id, n]));
              const changed = msg.board.notes
                .filter((n) => {
                  const p = prevById.get(n.id);
                  return !p || p.x !== n.x || p.y !== n.y || p.text !== n.text || p.color !== n.color;
                })
                .map((n) => n.id);
              triggerAgentAnimations(changed);
            }

            if (msg.fitView && msg.board.notes.length > 0) {
              setFitKey(key => key + 1);
            }
          }
        } else if (msg.type === 'agent:waiting') {
          setAgentWaiting(msg.waiting);
        } else if (msg.type === 'agent:read') {
          setHasUnsentEdits(pendingText.current !== null);
          if (msg.hadChanges) {
            showToast({
              title: 'Agent read your changes',
              delivered: true,
              queued: false,
              summary: msg.summary,
            });
          }
        } else if (msg.type === 'handoff:ack') {
          setIsSending(false);
          setHasUnsentEdits(false);
          showToast({
            delivered: msg.delivered,
            queued: msg.queued,
            summary: msg.summary,
          });
        }
      });

      ws.addEventListener('close', () => {
        if (pingTimer) window.clearInterval(pingTimer);
        if (!active) return;
        wsRef.current = null;
        attempt += 1;
        setStatus('reconnecting');
        const delay = Math.min(8000, 500 * Math.pow(1.6, attempt - 1));
        reconnectTimer = window.setTimeout(connect, delay);
      });

      ws.addEventListener('error', () => {
        // close event will handle reconnect
      });
    };

    connect();

    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      if (animTimerRef.current) window.clearTimeout(animTimerRef.current);
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [boardId, editor, showToast, triggerAgentAnimations]);

  const submitToAgent = useCallback(async () => {
    flushText();
    setIsSending(true);
    const sentOverWs = sendMessage({ type: 'handoff:submit' });
    if (sentOverWs) {
      return;
    }

    // HTTP fallback if WebSocket is reconnecting
    try {
      const res = await fetch(`/api/boards/${encodeURIComponent(boardId)}/submit`, {
        method: 'POST',
      });
      if (res.ok) {
        const data = (await res.json()) as {
          delivered: boolean;
          queued: boolean;
          summary: string;
        };
        setHasUnsentEdits(false);
        showToast({
          delivered: data.delivered,
          queued: data.queued,
          summary: data.summary,
        });
      }
    } finally {
      setIsSending(false);
    }
  }, [boardId, flushText, sendMessage, showToast]);

  return {
    ready,
    fitKey,
    status,
    agentWaiting,
    hasUnsentEdits,
    isSending,
    toast,
    animatingIds,
    highlightedIds,
    submitToAgent,
  };
}
