import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  generateBoardSlug,
  isValidBoardSlug,
  LAYOUT_MODES,
  NOTE_COLORS,
  type BoardDiff,
  type BoardState,
  type SpatialAnalysis,
  type CanvasBoard,
  type Arrangement,
  type NoteMutation,
  type LayoutMode,
  type LayoutNoteInput,
} from '@clanker-canvas/core';

const NoteColorSchema = z.enum(NOTE_COLORS);
const LayoutModeSchema = z.enum(LAYOUT_MODES);

const LayoutNoteInputSchema = z.object({
  id: z.string().min(1).max(64).optional().describe('Optional stable note ID to preserve across replacements'),
  text: z.string().max(4000).describe('Sticky note text. Separate paragraphs with a blank line ("\\n\\n"). Only **bold** and *italic* are supported (escape a literal asterisk as \\*); no other Markdown is rendered.'),
  color: NoteColorSchema.optional().describe('Sticky note color: yellow, coral, sky, mint, peach, lavender, or sand'),
  group: z.string().max(64).optional().describe('Optional group name used by clusters, columns, and flow layouts'),
  x: z.number().finite().optional().describe('Optional explicit X coordinate (used in freeform layout)'),
  y: z.number().finite().optional().describe('Optional explicit Y coordinate (used in freeform layout)'),
  width: z.number().finite().optional().describe('Optional note width in pixels (150-640, default 220)'),
  height: z.number().finite().optional().describe('Optional note height in pixels (100-640, default auto)'),
});

const readSchema = {
  view: z
    .enum(['changes', 'full'])
    .optional()
    .default('changes')
    .describe('"changes" (default): only what changed since your last read. "full": every note with text and coordinates, plus the changes.'),
};

const replaceSchema = {
  title: z.string().max(120).optional().describe('Optional updated board title'),
  layout: LayoutModeSchema.optional()
    .default('clusters')
    .describe('Layout preset: clusters, columns, grid, flow, radial, or freeform'),
  notes: z.array(LayoutNoteInputSchema).max(200).describe('Full set of sticky notes to render'),
};

const mutateSchema = {
  title: z.string().max(120).optional().describe('Optional new board title'),
  add: z
    .array(
      z.object({
        id: z.string().min(1).max(64).optional(),
        text: z.string().max(4000),
        color: NoteColorSchema.optional(),
        x: z.number().finite().optional(),
        y: z.number().finite().optional(),
        width: z.number().finite().optional(),
        height: z.number().finite().optional(),
        nearNoteId: z
          .string()
          .optional()
          .describe('Optional existing note ID to place this new note cleanly beside'),
      })
    )
    .max(100)
    .optional()
    .describe('New sticky notes to add'),
  update: z
    .array(
      z.object({
        id: z.string().min(1),
        text: z.string().max(4000).optional(),
        color: NoteColorSchema.optional(),
        x: z.number().finite().optional(),
        y: z.number().finite().optional(),
        width: z.number().finite().optional(),
        height: z.number().finite().optional(),
      })
    )
    .max(200)
    .optional()
    .describe('Existing sticky notes to update by ID'),
  deleteIds: z
    .array(z.string().min(1))
    .max(200)
    .optional()
    .describe('IDs of sticky notes to delete'),
};

const arrangeSchema = {
  layout: LayoutModeSchema.describe('Target constellation layout: clusters, columns, grid, flow, radial, or freeform'),
  groups: z
    .record(z.string(), z.array(z.string()))
    .optional()
    .describe('Optional mapping of group name -> array of note IDs to cluster/column together'),
};

