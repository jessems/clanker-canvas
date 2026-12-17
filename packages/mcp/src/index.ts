import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  boardGuidance,
  generateBoardSlug,
  isValidBoardSlug,
  BOARD_TEMPLATES,
  ELEMENT_KINDS,
  findTemplate,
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
import { collaboration, layoutGuide, techniques } from './generated-guidance.js';

const NoteColorSchema = z.enum(NOTE_COLORS);
const LayoutModeSchema = z.enum(LAYOUT_MODES);

const NoteTextSchema = z.string().max(4000).describe('One concrete idea per note, usually 3–12 words. Separate paragraphs with a blank line ("\\n\\n"). Only **bold** and *italic* are supported (escape a literal asterisk as \\*); no other Markdown is rendered.');

const KindSchema = z
  .enum(ELEMENT_KINDS)
  .optional()
  .describe('Element kind. "note" (default): a sticky note. "text": a free-standing label, e.g. a heading. "line": a horizontal divider whose text is its label, e.g. a release line in a story map. A line without x and y goes below all content, spanning it.');

const SizeDescription = {
  width: 'Optional width in pixels. Notes 150-640 (default 220), text 80-1600 (default 260), lines 120-8000 (default: span the content).',
  height: 'Optional height in pixels. Notes 100-640 (default: fits the text, at least 160), text 32-480 (default: fits the text). Elements you add on top of others move down until they no longer overlap. Lines have a fixed height.',
};

