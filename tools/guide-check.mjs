#!/usr/bin/env node
// Checks that both guides follow the plugin: reviewed since its last change, same structure, no missing component or broken link.
// Usage: node tools/guide-check.mjs            check only
//        node tools/guide-check.mjs --update   record that both guides were reread against the current files
// Exit 0: up to date, 1: something to fix, 2: wrong usage.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GUIDES = ['docs/guide.en.md', 'docs/guide.fr.md'];
const DOCUMENTED = ['agents', 'hooks', 'scripts', 'skills'];
const MARK = /<!-- guide-check: (\w+) -->/;

const args = process.argv.slice(2);
if (args.some((a) => a !== '--update')) {
  console.error('Usage: node tools/guide-check.mjs [--update]');
  process.exit(2);
}

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replaceAll('\r\n', '\n');
const listFiles = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? listFiles(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

const hash = createHash('sha256');
for (const f of DOCUMENTED.flatMap(listFiles).sort()) hash.update(`${f}\n${read(f)}\n`);
const fingerprint = hash.digest('hex').slice(0, 16);

const components = [
  ...fs.readdirSync(path.join(ROOT, 'skills')),
  ...fs.readdirSync(path.join(ROOT, 'agents')).map((f) => path.basename(f, '.md')),
].map((name) => `extension-builder:${name}`);

// Same rule as GitHub: lowercase, punctuation removed, each space becomes a hyphen.
const slug = (title) => title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}_\- ]/gu, '').replaceAll(' ', '-');

const problems = [];
const shapes = GUIDES.map((guide) => {
  const text = read(guide);
  const prose = text.replace(/^```[\s\S]*?^```$/gm, '');
  const headings = [...prose.matchAll(/^(#+) (.+)$/gm)];
  const anchors = new Set(headings.map((h) => slug(h[2])));
  for (const c of components) if (!text.includes(c)) problems.push(`${guide}: ${c} is not mentioned.`);
  for (const [, target] of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^https?:/.test(target)) continue;
    const ok = target.startsWith('#')
      ? anchors.has(decodeURIComponent(target.slice(1)))
      : fs.existsSync(path.join(ROOT, path.dirname(guide), target.split('#')[0]));
    if (!ok) problems.push(`${guide}: broken link ${target}`);
  }
  return {
    headings: headings.map((h) => h[1].length).join(' '),
    'code blocks': text.match(/^```/gm)?.length ?? 0,
    'table rows': prose.match(/^\|/gm)?.length ?? 0,
  };
});
for (const k of Object.keys(shapes[0])) {
  if (shapes[0][k] !== shapes[1][k]) problems.push(`The two guides do not have the same ${k}.`);
}

if (args.length && !problems.length) {
  for (const guide of GUIDES) {
    const text = read(guide);
    const mark = `<!-- guide-check: ${fingerprint} -->`;
    fs.writeFileSync(path.join(ROOT, guide), MARK.test(text) ? text.replace(MARK, mark) : `${text.trimEnd()}\n\n${mark}\n`);
  }
} else {
  for (const guide of GUIDES) {
    if (MARK.exec(read(guide))?.[1] !== fingerprint) problems.push(`${guide}: not reread since the last change in ${DOCUMENTED.join(', ')}. Update it if needed, then run with --update.`);
  }
}

for (const p of problems) console.error(p);
if (!problems.length) console.log(`Guides up to date (${fingerprint}).`);
process.exitCode = problems.length ? 1 : 0;