const MCP_INSTRUCTIONS = `Clanker Canvas is a live sticky-note whiteboard shared between you and the user. The user edits it in their browser at any time; there is no "send" step.

IMPORTANT — pull the board on every turn:
Whenever a board is in use in this conversation, call \`get_board\` with its boardId at the START of every new user message, before you reply — even if the message doesn't mention the board. The user may have moved, added, edited, recolored, or deleted post-its since your last turn, and those edits are part of what they are telling you. \`get_board\` returns only what changed since you last read it (or a one-line "no changes"), so it is cheap to call every turn.

Workflow:
1. Call \`create_board\` with a title, initial sticky notes, and a layout (\`clusters\`, \`columns\`, \`grid\`, \`flow\`, \`radial\`, or \`freeform\`). Share the returned URL with the user.
2. On every following user message: call \`get_board\` first. Read \`diff\` (additions, edits, moves, recolors, deletions) and the spatial clusters to understand the user's spatial thinking, then respond.
3. Update the board with \`mutate_notes\`, \`arrange_notes\`, or \`set_board\` when useful. Your own edits never show up as user changes.
4. Use \`get_board\` with \`view: "full"\` when you need every note's text and coordinates (e.g. after losing context).

Only call \`wait_for_user\` if the user explicitly asks you to wait while they work on the board.

You can pass either a board slug (e.g. "dADSgASSAa") or a full board URL as \`boardId\`.`;

export function parseBoardId(input: string): string {
  const trimmed = input.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const seg = url.pathname.replace(/^\/+|\/+$/g, '').split('/')[0] ?? '';
      if (isValidBoardSlug(seg)) return seg;
    } catch {
      // fall through
    }
  }
  const cleaned = trimmed.replace(/^\/+|\/+$/g, '');
  if (!isValidBoardSlug(cleaned)) {
    throw new Error(`Invalid boardId "${input}". Expected a 4-64 character alphanumeric board slug or board URL.`);
  }
  return cleaned;
}

function pullReminder(boardId: string): string {
  return `\nReminder: the user edits this board directly. Call get_board with boardId "${boardId}" at the start of every user message to pick up their changes.`;
}

/** Compact per-turn output: only what the user changed since the agent's last read. */
function formatChangesText(params: {
  url: string;
  board: BoardState;
  diff: BoardDiff;
  spatial: SpatialAnalysis;
}): string {
  const { board, diff, url } = params;
  if (!diff.hasChanges) {
    return `No changes on "${board.title}" (${board.id}) since your last read. ${board.notes.length} notes. URL: ${url}`;
  }
  const changes = {
    ...(diff.titleChanged ? { titleChanged: diff.titleChanged } : {}),
    added: diff.added.map((n) => ({ id: n.id, text: n.text, color: n.color, x: n.x, y: n.y, width: n.width, height: n.height })),
    updated: diff.updated,
    deleted: diff.deleted,
  };
  return [
    `The user changed the board since your last read.`,
    `Board: "${board.title}" (${board.id}) | URL: ${url} | Notes: ${board.notes.length} | Revision: ${board.revision}`,
    `\nChanges:\n${diff.summary}`,
    `\nSpatial constellation now:\n${params.spatial.summary}`,
    `\nChanges JSON:\n${JSON.stringify(changes)}`,
    pullReminder(board.id),
  ].join('\n');
}

function formatBoardPayloadText(params: {
  heading: string;
  url: string;
  board: BoardState;
  diff?: BoardDiff;
  spatial: SpatialAnalysis;
  extra?: Record<string, unknown>;
}): string {
  const sections: string[] = [
    `${params.heading}`,
    `Board: "${params.board.title}" (${params.board.id})`,
    `URL: ${params.url}`,
    `Revision: ${params.board.revision} | Notes: ${params.board.notes.length}`,
  ];

  if (params.diff) {
    sections.push(`\nDiff since last sync:\n${params.diff.summary}`);
  }

  sections.push(`\nSpatial constellation:\n${params.spatial.summary}`);

  const jsonPayload = {
    boardId: params.board.id,
    url: params.url,
    title: params.board.title,
    revision: params.board.revision,
    ...(params.extra ?? {}),
    ...(params.diff ? { diff: params.diff } : {}),
    spatial: params.spatial,
    notes: params.board.notes.map((n) => ({
      id: n.id,
      text: n.text,
      color: n.color,
      x: n.x,
      y: n.y,
      width: n.width,
      height: n.height,
    })),
  };

  sections.push(`\nStructured JSON:\n${JSON.stringify(jsonPayload, null, 2)}`);
  sections.push(pullReminder(params.board.id));
  return sections.join('\n');
}

