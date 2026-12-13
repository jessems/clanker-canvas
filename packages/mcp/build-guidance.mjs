// Bundle the installable skill into both MCP servers. Workers need no filesystem at runtime.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const skill = new URL('../../skills/clanker-canvas/', import.meta.url);
const read = path => readFileSync(new URL(path, skill), 'utf8').replaceAll('\r\n', '\n').trim();
const sections = read('SKILL.md').split(/^## /m);
function section(name) {
  const body = sections.find(s => s.startsWith(name + '\n'))?.slice(name.length).trim();
  if (!body) throw new Error(`Missing section in SKILL.md: ${name}`);
  return body;
}

const techniques = readdirSync(new URL('references/', skill))
  .filter(file => file.endsWith('.md')).sort().map(file => {
    const guide = read('references/' + file);
    const [heading, description, steps] = guide.split('\n\n');
    if (!heading.startsWith('# ') || !description || !steps) throw new Error(`Invalid workshop guide: ${file}`);
    return { name: file.slice(0, -3), title: heading.slice(2), description, guide };
  });

const data = { collaboration: section('Collaboration'), layoutGuide: section('Layouts'), techniques };
const source = '// Generated from skills/clanker-canvas by build-guidance.mjs.\n' +
  Object.entries(data).map(([key, value]) => `export const ${key} = ${JSON.stringify(value)};\n`).join('');
writeFileSync(new URL('src/generated-guidance.ts', import.meta.url), source);
