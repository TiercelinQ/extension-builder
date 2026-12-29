#!/usr/bin/env node
// Checks that `claude plugin validate` does not make: broken paths, files left behind, private files. Read-only.
// Usage: node check-plugin.mjs <plugin folder> [--source <project folder>]
//   --source: the project whose .claude/ was converted, to list what has no counterpart in the plugin.
// Output: JSON on stdout. Exit 0: no error, 1: at least one error, 2: wrong usage.
// Severity "review": legitimate in some cases, a person or Claude decides. The value of a secret is never printed.

import fs from 'node:fs';
import path from 'node:path';

const PRIVATE = /^(\.env(\..+)?|secrets|settings\.local\.json|\.claude-backup|id_(rsa|ed25519)|.+\.(pem|key|pfx|p12))$/i;
const TOKEN = /\bsk-[A-Za-z0-9_-]{20,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_\w{20,}|\bglpat-[\w-]{20,}|\bxox[abeprs]-[\w-]{10,}|\bAIza[\w-]{30,}|\bAKIA[0-9A-Z]{16}\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/g;
const ASSIGNED = /(?:(?:api[_-]?key|[_-]key|secret|password|token)["']?\s*[:=]\s*['"]?|\bBearer\s+)[A-Za-z0-9_-]{16,}/gi;
const MAX_SHOWN = 8;

function usage(msg) {
  console.error(`${msg}\nUsage: node check-plugin.mjs <plugin folder> [--source <project folder>]`);
  process.exit(2);
}

const args = process.argv.slice(2);
const at = args.indexOf('--source');
const source = at >= 0 ? args.splice(at, 2)[1] : null;
if (args.length !== 1) usage('Exactly one plugin folder is expected.');
if (at >= 0 && !source) usage('--source needs a value.');
for (const d of [args[0], source]) if (d && !fs.existsSync(d)) usage(`Folder not found: ${d}`);
const root = path.resolve(args[0]);

const findings = [];
const add = (id, severity, message, items) => {
  if (items.length) findings.push({ id, severity, count: items.length, message, items: items.slice(0, MAX_SHOWN) });
};

// Private files and folders are listed by name and never opened. Links are never followed: the target may be private.
function walk(dir, base, found = { files: [], hidden: [], links: [], skipped: [] }) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    const rel = path.relative(base, full).split(path.sep).join('/');
    if (e.name === '__pycache__' || rel === '.git') continue;
    if (e.name === 'node_modules' || e.name === '.git') found.skipped.push(rel);
    else if (PRIVATE.test(e.name)) found.hidden.push(rel);
    else if (e.isSymbolicLink()) found.links.push(rel);
    else if (e.isDirectory()) walk(full, base, found);
    else found.files.push(rel);
  }
  return found;
}

const { files, hidden, links, skipped } = walk(root, root);
add('SHIP-01', 'error', 'Private files in the plugin (not opened). Remove them before sharing.', hidden);

add('LINK-01', 'review', 'Link, not followed: the content of its target was not checked.', links);

// Every file without a NUL byte is text: a script in bin/ often has no extension.
const contents = files.map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]);
const texts = contents.filter(([, t]) => !t.includes('\0'));
// Secrets are searched in the other files too, also without their NUL bytes: this reads the ASCII text of UTF-16.
const withoutNul = contents.filter(([, t]) => t.includes('\0')).map(([f, t]) => [f, t.replaceAll('\0', '')]);
const scan = (re, keep = () => true, from = texts) => from.flatMap(([f, t]) => [...t.matchAll(re)]
  .filter((m) => keep(m, f))
  .map((m) => ({ f, line: t.slice(0, m.index).split('\n').length, text: m[0] })));
const scanAll = (re) => scan(re, undefined, [...contents, ...withoutNul]);
const show = (hits) => [...new Set(hits.map((h) => `${h.f}:${h.line} ${h.text}`))];
const where = (hits) => [...new Set(hits.map((h) => `${h.f}:${h.line}`))];

add('SHIP-02', 'error', 'Secret found. Revoke it, then use userConfig with "sensitive": true.', where(scanAll(TOKEN)));
add('SHIP-03', 'review', 'Possible secret, or an example value.', where(scanAll(ASSIGNED)));
add('SHIP-04', 'review', 'Folder not checked: do not ship it, or check its content by hand.', skipped);

