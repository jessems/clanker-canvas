import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { collaboration, layoutGuide, techniques } from './generated-guidance.js';

export function instructions(hosted: boolean) {
  const connection = hosted
    ? 'Use the active board URL or slug as boardId. Browser edits arrive live. For a new board, call create_board and share the returned edit URL privately with the user. Only use wait_for_user when explicitly asked to wait.'
    : 'You are connected to one local board. Read it before editing. Keep its contents local unless the user asks to share them.';
  return [`Clanker Canvas is a shared sticky-note whiteboard. ${connection}`, collaboration, layoutGuide].join('\n\n');
}

export function registerWorkshops(server: McpServer) {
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
