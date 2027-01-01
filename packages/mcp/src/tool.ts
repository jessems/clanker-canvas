import { z } from 'zod';
import type {
  AgentEdit, AgentEditReport, BoardDiff, BoardState, SpatialAnalysis, WalkthroughInput,
} from '@clanker-canvas/core';
import { editReply } from './replies.js';

export interface BoardReading {
  board: BoardState;
  diff: BoardDiff;
  spatial: SpatialAnalysis;
  /** The agent has nothing to compare with yet. */
  firstRead?: boolean;
}

export type EditResult =
  | { status: 'refused' }
  | { status: 'applied'; board: BoardState; report: AgentEditReport };

export interface WalkthroughResult {
  board: BoardState;
  warnings: string[];
}

/** One agent working on one board, wherever that board is stored. */
export interface BoardSession {
  /** Link people open. Absent when the host has no address for the board. */
  url?: string;
  /** Read the board and mark it as read. */
  read(): Promise<BoardReading>;
  /** Every change to the board's elements goes through here. */
  edit(edit: AgentEdit): Promise<EditResult>;
  setWalkthrough(walkthrough: WalkthroughInput | null): Promise<WalkthroughResult>;
}

export interface ToolReply {
  [key: string]: unknown;
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

interface ToolDetails<Input extends z.ZodRawShape> {
  name: string;
  title: string;
  description: string;
  input: Input;
}

export interface BoardTool extends ToolDetails<z.ZodRawShape> {
  run(session: BoardSession, args: Record<string, unknown>): Promise<ToolReply>;
}

type Args<Input extends z.ZodRawShape> = z.output<z.ZodObject<Input>>;

export function defineTool<Input extends z.ZodRawShape>(
  tool: ToolDetails<Input> & { run(session: BoardSession, args: Args<Input>): Promise<ToolReply> },
): BoardTool {
  return tool as unknown as BoardTool;
}

/** A tool that changes the board. It only describes the edit: applying and reporting it is the same for all of them. */
export function defineEditTool<Input extends z.ZodRawShape>(
  { toEdit, ...tool }: ToolDetails<Input> & { toEdit(args: Args<Input>): AgentEdit },
): BoardTool {
  return defineTool({
    ...tool,
    run: async (session, args) => editReply(session, await session.edit(toEdit(args))),
  });
}