type Snapshot = { board: BoardState; spatial: SpatialAnalysis };
type Target = { boardId: string };
type Setup = Target & { title?: string; notes: LayoutNoteInput[]; layout?: LayoutMode };

/** The host owns routing, durable storage, waiting and the read cursor. */
export interface BoardBackend {
  initializeBoard(params: Omit<Setup, 'notes'> & { notes?: LayoutNoteInput[] }): Promise<Snapshot>;
  getSnapshot(params: Target & { markRead: boolean }): Promise<Snapshot & { diff: BoardDiff }>;
  replaceBoard(params: Setup): Promise<Snapshot>;
  mutateNotes(params: Target & NoteMutation): Promise<Snapshot & {
    addedIds: string[]; updatedIds: string[]; deletedIds: string[];
  }>;
  arrangeNotes(params: Target & Arrangement): Promise<Snapshot>;
  waitForUser(params: Target & { timeoutMs: number }): Promise<Snapshot & {
    status: 'submitted' | 'still_editing'; diff?: BoardDiff; submittedAt?: number;
  }>;
}

export function createHostedBoardTools(
  getStub: (id: string) => BoardBackend,
  getUrl: (id: string) => string,
  name = 'clanker-canvas',
): McpServer {
  const server = new McpServer(
    {
      name,
      version: '0.1.0',
    },
    {
      instructions: MCP_INSTRUCTIONS,
      capabilities: {
        tools: {},
      },
    }
  );

  server.registerTool(
    'create_board',
    {
      title: 'Create Whiteboard',
      description:
        'Create a new sticky-note whiteboard with an optional initial constellation of post-its and return its live shareable URL.',
      inputSchema: {
        title: z.string().max(120).optional().describe('Board title shown in the top bar'),
        layout: LayoutModeSchema.optional()
          .default('clusters')
          .describe('Auto-layout preset for initial notes: clusters, columns, grid, flow, radial, or freeform'),
        notes: z
          .array(LayoutNoteInputSchema)
          .max(200)
          .optional()
          .describe('Optional initial sticky notes to place on the canvas'),
      },
    },
    async ({ title, layout, notes }) => {
      const boardId = generateBoardSlug();
      const stub = getStub(boardId);
      const { board, spatial } = await stub.initializeBoard({
        boardId,
        title,
        notes,
        layout,
      });
      const url = getUrl(boardId);

      return {
        content: [
          {
            type: 'text',
            text: formatBoardPayloadText({
              heading: 'Created live whiteboard.',
              url,
              board,
              spatial,
            }),
          },
        ],
      };
    }
  );

  server.registerTool(
    'get_board',
    {
      title: 'Get Board Changes',
      description:
        'Call this at the START of every user message while a board is in use, before replying. Returns what the user changed on the whiteboard since your last read (additions, edits, moves, recolors, deletions, and the resulting spatial clusters), or a one-line "no changes". Use view "full" to get every note.',
      inputSchema: {
        boardId: z.string().min(1).describe('Board slug (e.g. dADSgASSAa) or full board URL'),
        ...readSchema,
      },
    },
    async ({ boardId: rawBoardId, view }) => {
      const boardId = parseBoardId(rawBoardId);
      const stub = getStub(boardId);
      // Reading marks the changes as seen, so the next call only returns newer edits.
      const snapshot = await stub.getSnapshot({ boardId, markRead: true });
      const url = getUrl(boardId);

      const text =
        view === 'full'
          ? formatBoardPayloadText({
              heading: snapshot.diff.hasChanges
                ? 'Current whiteboard state (the diff shows what the user changed since your last read).'
                : 'Current whiteboard state (no user changes since your last read).',
              url,
              board: snapshot.board,
              diff: snapshot.diff,
              spatial: snapshot.spatial,
            })
          : formatChangesText({ url, board: snapshot.board, diff: snapshot.diff, spatial: snapshot.spatial });

      return { content: [{ type: 'text', text }] };
    }
  );

  server.registerTool(
    'set_board',
    {
      title: 'Replace Board Constellation',
      description:
        'Replace the whiteboard contents with a fresh constellation of sticky notes using an auto-layout preset or explicit coordinates. Live-updates the open browser immediately.',
      inputSchema: {
        boardId: z.string().min(1).describe('Board slug or full board URL'),
        ...replaceSchema,
      },
    },
    async ({ boardId: rawBoardId, title, layout, notes }) => {
      const boardId = parseBoardId(rawBoardId);
      const stub = getStub(boardId);
      const { board, spatial } = await stub.replaceBoard({
        boardId,
        title,
        notes,
        layout,
      });
      const url = getUrl(boardId);

      return {
        content: [
          {
            type: 'text',
            text: formatBoardPayloadText({
              heading: 'Updated board constellation live.',
              url,
              board,
              spatial,
            }),
          },
        ],
      };
    }
  );

  server.registerTool(
    'mutate_notes',
    {
      title: 'Mutate Sticky Notes',
      description:
        'Incrementally add, update, move, recolor, resize, or delete individual sticky notes (or rename the board) while animating changes live in the open browser.',
      inputSchema: {
        boardId: z.string().min(1).describe('Board slug or full board URL'),
        ...mutateSchema,
      },
    },
    async ({ boardId: rawBoardId, title, add, update, deleteIds }) => {
      const boardId = parseBoardId(rawBoardId);
      const stub = getStub(boardId);
      const res = await stub.mutateNotes({
        boardId,
        title,
        add,
        update,
        deleteIds,
      });
      const url = getUrl(boardId);

      return {
        content: [
          {
            type: 'text',
            text: formatBoardPayloadText({
              heading: `Mutated board (+${res.addedIds.length} added, ~${res.updatedIds.length} updated, -${res.deletedIds.length} deleted).`,
              url,
              board: res.board,
              spatial: res.spatial,
              extra: {
                addedIds: res.addedIds,
                updatedIds: res.updatedIds,
                deletedIds: res.deletedIds,
              },
            }),
          },
        ],
      };
    }
  );

  server.registerTool(
    'arrange_notes',
    {
      title: 'Arrange Existing Notes',
      description:
        'Re-arrange all existing sticky notes on the board into a clean non-overlapping constellation (clusters, columns, grid, flow, or radial) without rewriting their text.',
      inputSchema: {
        boardId: z.string().min(1).describe('Board slug or full board URL'),
        ...arrangeSchema,
      },
    },
    async ({ boardId: rawBoardId, layout, groups }) => {
      const boardId = parseBoardId(rawBoardId);
      const stub = getStub(boardId);
      const { board, spatial } = await stub.arrangeNotes({
        boardId,
        layout,
        groups,
      });
      const url = getUrl(boardId);

      return {
        content: [
          {
            type: 'text',
            text: formatBoardPayloadText({
              heading: `Arranged notes using "${layout}" layout.`,
              url,
              board,
              spatial,
            }),
          },
        ],
      };
    }
  );

  server.registerTool(
    'wait_for_user',
    {
      title: 'Wait for User Whiteboard Edits',
      description:
        'Only use when the user explicitly asks you to wait while they work on the board. Blocks until the user clicks "Send" (shown on the board only while you wait) and returns the diff + spatial clusters, or status "still_editing" after ~45s so you can call it again. Normally use get_board at the start of each turn instead.',
      inputSchema: {
        boardId: z.string().min(1).describe('Board slug or full board URL'),
        timeoutSeconds: z
          .number()
          .min(1)
          .max(55)
          .optional()
          .default(45)
          .describe('Seconds to hold this wait before returning still_editing (1-55, default 45)'),
      },
    },
    async ({ boardId: rawBoardId, timeoutSeconds }, extra) => {
      const boardId = parseBoardId(rawBoardId);
      const stub = getStub(boardId);
      const url = getUrl(boardId);
      const timeoutMs = Math.round((timeoutSeconds ?? 45) * 1000);

      // Periodic MCP progress keepalive when client provides a progressToken
      const progressToken = extra?._meta?.progressToken;
      let tick = 0;
      const keepalive =
        progressToken !== undefined
          ? setInterval(() => {
              tick += 1;
              void extra
                .sendNotification({
                  method: 'notifications/progress',
                  params: {
                    progressToken,
                    progress: tick,
                    message: 'Waiting for user to click "Send" on the whiteboard...',
                  },
                })
                .catch(() => {});
            }, 10000)
          : null;

      try {
        const result = await stub.waitForUser({ boardId, timeoutMs });

        if (result.status === 'submitted') {
          return {
            content: [
              {
                type: 'text',
                text: formatBoardPayloadText({
                  heading: 'User submitted whiteboard updates!',
                  url,
                  board: result.board,
                  diff: result.diff,
                  spatial: result.spatial,
                  extra: {
                    status: 'submitted',
                    submittedAt: result.submittedAt,
                  },
                }),
              },
            ],
          };
        }

        const stillEditingPayload = {
          status: 'still_editing',
          boardId,
          url,
          revision: result.board.revision,
          noteCount: result.board.notes.length,
          message:
            'The user is still editing on the whiteboard and has not clicked "Send" yet. Call wait_for_user again immediately to continue waiting.',
        };

        return {
          content: [
            {
              type: 'text',
              text:
                `Status: still_editing\n` +
                `${stillEditingPayload.message}\n\n` +
                JSON.stringify(stillEditingPayload, null, 2),
            },
          ],
        };
      } finally {
        if (keepalive) clearInterval(keepalive);
      }
    }
  );

  return server;
}

