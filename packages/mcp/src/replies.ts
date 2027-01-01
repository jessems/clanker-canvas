import {
  boardGuidance, describeConnections, detectSpatialClusters, findLayoutIssues,
  type BoardDiff, type BoardState, type LayoutIssue, type SpatialAnalysis,
} from '@clanker-canvas/core';
import type { BoardReading, BoardSession, EditResult, ToolReply, WalkthroughResult } from './tool.js';

const MAX_ISSUES = 20;

const reply = (...sections: Array<string | false | undefined>): ToolReply =>
  ({ content: [{ type: 'text', text: sections.filter(Boolean).join('\n') }] });

const refusal = (...sections: string[]): ToolReply => ({ ...reply(...sections), isError: true });

const boardLine = ({ url }: BoardSession, board: BoardState) =>
  `Board: "${board.title}" (${board.id})${url ? ` | URL: ${url}` : ''} | Notes: ${board.notes.length} | Revision: ${board.revision}`;

const reminder = ({ url }: BoardSession, board: BoardState) =>
  `\nReminder: the user edits this board directly. Call get_board${url ? ` with boardId "${board.id}"` : ''} at the start of every user message to pick up their changes.`;

const element = ({ id, kind, text, color, x, y, width, height }: BoardState['notes'][number]) =>
  ({ id, ...(kind ? { kind } : {}), text, color, x, y, width, height });

const connectors = (board: BoardState) => board.connectors && {
  connectors: board.connectors.map(({ createdAt: _created, updatedAt: _updated, bend: _bend, ...c }) => c),
};

const clusters = ({ clusters }: SpatialAnalysis) =>
  ({ clusters: clusters.map(({ id, label, region, size, noteIds }) => ({ id, label, region, size, noteIds })) });

const peopleChanges = (diff: BoardDiff) => ({
  ...(diff.titleChanged ? { titleChanged: diff.titleChanged } : {}),
  added: diff.added.map(element),
  updated: diff.updated,
  deleted: diff.deleted,
  ...(diff.connectors ? { connectors: diff.connectors } : {}),
});

const agentChanges = (diff: BoardDiff) => ({
  ...(diff.titleChanged ? { title: diff.titleChanged.to } : {}),
  added: diff.added.map(element),
  updated: diff.updated.map(({ id, changes }) => ({
    id,
    ...(changes.kind ? { kind: changes.kind.to } : {}),
    ...(changes.text ? { text: changes.text.to } : {}),
    ...(changes.color ? { color: changes.color.to } : {}),
    ...changes.moved?.to,
    ...changes.resized?.to,
  })),
  deleted: diff.deleted.map(({ id }) => id),
  ...(diff.connectors ? {
    connectors: {
      added: diff.connectors.added.map(({ id, from, to }) => ({ id, from, to })),
      updated: diff.connectors.updated.map(({ id, changed }) => ({ id, changed })),
      deleted: diff.connectors.deleted.map(({ id }) => id),
    },
  } : {}),
});

const issueList = (issues: LayoutIssue[]) => issues.length > 0 && {
  layoutIssues: issues.slice(0, MAX_ISSUES),
  ...(issues.length > MAX_ISSUES ? { moreLayoutIssues: issues.length - MAX_ISSUES } : {}),
};

function boardDetails(session: BoardSession, heading: string, { board, spatial, diff }: Omit<BoardReading, 'diff'> & { diff?: BoardDiff }, extra = {}) {
  const payload = {
    boardId: board.id,
    ...(session.url ? { url: session.url } : {}),
    title: board.title,
    revision: board.revision,
    ...extra,
    ...(diff ? { diff: { hasChanges: diff.hasChanges, ...peopleChanges(diff) } } : {}),
    guidance: boardGuidance(board, spatial, diff),
    ...issueList(findLayoutIssues(board)),
    ...(board.walkthrough ? { walkthrough: board.walkthrough } : {}),
    spatial: clusters(spatial),
    notes: board.notes.map(element),
    ...connectors(board),
  };
  const connections = describeConnections(board);
  return reply(
    heading,
    boardLine(session, board),
    diff && `\nChanges since your last read:\n${diff.summary}`,
    `\nSpatial constellation:\n${spatial.summary}`,
    connections && `\n${connections}`,
    `\nStructured JSON:\n${JSON.stringify(payload)}`,
    reminder(session, board),
  );
}