// A variable is not replaced in these files: PATH-05 lists them, PATH-01 and PATH-02 skip them.
const readAsIs = (f) => f.endsWith('.md') && !/^(agents|commands)\/|\/SKILL\.md$|^README\.md$/.test(f);
const missing = (rel) => !/[<>*{}$]/.test(rel) && !fs.existsSync(path.join(root, rel));
add('PATH-01', 'error', 'Path under ${CLAUDE_PLUGIN_ROOT} that does not exist.',
  show(scan(/\$\{?CLAUDE_PLUGIN_ROOT\}?(?:\\?")?\/([\w@./-]*\w)/g, (m, f) => !readAsIs(f) && missing(m[1]))));
add('PATH-02', 'error', 'Path from ${CLAUDE_SKILL_DIR} that does not exist.',
  show(scan(/\$\{CLAUDE_SKILL_DIR\}\/([\w@./-]*\w)/g, (m, f) => !readAsIs(f) && /^skills\/[^/]+\//.test(f) && missing(path.posix.join('skills', f.split('/')[1], m[1])))));
add('PATH-03', 'review', 'Reference relative to the old .claude/ folder. Use ${CLAUDE_PLUGIN_ROOT}/..., or a relative path inside a reference file, unless the text only documents the syntax.',
  show(scan(/(?<![\w./-])@(references|rules|scripts|docs)\/[\w./-]*\w/g)));
add('PATH-04', 'review', 'Path of the project. Keep it only if the plugin really targets the user\'s project.',
  show(scan(/(?<![\w-])\.claude\/[\w./-]*|\$\{?CLAUDE_PROJECT_DIR\}?[\w./-]*/g)));

add('PATH-05', 'review', 'Variable in a file that is read as is: it is not replaced. Use a path relative to this file, unless the text only documents the syntax.',
  show(scan(/\$\{CLAUDE_(PLUGIN_ROOT|SKILL_DIR)\}/g, (m, f) => readAsIs(f))));
add('PATH-06', 'review', 'Absolute path: it exists on one machine only. Use a variable, unless it is an example.',
  show(scan(/(?<![\w./-])(?:[A-Za-z]:[\\/]|\/(?:home|Users)\/)[\w.\\/-]+/g)));

const skills = fs.existsSync(path.join(root, 'skills')) ? fs.readdirSync(path.join(root, 'skills')) : [];
if (skills.length) {
  const names = skills.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  add('NAME-01', 'review', 'Skill called without the plugin prefix (/plugin:skill).', show(scan(new RegExp(`(?<![\\w/:.}-])/(${names})(?![\\w/-])`, 'g'))));
}

add('COMP-01', 'error', 'Component inside .claude-plugin/: it does not load.',
  files.filter((f) => /^\.claude-plugin\/.+\//.test(f)));
add('COMP-02', 'review', 'Not loaded from a plugin: move the content to a skill or a hook, unless it is meant for the contributors of the plugin.',
  files.filter((f) => f === 'CLAUDE.md' || f.startsWith('rules/')));

// Hooks come from hooks/hooks.json and from plugin.json, which holds an event map or the path of a hooks file.
const readJson = (rel, base = root) => {
  if (!fs.existsSync(path.join(base, rel))) return {};
  try {
    return JSON.parse(fs.readFileSync(path.join(base, rel), 'utf8'));
  } catch {
    // The parser message may quote the content of the file: it is not printed.
    add('JSON-01', 'error', 'Invalid JSON: its hooks were not checked.', [path.join(base, rel).split(path.sep).join('/')]);
    return {};
  }
};
const eventMaps = ['hooks/hooks.json', readJson('.claude-plugin/plugin.json').hooks ?? []].flat()
  .map((h) => (typeof h === 'string' ? readJson(h).hooks ?? {} : h));
// A command may hold a secret: a hook is shown by its position, never by its text.
const handlers = eventMaps.flatMap((m) => Object.entries(m)).flatMap(([event, groups]) => [groups].flat()
  .flatMap((g, i) => (g.hooks ?? []).map((h, j) => ({ ...h, at: `${event}, group ${i + 1}, hook ${j + 1}` }))));
add('HOOK-01', 'error', '${user_config.*} in a shell-form hook is rejected at run time: use args.',
  handlers.filter((h) => !h.args && /\$\{user_config\./.test(h.command ?? '')).map((h) => h.at));
add('HOOK-02', 'review', 'Relative path in a hook: it starts from the project of the user, not from the plugin. Use ${CLAUDE_PLUGIN_ROOT}/...',
  handlers.filter((h) => /(?:^|[\s"'])(?:\.{1,2}|scripts|hooks|bin)\//.test([h.command, ...(h.args ?? [])].join(' '))).map((h) => h.at));

if (source) {
  const src = path.join(path.resolve(source), '.claude');
  if (!fs.existsSync(src)) usage(`No .claude folder in ${source}`);
  // hooks/x may have moved to scripts/x. settings.json is not a file to copy.
  const inSource = walk(src, src);
  const left = [...inSource.files, ...inSource.links].filter((f) => f !== 'settings.json'
    && !fs.existsSync(path.join(root, f)) && !fs.existsSync(path.join(root, f.replace(/^hooks\//, 'scripts/'))));
  const groups = {};
  for (const f of left) (groups[f.includes('/') ? `${f.split('/')[0]}/` : f] ??= []).push(f);
  const items = Object.entries(groups).map(([g, l]) => `.claude/${g} (${l.length})`);
  for (const f of ['CLAUDE.md', '.mcp.json']) {
    if (fs.existsSync(path.join(source, f)) && !fs.existsSync(path.join(root, f))) items.push(f);
  }
  const events = Object.keys(readJson('settings.json', src).hooks ?? {});
  items.push(...events.filter((e) => !eventMaps.some((m) => m[e])).map((e) => `.claude/settings.json hooks: ${e}`));
  add('CONV-01', 'review', 'In the project, without a counterpart in the plugin. Convert each one or announce it as not converted.', items);
}

const errors = findings.filter((x) => x.severity === 'error').length;
console.log(JSON.stringify({ plugin: root, files: files.length, errors, findings }, null, 2));
process.exitCode = errors ? 1 : 0;
