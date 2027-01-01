import { unreadBaseline, type BoardBaseline, type CanvasBoard } from '@clanker-canvas/core';
import type { BoardSession } from './tool.js';

export function createLocalSession(editor: CanvasBoard): BoardSession {
  let lastRead: BoardBaseline | undefined;
  const baseline = () => lastRead ?? unreadBaseline(editor.getState());
  return {
    async read() {
      const firstRead = !lastRead;
      const { board, diff, spatial } = editor.getAgentContext(baseline());
      lastRead = editor.captureBaseline();
      return { board, diff, spatial, firstRead };
    },
    async edit(edit) {
      const outcome = editor.applyAgentEdit(edit, baseline());
      if (outcome.status === 'refused') return outcome;
      lastRead = editor.captureBaseline();
      return { status: 'applied', board: editor.getState(), report: outcome.report };
    },
    async setWalkthrough(walkthrough) {
      const { warnings } = editor.setWalkthrough(walkthrough);
      return { board: editor.getState(), warnings };
    },
  };
}
