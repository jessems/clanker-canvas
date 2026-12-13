// Compile once so an embedding application needs neither Tailwind nor a global reset.
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compile } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';
import postcss from 'postcss';

const base = fileURLToPath(new URL('./src/', import.meta.url));
const compiler = await compile(await readFile(base + 'style.css', 'utf8'), {
  base, onDependency() {},
});
const scanner = new Scanner({ sources: [{ base, pattern: '**/*.tsx', negated: false }] });
const css = postcss.parse(compiler.build(scanner.scan()));
css.walkRules(rule => {
  // Nested selectors inherit the scope of their outer utility.
  for (let parent = rule.parent; parent; parent = parent.parent) {
    if (parent.type === 'rule' || parent.name === 'keyframes') return;
  }
  rule.selectors = rule.selectors.map(selector => {
    if ([':root', 'html', ':host'].includes(selector)) return '.clanker-canvas-root';
    if (selector === '.dark' || selector.startsWith('.dark ')) return '.clanker-canvas-root' + selector;
    return ':where(.clanker-canvas-root) ' + selector;
  });
});
await writeFile(new URL('./dist/style.css', import.meta.url), css.toString());
await copyFile(base + 'theme.css', new URL('./dist/theme.css', import.meta.url));