const LayoutNoteInputSchema = z.object({
  id: z.string().min(1).max(64).optional().describe('Optional stable note ID to preserve across replacements'),
  kind: KindSchema,
  text: NoteTextSchema,
  color: NoteColorSchema.optional().describe('Sticky note color: yellow, coral, sky, mint, peach, lavender, or sand'),
  group: z.string().max(64).optional().describe('Group for clusters, columns or flow. For flow, give every step in the same journey the same group name. Add a heading note if the group needs a visible label.'),
  x: z.number().finite().optional().describe('Optional explicit X coordinate (used in freeform layout)'),
  y: z.number().finite().optional().describe('Optional explicit Y coordinate (used in freeform layout)'),
  width: z.number().finite().optional().describe(SizeDescription.width),
  height: z.number().finite().optional().describe(SizeDescription.height),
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
    .describe(layoutGuide),
  notes: z.array(LayoutNoteInputSchema).max(200).describe('Full set of sticky notes to render'),
};

const mutateSchema = {
  title: z.string().max(120).optional().describe('Optional new board title'),
  add: z
    .array(
      z.object({
        id: z.string().min(1).max(64).optional(),
        kind: KindSchema,
        text: NoteTextSchema,
        color: NoteColorSchema.optional(),
        x: z.number().finite().optional(),
        y: z.number().finite().optional(),
        width: z.number().finite().optional().describe(SizeDescription.width),
        height: z.number().finite().optional().describe(SizeDescription.height),
        nearNoteId: z
          .string()
          .optional()
          .describe('Optional existing note ID to place this new note cleanly beside'),
      })
    )
    .max(100)
    .optional()
    .describe('New elements to add: sticky notes by default, or text labels and lines via kind'),
  update: z
    .array(
      z.object({
        id: z.string().min(1),
        text: NoteTextSchema.optional(),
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
  layout: LayoutModeSchema.describe(layoutGuide),
  groups: z
    .record(z.string(), z.array(z.string()))
    .optional()
    .describe('Map group names to note IDs. For flow, use one group per journey. Arranging preserves existing colors.'),
};

const descriptions = {
  get_board: 'Read at the start of every turn. Use view "full" when opening a board, then read changes. Check edits, moves and deletions before responding. Spatial groups and guidance are tentative.',
  set_board: 'Replace the entire board. Omitted notes disappear. Only use for initial setup on an empty board or an explicitly requested reset. Prefer mutate_notes for edits.',
  mutate_notes: 'Prefer this for incremental edits. Update only changed fields by ID. Use nearNoteId to add related ideas without moving existing notes. Confirm deletions when intent is unclear.',
  arrange_notes: 'Apply a layout to the whole board, preserving text. Only reorganize with permission. Use mutate_notes for individual moves. Freeform keeps existing positions.',
};

function instructions(hosted: boolean) {
  const connection = hosted
    ? 'Use the active board URL or slug as boardId. Browser edits arrive live. For a new board, call create_board and share the returned edit URL privately with the user. Only use wait_for_user when explicitly asked to wait.'
    : 'You are connected to one local board. Read it before editing. Keep its contents local unless the user asks to share them.';
  return [`Clanker Canvas is a shared sticky-note whiteboard. ${connection}`, collaboration, layoutGuide].join('\n\n');
}

function registerWorkshops(server: McpServer) {
  for (const { name, title, description, guide } of techniques) {
    server.registerPrompt(name, {
      title, description,
      argsSchema: { topic: z.string().trim().max(500).optional().describe('The question, event or material to explore') },
    }, ({ topic }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            'Facilitate this exercise on Clanker Canvas one step at a time. Read any existing board with get_board (view "full") first. Ask one question and give me a turn before continuing.',
            guide,
            topic && `Workshop topic: ${JSON.stringify(topic)}`,
          ].filter(Boolean).join('\n\n'),
        },
      }],
    }));
  }
}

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
    added: diff.added.map((n) => ({ id: n.id, ...(n.kind ? { kind: n.kind } : {}), text: n.text, color: n.color, x: n.x, y: n.y, width: n.width, height: n.height })),
    updated: diff.updated,
    deleted: diff.deleted,
    guidance: boardGuidance(board, params.spatial, diff),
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
    guidance: boardGuidance(params.board, params.spatial, params.diff),
    spatial: params.spatial,
    notes: params.board.notes.map((n) => ({
      id: n.id,
      ...(n.kind ? { kind: n.kind } : {}),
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
      instructions: instructions(true),
      capabilities: {
        tools: {},
      },
    }
  );

  registerWorkshops(server);
  server.registerTool(
    'create_board',
    {
      title: 'Create Whiteboard',
      description:
        'Create a new board and share the edit URL privately. For brainstorming start with 5–12 short ideas. For open sorting use a neutral grid and one color. Anyone with the link can edit.',
      inputSchema: {
        title: z.string().max(120).optional().describe('Board title shown in the top bar'),
        layout: LayoutModeSchema.optional()
          .default('clusters')
          .describe(layoutGuide),
        notes: z
          .array(LayoutNoteInputSchema)
          .max(200)
          .optional()
          .describe('Optional initial sticky notes to place on the canvas'),
        template: z
          .enum(BOARD_TEMPLATES.map((t) => t.id) as [string, ...string[]])
          .optional()
          .describe(
            'Start from a template instead of notes: ' +
              BOARD_TEMPLATES.map((t) => `"${t.id}" (${t.description})`).join('; ') +
              ' Replace its sample content with the user\'s own.'
          ),
      },
    },
    async ({ title, layout, notes, template: templateId }) => {
      const boardId = generateBoardSlug();
      const stub = getStub(boardId);
      const template = findTemplate(templateId);
      const { board, spatial } = await stub.initializeBoard({
        boardId,
        title: title ?? template?.title,
        notes: template ? template.elements : notes,
        layout: template ? 'freeform' : layout,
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
      description: descriptions.get_board,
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
      description: descriptions.set_board,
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
      description: descriptions.mutate_notes,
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
      description: descriptions.arrange_notes,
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
    instructions: instructions(false),
  });
  registerWorkshops(server);
  let baseline: ReturnType<CanvasBoard['captureBaseline']> | undefined;

  function read(view: 'full' | 'changes' | 'write') {
    const context = board.getAgentContext(baseline);
    const firstRead = !baseline;
    baseline = board.captureBaseline();
    const { board: state, spatial, diff, summary } = context;
    // A write response includes the operation's diff, but its moves are our own.
    if (view === 'write') context.guidance = boardGuidance(state, spatial);
    const full = view !== 'changes' || firstRead;
    const payload = full
      ? context
      : { boardId: state.id, revision: state.revision, diff, ...(diff.hasChanges && { spatial, guidance: context.guidance }) };
    const text = !full && !diff.hasChanges
      ? 'No changes since your last read.'
      : summary + '\n' + JSON.stringify(payload);
    return { content: [{ type: 'text' as const, text }], structuredContent: payload };
  }

  server.registerTool('get_board', {
    description: descriptions.get_board,
    inputSchema: readSchema,
  }, ({ view }) => read(view));

  server.registerTool('set_board', {
    description: descriptions.set_board,
    inputSchema: replaceSchema,
  }, params => {
    board.replaceBoard(params);
    return read('write');
  });

  server.registerTool('mutate_notes', {
    description: descriptions.mutate_notes,
    inputSchema: mutateSchema,
  }, params => {
    board.mutateNotes(params);
    return read('write');
  });

  server.registerTool('arrange_notes', {
    description: descriptions.arrange_notes,
    inputSchema: arrangeSchema,
  }, params => {
    board.arrangeNotes(params);
    return read('write');
  });
  return server;
}