export const createdReply = (session: BoardSession, board: BoardState) =>
  boardDetails(session, 'Created live whiteboard.', { board, spatial: detectSpatialClusters(board.notes) });

export const fullBoardReply = (session: BoardSession, { firstRead, diff, ...reading }: BoardReading) =>
  boardDetails(session, 'Current whiteboard state.', firstRead ? reading : { ...reading, diff });

export const submittedReply = (session: BoardSession, reading: BoardReading, submittedAt?: number) =>
  boardDetails(session, 'User submitted whiteboard updates!', reading, { status: 'submitted', submittedAt });

export function stillEditingReply(session: BoardSession, board: BoardState): ToolReply {
  const message = 'The user is still editing on the whiteboard and has not clicked "Send" yet. Call wait_for_user again immediately to continue waiting.';
  return reply(
    'Status: still_editing',
    message,
    `\n${JSON.stringify({ status: 'still_editing', boardId: board.id, url: session.url, revision: board.revision, noteCount: board.notes.length })}`,
  );
}

/** Only what the user changed since the agent's last read. */
export function changesReply(session: BoardSession, { board, diff, spatial }: BoardReading): ToolReply {
  if (!diff.hasChanges) {
    return reply(`No changes on "${board.title}" (${board.id}) since your last read. ${board.notes.length} notes.${session.url ? ` URL: ${session.url}` : ''}`);
  }
  return reply(
    'The user changed the board since your last read.',
    boardLine(session, board),
    `\nChanges:\n${diff.summary}`,
    `\nSpatial constellation now:\n${spatial.summary}`,
    `\nChanges JSON:\n${JSON.stringify({ ...peopleChanges(diff), guidance: boardGuidance(board, spatial, diff), ...issueList(findLayoutIssues(board)) })}`,
    reminder(session, board),
  );
}

export function editReply(session: BoardSession, result: EditResult): ToolReply {
  if (result.status === 'refused') {
    return refusal(
      'Nothing was replaced: the user changed this board since you last read it, and replacing it would erase their work.',
      'Call get_board to read the changes, then use mutate_notes. Only replace the board if the user still wants a reset.',
    );
  }
  const { board, report: { applied, missed, problems, issues } } = result;
  const payload = {
    revision: board.revision,
    applied: agentChanges(applied),
    ...(problems.length ? { problems } : {}),
    ...(missed.hasChanges ? { userChanges: peopleChanges(missed) } : {}),
    ...issueList(issues),
    guidance: boardGuidance(board, detectSpatialClusters(board.notes)),
  };
  return reply(
    applied.hasChanges ? 'Updated the board.' : 'Nothing on the board changed.',
    boardLine(session, board),
    problems.length > 0 && `\n${problems.length} part${problems.length === 1 ? '' : 's'} of this edit did not work as asked. See problems.`,
    missed.hasChanges && `\nThe user changed the board before this edit, and you had not read it yet. Check that your edit still fits:\n${missed.summary}`,
    issues.length > 0 && '\nThis edit has layout issues. Fix them by moving or resizing the elements you placed. Ask before moving the user\'s.',
    `\nStructured JSON:\n${JSON.stringify(payload)}`,
    reminder(session, board),
  );
}

export function walkthroughReply({ url }: BoardSession, { board: { walkthrough }, warnings }: WalkthroughResult): ToolReply {
  if (!walkthrough) return reply('Removed the walkthrough from this board.');
  return reply(
    `Saved a ${walkthrough.steps.length}-step walkthrough.${url ? ` Share this link to play it: ${url}/walkthrough` : ''}`,
    url && 'Anyone with the link can also edit the board.',
    ...warnings,
  );
}
