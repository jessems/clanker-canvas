import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { boardTools } from '@clanker-canvas/mcp';

const ROOT = join(import.meta.dirname, '..');
const filesIn = (dir: string) => readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !f.includes('generated')).map((f) => join(dir, f));
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
const importsOf = (file: string) => ts.preProcessFile(read(file)).importedFiles
  .map(({ fileName: target }) => (target.startsWith('.') ? relative(ROOT, join(ROOT, dirname(file), target)) : target));

const ALLOWED_IMPORTS: Record<string, { only: RegExp; fix: string }> = {
  'packages/core/src': {
    only: /^packages\/core\/src\//,
    fix: 'core is plain data and functions. Move code that needs a browser, a server or a library to the package that uses it.',
  },
  'packages/mcp/src': {
    only: /^(packages\/mcp\/src\/|@clanker-canvas\/core$|@modelcontextprotocol\/sdk\/|zod$)/,
    fix: 'mcp works for any host. Reach storage through BoardSession or BoardBackend.',
  },
  'packages/mcp/src/tools': {
    only: /^(packages\/mcp\/src\/((tool|replies|schemas|generated-guidance)\.js$|tools\/)|@clanker-canvas\/core$|zod$)/,
    fix: 'These tools also run on the local server. Put a tool that only hosted boards can offer in packages/mcp/src/hosted.',
  },
  'packages/react/src': {
    only: /^(packages\/react\/src\/|@clanker-canvas\/core$|react$|lucide-react$)/,
    fix: 'The editor is embedded in other apps. Keep hosted-app code in src/client.',
  },
  'src/shared': {
    only: /^(src\/shared\/|@clanker-canvas\/core$)/,
    fix: 'shared holds only the messages both sides send.',
  },
  'src/client': {
    only: /^(src\/(client|shared)\/|@clanker-canvas\/(core|react)$|react$|react-dom\/|lucide-react$)/,
    fix: 'The browser app talks to the worker over the messages in src/shared.',
  },
  'src/worker': {
    only: /^(src\/(worker|shared)\/|@clanker-canvas\/(core|mcp)$|@modelcontextprotocol\/sdk\/|cloudflare:workers$)/,
    fix: 'The worker talks to the browser over the messages in src/shared.',
  },
};

describe('repository structure', () => {
  for (const [dir, { only, fix }] of Object.entries(ALLOWED_IMPORTS)) {
    it(`keeps ${dir} within its imports`, () => {
      const offences = filesIn(dir).flatMap((file) => importsOf(file).filter((i) => !only.test(i)).map((i) => `${file} imports ${i}`));
      expect(offences, fix).toEqual([]);
    });
  }

  it('keeps SQL in the board store', () => {
    const offences = filesIn('src/worker').filter((f) => !f.endsWith('board-store.ts') && /\bsql\s*\.\s*exec/.test(read(f)));
    expect(offences, 'Add a method to BoardStore in src/worker/board-store.ts that reads or saves the whole fact.').toEqual([]);
  });

  it('changes boards for agents only through applyAgentEdit', () => {
    const direct = /\b(mutateBoardNotes|arrangeBoardNotes|\.(mutateNotes|arrangeNotes|replaceBoard))\b/;
    const offences = [...filesIn('packages/mcp/src'), ...filesIn('src/worker')].filter((f) => direct.test(read(f)));
    const editorCalls = [...read('packages/mcp/src/localSession.ts').matchAll(/\beditor\.(\w+)/g)].map(([, method]) => method)
      .filter((method) => !['getState', 'getAgentContext', 'captureBaseline', 'applyAgentEdit', 'setWalkthrough'].includes(method));
    offences.push(...editorCalls.map((method) => `packages/mcp/src/localSession.ts calls editor.${method}`));
    expect(offences, 'Add a variant to AgentEdit in packages/core/src/agentEdits.ts and use defineEditTool, so the agent hears about missed changes, failures and layout issues.').toEqual([]);
  });

  it('offers and documents every tool', () => {
    const files = filesIn('packages/mcp/src/tools').filter((f) => !f.endsWith('index.ts'));
    expect(boardTools, 'Add the new tool to boardTools in packages/mcp/src/tools/index.ts.').toHaveLength(files.length);
    const hosted = filesIn('packages/mcp/src/hosted').flatMap((f) => [...read(f).matchAll(/registerTool\(\s*'(\w+)'/g)].map(([, name]) => name));
    const undocumented = [...boardTools.map(({ name }) => name), ...hosted].filter((name) => !read('README.md').includes(`| \`${name}\` |`));
    expect(undocumented, 'Add a row to the MCP Tools table in README.md.').toEqual([]);
  });
});