/** Bind one editor to a transport-independent MCP server. Each server has its own cursor. */
export function createBoardTools(board: CanvasBoard): McpServer {
  const server = new McpServer({ name: 'clanker-canvas', version: '0.1.0' }, {
    instructions: 'Use get_board to inspect this board before editing. Read changes on each user turn.',
  });
  let baseline: ReturnType<CanvasBoard['captureBaseline']> | undefined;

  function read(full = true) {
    const context = board.getAgentContext(baseline);
    const firstRead = !baseline;
    baseline = board.captureBaseline();
    const { board: state, spatial, diff, summary } = context;
    const payload = full || firstRead
      ? context
      : { boardId: state.id, revision: state.revision, diff, ...(diff.hasChanges && { spatial }) };
    const text = !full && !firstRead && !diff.hasChanges
      ? 'No changes since your last read.'
      : summary + '\n' + JSON.stringify(payload);
    return { content: [{ type: 'text' as const, text }], structuredContent: payload };
  }

  server.registerTool('get_board', {
    description: 'Read the current board and spatial groups, then changes since the last read.',
    inputSchema: readSchema,
  }, ({ view }) => read(view === 'full'));

  server.registerTool('set_board', {
    description: 'Replace all notes using a layout or explicit freeform positions.',
    inputSchema: replaceSchema,
  }, params => {
    board.replaceBoard(params);
    return read();
  });

  server.registerTool('mutate_notes', {
    description: 'Add, edit, move, recolor, resize or delete notes, or rename this board.',
    inputSchema: mutateSchema,
  }, params => {
    board.mutateNotes(params);
    return read();
  });

  server.registerTool('arrange_notes', {
    description: 'Rearrange existing notes without rewriting their text.',
    inputSchema: arrangeSchema,
  }, params => {
    board.arrangeNotes(params);
    return read();
  });
  return server;
}
