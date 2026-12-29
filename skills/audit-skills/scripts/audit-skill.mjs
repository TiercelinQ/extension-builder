#!/usr/bin/env node
// Static audit of Claude Code skills and subagents. No network, no LLM, read-only.
// Usage: node audit-skill.mjs <path>... [--forbid <regex>]... [--pretty]
//        node audit-skill.mjs --score [--measured] [<criterion>:<severity>]...
//   <path>: a SKILL.md, a skill folder, a folder of skills, an agent .md file or an agents folder.
//   --forbid: regex (case-insensitive) that must not appear in the audited files, repeatable.
//   --score: compute the final scores from the findings kept by the reviewer. --measured: a real run was observed.
// Output: JSON on stdout. The audit mode gives findings, never an overall score: it cannot judge the instructions.
// Severities: blocker, major, minor, review (heuristic, no effect on the score until a reviewer confirms it).

import fs from 'node:fs';
import path from 'node:path';

const KNOWN_SKILL_FIELDS = new Set([
  'name', 'description', 'when_to_use', 'argument-hint', 'arguments', 'disable-model-invocation',
  'user-invocable', 'allowed-tools', 'disallowed-tools', 'model', 'effort', 'context', 'agent', 'background', 'hooks', 'paths',
  'shell', 'license', 'compatibility', 'metadata', 'version', 'display-name', 'default-enabled', 'fallback',
]);
const KNOWN_AGENT_FIELDS = new Set([
  'name', 'description', 'tools', 'disallowedTools', 'model', 'permissionMode', 'maxTurns',
  'skills', 'mcpServers', 'hooks', 'memory', 'background', 'effort', 'isolation', 'color',
  'initialPrompt', 'omitClaudeMd', 'autoCompactWindow', 'experimental',
]);
// Criterion -> weight in the overall score.
const WEIGHTS = { effectiveness: 3, reliability: 2, security: 2, flexibility: 1, maintainability: 1, conformity: 1, cost: 1 };
const SEVERITIES = ['blocker', 'major', 'minor'];
const UNMEASURED_MAX = 4; // effectiveness ceiling when no real run was observed
// Listed by name, never opened.
const PRIVATE_FILE = /(^|\/)(\.env(\.[^/]+)?|id_(rsa|ed25519)|[^/]+\.(pem|key|pfx|p12))$/i;

// Hidden in the excerpts. Broad on purpose: an excerpt that hides too much costs nothing.
const SENSITIVE = /\b(?:sk-|gh[pousr]_|github_pat_|glpat-|xox[abeprs]-|AIza|AKIA)[\w-]+|(?:key|secret|password|token)["']?\s*[:=]\s*["']?[^\s"'`]+|\b(?:Bearer|Basic)\s+[^\s"'`]+|:\/\/[^\s\/@]+@/gi;

// id, severity, regex, message, fix. "review" when the text may only document the pattern.
const SECURITY_PATTERNS = [
  ['SEC-02', 'review', /\b(curl|wget|irm|iwr|Invoke-WebRequest|Invoke-RestMethod)\b[^\n|]*\|\s*(sudo\s+)?(ba|z)?(sh|iex|Invoke-Expression)\b/gi, 'Downloaded content piped to a shell', 'Download, check (version, checksum), then run.'],
  ['SEC-03', 'review', /--dangerously-skip-permissions|\bbypassPermissions\b|--no-verify\b/g, 'Safety bypass', 'Remove it, or grant the narrow permission that is really needed.'],
  ['SEC-04', 'major', /[\u200b\u202a-\u202e\u2066-\u2069]|\udb40[\udc00-\udc7f]/g, 'Invisible or direction-changing character, a known way to hide instructions', 'Delete it, then re-read the line.'],
  ['SEC-06', 'review', /(?<![\w.])eval\(|\bshell\s*=\s*True\b|\bInvoke-Expression\b|\bos\.system\(/g, 'Dynamic execution', 'Call the program with an argument list and validate the inputs.'],
];

function usage(msg) {
  if (msg) console.error(msg);
  console.error('Usage: node audit-skill.mjs <path>... [--forbid <regex>]... [--pretty]');
  console.error('       node audit-skill.mjs --score [--measured] [<criterion>:<severity>]...');
  console.error(`Criteria: ${Object.keys(WEIGHTS).join(', ')}. Severities: ${SEVERITIES.join(', ')}.`);
  process.exit(2);
}

function parseArgs(argv) {
  const targets = [];
  const forbid = [];
  let pretty = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--forbid') {
      if (i + 1 >= argv.length) usage('--forbid needs a value');
      try { forbid.push(new RegExp(argv[++i], 'gi')); } catch (e) { usage(`Invalid regex: ${e.message}`); }
    } else if (argv[i] === '--pretty') pretty = true;
    else targets.push(argv[i]);
  }
  if (targets.length === 0) usage('No path given');
  return { targets, forbid, pretty };
}

// Final scores from confirmed findings. A blocker or a major finding caps the result, so a mean cannot hide it.
function score(argv) {
  const measured = argv.includes('--measured');
  const findings = argv.filter((a) => a !== '--measured').map((a) => {
    const [criterion, severity] = a.split(':');
    if (!Object.hasOwn(WEIGHTS, criterion) || !SEVERITIES.includes(severity)) usage(`Invalid finding: ${a}`);
    return { criterion, severity };
  });
  const count = (sev, c) => findings.filter((x) => x.severity === sev && (!c || x.criterion === c)).length;
  const scores = {};
  let sum = 0;
  for (const [c, weight] of Object.entries(WEIGHTS)) {
    let v = c === 'effectiveness' && !measured ? UNMEASURED_MAX : 5;
    v -= 0.5 * count('minor', c) + 1.5 * count('major', c);
    if (count('major', c)) v = Math.min(v, 3);
    if (count('blocker', c)) v = Math.min(v, 1);
    scores[c] = Math.max(0, v);
    sum += scores[c] * weight;
  }
  const mean = sum / Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  let cap = 5;
  if (count('major') === 1) cap = 3.9;
  if (count('major') > 1) cap = 3.4;
  if (count('blocker')) cap = 2;
  const overall = Math.round(Math.min(mean, cap) * 10) / 10;
  return { scores, overall, cap, measured };
}

// Collect the items to audit: { kind, file, dir }.
function resolveTargets(targets) {
  const items = [];
  for (const t of targets) {
    const p = path.resolve(t);
    if (!fs.existsSync(p)) usage(`Path not found: ${t}`);
    const st = fs.statSync(p);
    if (st.isFile()) {
      items.push(path.basename(p) === 'SKILL.md'
        ? { kind: 'skill', file: p, dir: path.dirname(p) }
        : { kind: 'agent', file: p, dir: path.dirname(p) });
    } else if (fs.existsSync(path.join(p, 'SKILL.md'))) {
      items.push({ kind: 'skill', file: path.join(p, 'SKILL.md'), dir: p });
    } else {
      for (const e of fs.readdirSync(p, { withFileTypes: true })) {
        // existsSync follows symlinks and junctions, which Dirent.isDirectory() reports as false.
        if (fs.existsSync(path.join(p, e.name, 'SKILL.md'))) {
          items.push({ kind: 'skill', file: path.join(p, e.name, 'SKILL.md'), dir: path.join(p, e.name) });
        } else if (e.isFile() && e.name.endsWith('.md') && path.basename(p) === 'agents') {
          items.push({ kind: 'agent', file: path.join(p, e.name), dir: p });
        }
      }
    }
  }
  if (items.length === 0) usage('No skill or agent file found in the given paths');
  return items;
}

// Minimal frontmatter reader: top-level keys only. Not a full YAML parser.
function parseFrontmatter(text) {
  const lines = text.split('\n');
  if (lines[0] !== '---') return { present: false, closed: false, fields: {}, raw: {}, body: text, bodyStart: 0 };
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (end < 0) return { present: true, closed: false, fields: {}, raw: {}, body: '', bodyStart: lines.length };
  const fields = {};
  const raw = {}; // first line of each value, quotes kept
  let cur = null;
  for (const l of lines.slice(1, end)) {
    const m = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(l);
    if (m) { cur = m[1]; fields[cur] = m[2]; raw[cur] = m[2]; }
    else if (cur) fields[cur] += ' ' + l.trim();
  }
  for (const k of Object.keys(fields)) {
    fields[k] = fields[k].replace(/^[>|][-+]?\s*/, '').replace(/^(['"])(.*)\1$/, '$2').trim();
  }
  return { present: true, closed: true, fields, raw, body: lines.slice(end + 1).join('\n'), bodyStart: end + 1 };
}

// Links are listed and never followed: the target may be private, missing or a parent folder.
function listFiles(dir, base = dir, found = { files: [], links: [], secrets: [], skipped: [] }) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    const rel = path.relative(base, full).split(path.sep).join('/');
    if (rel === '.git') continue;
    if (e.name === 'node_modules' || e.name === '.git') found.skipped.push(rel);
    else if (e.name === 'secrets') found.secrets.push(rel);
    else if (e.isSymbolicLink() && rel !== 'SKILL.md') found.links.push(rel);
    else if (e.isDirectory()) listFiles(full, base, found);
    else found.files.push(rel);
  }
  return found;
}

const tokens = (s) => Math.ceil(s.length / 4);
const isBuildArtifact = (rel) => /(^|\/)__pycache__\//.test(rel) || /\.py[co]$/.test(rel);
const lineOf = (content, index, lineOffset = 0) => lineOffset + content.slice(0, index).split('\n').length;
// The mask keeps the length, so the index of a hit stays valid.
const mask = (s) => s.replace(SENSITIVE, (m) => '*'.repeat(m.length));
const nameSome = (list) => `${list.slice(0, 5).join(', ')}${list.length > 5 ? ', ...' : ''}`;
// Up to 3 locations with an excerpt, so a reviewer can dismiss data or code without opening the file.
function locate(rel, content, hits, lineOffset = 0) {
  const masked = mask(content);
  const where = hits.slice(0, 3).map((h) => {
    const line = lineOf(content, h.index, lineOffset);
    const excerpt = masked.slice(Math.max(0, h.index - 15), h.index + h[0].length + 15).replace(/\s+/g, ' ').trim();
    return `${rel}:${line} "${excerpt}"`;
  });
  return `${where.join('; ')}${hits.length > 3 ? '; ...' : ''}`;
}
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function auditOne(item, forbid) {
  const checks = [];
  const add = (id, criterion, severity, message, fix) => checks.push({ id, criterion, severity, message, fix });
  let raw = fs.readFileSync(item.file, 'utf8');
  const hasBom = raw.charCodeAt(0) === 0xfeff;
  if (hasBom) raw = raw.slice(1);
  const text = raw.replace(/\r\n/g, '\n');
  const fm = parseFrontmatter(text);
  const f = fm.fields;
  const isSkill = item.kind === 'skill';
  const dirName = path.basename(item.dir);

  // Frontmatter
  if (hasBom) add('FM-01', 'reliability', 'major', 'File starts with a BOM, so --- is not the first character.', 'Save as UTF-8 without BOM.');
  if (!fm.present) add('FM-01', 'reliability', 'blocker', 'No frontmatter: --- must be the first line.', 'Add a frontmatter block with name and description.');
  else if (!fm.closed) add('FM-01', 'reliability', 'blocker', 'Frontmatter is not closed by a --- line.', 'Add the closing --- line.');

  const name = f.name;
  if (!name) {
    if (isSkill) add('FM-02', 'conformity', 'minor', `No name field: Claude Code falls back on the folder "${dirName}", but the Agent Skills specification requires it.`, 'Set name to the folder name.');
    else add('FM-02', 'reliability', 'blocker', 'Subagent without name: the file is ignored.', 'Add name.');
  } else {
    if (/[<>\u0000-\u001f]| {2,}/.test(name)) add('FM-02', 'reliability', 'major', 'name contains <, >, a control character or repeated spaces.', 'Use lowercase letters, digits and hyphens.');
    else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64) add('FM-02', 'conformity', 'minor', `name "${name}" is not kebab-case or exceeds 64 characters.`, 'Rename to lowercase-hyphenated, 64 characters max.');
    if (isSkill && name !== dirName) add('FM-02', 'conformity', 'minor', `name "${name}" differs from folder "${dirName}".`, 'Align the folder and the name.');
  }

  const desc = f.description || '';
  const descLen = desc.length + (f.when_to_use || '').length;
  if (!desc) add('FM-03', 'effectiveness', 'blocker', 'description is missing or empty.', 'Write a description: key use case first, words users say.');
  else {
    if (descLen > 1536) add('FM-03', 'effectiveness', 'major', `description + when_to_use is ${descLen} characters, truncated at 1536.`, 'Shorten it.');
    else if (desc.length > 1024) add('FM-03', 'conformity', 'minor', `description is ${desc.length} characters, the Agent Skills specification allows 1024.`, 'Shorten it.');
    else if (descLen > 600) add('FM-03', 'cost', 'minor', `description is ${descLen} characters (heuristic threshold 600). It is loaded in every session.`, 'Cut to the trigger cases.');
    if (desc.length < 40) add('FM-03', 'effectiveness', 'major', 'description is very short, triggering will be unreliable.', 'State the use case and the user words.');
    if (!/\b(use|when|for any|for every|pour toute|pour tout|dès que|lorsque|quand)\b/i.test(desc)) add('FM-04', 'effectiveness', 'review', 'description has no explicit trigger cue ("use when", "for any request").', 'Say when to use it.');
  }

  for (const [k, v] of Object.entries(fm.raw)) {
    if (/^[^'"|>[{&*!].*(:\s| #)/.test(v)) add('FM-09', 'conformity', 'minor', `${k} is unquoted and contains ": " or " #": invalid or truncated for a strict YAML parser, even if Claude Code accepts it.`, 'Quote the value or rephrase it.');
  }

  const unclosed = Object.keys(f).filter((k) => f[k].startsWith('[') && !f[k].includes(']'));
  if (unclosed.length) add('FM-10', 'reliability', 'major', `Unclosed "[" in: ${unclosed.join(', ')}. The YAML is invalid, and claude plugin validate accepts it.`, 'Close the list with "]".');

  const known = isSkill ? KNOWN_SKILL_FIELDS : KNOWN_AGENT_FIELDS;
  const unknown = Object.keys(f).filter((k) => !known.has(k));
  if (unknown.length) add('FM-05', 'conformity', 'minor', `Fields not in the known list: ${unknown.join(', ')}. Unknown fields are ignored without error (the list may be outdated).`, 'Check the field names against the docs.');

  const allowed = f['allowed-tools'] || '';
  if (/(^|[\s,])Bash(\(\*\))?([\s,]|$)|Bash\(\*\)/.test(allowed)) add('FM-06', 'security', 'major', 'allowed-tools grants Bash without a narrow pattern.', 'Use patterns such as Bash(git commit *).');
  if (/Bash\((node|python3?|py|bash|sh|zsh|pwsh|powershell|npx|uvx|ruby|perl)\s+\*/i.test(allowed)) add('FM-06', 'security', 'major', 'allowed-tools puts a wildcard right after an interpreter: any inline code is pre-approved.', 'Put the full script path before the wildcard, or remove the grant.');
  if (!isSkill) {
    if (!f.tools) add('FM-07', 'security', 'minor', 'tools is omitted: the subagent gets every tool.', 'List the minimum tools (no Edit or Write for a reviewer).');
    if (fm.body.trim().length < 20) add('FM-08', 'effectiveness', 'blocker', 'Subagent body (system prompt) is empty.', 'Write the system prompt.');
  }

  // Body
  const body = fm.body;
  const bodyLines = body.split('\n');
  const bodyTokens = tokens(body);
  if (bodyTokens > 5000) add('BODY-01', 'cost', 'minor', `Body is about ${bodyTokens} tokens: only the first 5000 survive compaction.`, 'Move detail to references/ or scripts/, keep the essentials at the top.');
  if (bodyLines.length > 500) add('BODY-01', 'maintainability', 'minor', `Body is ${bodyLines.length} lines (guideline: 500 max).`, 'Split into referenced files.');
  if (bodyLines.length > 40 && !/^#{2,}\s/m.test(body)) add('BODY-02', 'maintainability', 'minor', 'Long body without ## headings.', 'Structure it with headings.');

  if (/[A-Za-z]:\\Users\\|\/home\/\w+|\/Users\/\w+/.test(body)) add('BODY-03', 'flexibility', 'minor', 'Hard-coded personal absolute path in the body.', 'Use ${CLAUDE_SKILL_DIR}, ~ or a relative path.');

  // Commands only, and not inside a permission pattern such as Bash(git commit *).
  const sideEffects = [...body.matchAll(/(?<!\()\b(git (commit|push)|git reset --hard|rm -rf|(npm|yarn|pnpm) publish|terraform apply|kubectl delete|drop table|Remove-Item)\b/gi)];
  if (isSkill && sideEffects.length && f['disable-model-invocation'] !== 'true') add('BODY-04', 'security', 'review', `Side effect command(s) in a skill the model can invoke: ${locate('SKILL.md', body, sideEffects, fm.bodyStart)}.`, 'If the skill runs it: require a confirmation before it, or set disable-model-invocation: true.');

  if (!f.compatibility) {
    const posix = [...new Set([...body.matchAll(/(?<![\w./-])(jq|nohup|lsof|chmod|\/tmp\/)(?![\w-])/g)].map((m) => m[1]))];
    if (posix.length) add('PORT-01', 'reliability', 'review', `Body relies on ${posix.join(', ')}, not available everywhere (Windows, minimal images), and compatibility is not set.`, 'Check they are installed, give a fallback, or declare compatibility.');
  }

  // The command is not quoted: it may hold a secret.
  const injected = body.replaceAll('\0', '');
  for (const m of injected.matchAll(/!`([^`\n]+)`/g)) {
    const at = `${path.basename(item.file)}:${lineOf(injected, m.index, fm.bodyStart)}`;
    if (/\$(ARGUMENTS|\d)/.test(m[1])) add('SEC-05', 'security', 'major', `Injection at ${at} puts user arguments in a shell command that runs before any review.`, 'Pass the arguments to a script that validates them, or drop the injection.');
    if (!/\|\|\s*true/.test(m[1])) add('BODY-05', 'reliability', 'review', `Injection at ${at} cancels the invocation if it exits non-zero.`, 'Append || true if a non-zero code is expected.');
  }

  if (isSkill) {
    const replaced = [...body.matchAll(/\$\{CLAUDE_(?:PROJECT_DIR|SESSION_ID|EFFORT)\}|\$\{CLAUDE_SKILL_DIR\}(?!\/)|`[^`\n]*\\\$(?:\d|ARGUMENTS\b)[^`\n]*`/g)];
    if (replaced.length) add('BODY-09', 'effectiveness', 'review', `Replaced when the skill loads, the model sees the value: ${locate('SKILL.md', body, replaced, fm.bodyStart)}.`, 'If the text documents the syntax, name the variable without ${ }.');
  }

  let fence = null;
  const seen = new Map();
  bodyLines.forEach((l, i) => {
    if (/^\s*```/.test(l)) {
      if (fence === null) fence = i; else {
        if (i - fence > 40) add('BODY-06', 'cost', 'review', `Fenced block of ${i - fence - 1} lines at body line ${fence + 1}.`, 'If deterministic, move it to scripts/ so it costs no context.');
        fence = null;
      }
    }
    const t = l.trim();
    if (t.length > 60) seen.set(t, (seen.get(t) || 0) + 1);
  });
  const dupes = [...seen.values()].filter((n) => n > 1).length;
  if (dupes) add('BODY-07', 'maintainability', 'minor', `${dupes} long line(s) repeated verbatim.`, 'Say it once and point to it.');

  const dates = body.match(/\b20\d\d-\d\d-\d\d\b/g);
  if (dates) add('BODY-08', 'maintainability', 'review', `${dates.length} literal date(s) in the body: dated claims go stale.`, 'Keep dates in references or drop them.');

  // Files of a skill folder
  let files = [];
  let scripts = [];
  let secrets = [];
  if (isSkill) {
    const { files: all, links, skipped, ...found } = listFiles(item.dir);
    secrets = found.secrets;
    if (links.length) add('LINK-01', 'security', 'review', `${links.length} link(s) not followed, content not checked: ${nameSome(links)}.`, 'Replace the link with the file, or check its target.');
    if (skipped.length) add('SEC-08', 'security', 'review', `Folder(s) not checked: ${nameSome(skipped)}.`, 'Remove them from the skill, or check their content by hand.');
    const artifacts = all.filter(isBuildArtifact);
    if (artifacts.length) add('REF-03', 'maintainability', 'minor', `${artifacts.length} build artifact(s) (__pycache__/, .pyc) in the skill folder.`, 'Delete them: they are regenerated when the scripts run.');
    files = all.filter((x) => !isBuildArtifact(x));
    scripts = files.filter((x) => x.startsWith('scripts/'));
  }

  const privateFiles = [...files.filter((x) => PRIVATE_FILE.test(x)), ...secrets];
  if (privateFiles.length) add('SEC-07', 'security', 'review', `Private file(s) in the skill folder, not opened: ${nameSome(privateFiles)}.`, 'If they are real: remove them, and revoke any key already shared.');

  // Files of the skill (or the agent file), read once. Without a NUL byte, a file is text whatever its extension.
  const contents = isSkill
    ? files.filter((x) => !PRIVATE_FILE.test(x)).map((x) => [x, x === 'SKILL.md' ? text : fs.readFileSync(path.join(item.dir, x), 'utf8')])
    : [[path.basename(item.file), text]];
  const texts = contents.filter(([, content]) => !content.includes('\0'));

  if (isSkill) {
    // "@references/x.md" may also point to the folder that holds skills/, usually .claude.
    const missing = new Set([...body.matchAll(/(?<![\w./-])(@?)((?:scripts|references|assets|templates|examples)\/[\w@./-]+\.\w+)/g)]
      .filter(([, at, rel]) => !fs.existsSync(path.join(item.dir, rel)) && !(at && fs.existsSync(path.join(item.dir, '..', '..', rel))))
      .map((m) => m[2]));
    if (missing.size) add('REF-01', 'reliability', 'major', `${missing.size} referenced file(s) not found: ${[...missing].slice(0, 5).join(', ')}${missing.size > 5 ? ', ...' : ''}.`, 'Create them, fix the path, or dismiss if the text is only an example.');
    // A file cited by another bundled file (a helper module imported by a script, for example) is referenced too.
    const citedByOtherFile = (rel) => {
      const stem = path.posix.basename(rel).replace(/\.[^.]+$/, '');
      const re = new RegExp(`(?<![\\w-])${escapeRegex(stem)}(?![\\w-])`);
      return texts.some(([other, content]) => other !== rel && other !== 'SKILL.md' && re.test(content));
    };
    const unmentioned = [];
    for (const rel of files) {
      if (rel === 'SKILL.md') continue;
      // evals/ holds test fixtures and graders run by `claude plugin eval`, never loaded by the skill itself.
      if (rel.startsWith('evals/') || /^LICENSE(\.\w+)?$/i.test(rel)) continue;
      if (!body.includes(rel) && !body.includes(path.posix.basename(rel)) && !citedByOtherFile(rel)) unmentioned.push(rel);
    }
    if (unmentioned.length) add('REF-02', 'maintainability', 'minor', `${unmentioned.length} file(s) never mentioned: ${unmentioned.slice(0, 5).join(', ')}${unmentioned.length > 5 ? ', ...' : ''}.`, 'Reference them with a loading condition, or remove them.');
    if (scripts.length === 0 && bodyTokens > 2500) add('COST-01', 'cost', 'review', 'No script bundled and the body is long: deterministic steps could run as scripts.', 'Move repeatable checks or transformations to scripts/.');
  }

  // Secrets and forbidden patterns.
  for (const [rel, content] of contents) {
    const binary = content.includes('\0');
    // A file with NUL bytes is also searched without them: this reads the ASCII text of UTF-16.
    const versions = binary ? [content, content.replaceAll('\0', '')] : [content];
    const search = (re) => {
      for (const v of versions) {
        const hits = [...v.matchAll(re)];
        if (hits.length) return { v, hits };
      }
      return { v: content, hits: [] };
    };
    const linesOf = (re) => {
      const { v, hits } = search(re);
      return hits.slice(0, 3).map((h) => lineOf(v, h.index)).join(', ');
    };
    const certain = linesOf(/\bsk-[A-Za-z0-9_-]{20,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_\w{20,}|\bglpat-[\w-]{20,}|\bxox[abeprs]-[\w-]{10,}|\bAIza[\w-]{30,}|\bAKIA[0-9A-Z]{16}\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/g);
    const likely = linesOf(/(?:(?:api[_-]?key|[_-]key|secret|password|token)["']?\s*[:=]\s*['"]?|\bBearer\s+)[A-Za-z0-9_-]{16,}/gi);
    if (certain) add('SEC-01', 'security', 'blocker', `Secret in ${rel}, line(s) ${certain}.`, 'Revoke it, remove it and use an environment variable.');
    else if (likely) add('SEC-01', 'security', 'review', `Possible secret in ${rel}, line(s) ${likely}.`, 'If it is real: revoke it, remove it and use an environment variable.');
    for (const [id, severity, re, message, fix] of SECURITY_PATTERNS) {
      const { v, hits } = search(re);
      if (!hits.length) continue;
      // SEC-02 matches a whole command, which may hold a secret: lines only.
      const where = id === 'SEC-02' ? `${rel}, line(s) ${linesOf(re)}` : locate(rel, v, hits);
      // Random bytes of an image can look like a hidden character: a person decides.
      add(id, 'security', binary && rel !== 'SKILL.md' ? 'review' : severity, `${message}: ${where}.`, fix);
    }
    if (binary) continue;
    for (const re of forbid) {
      re.lastIndex = 0;
      const hits = [...content.matchAll(re)];
      if (!hits.length) continue;
      add('CONV-01', 'conformity', 'minor', `Forbidden pattern /${re.source}/ found ${hits.length} time(s): ${locate(rel, content, hits)}.`, 'Rewrite to follow the project conventions.');
    }
  }

  return {
    path: item.file,
    kind: item.kind,
    name: name || dirName,
    metrics: { descriptionChars: descLen, bodyLines: bodyLines.length, bodyTokensEstimate: bodyTokens, files: files.length, scripts: scripts.length },
    checks,
    _desc: desc,
  };
}

function words(s) {
  return new Set(s.toLowerCase().match(/[a-zà-ÿ]{4,}/g) || []);
}

function crossChecks(results) {
  const out = [];
  for (let i = 0; i < results.length; i++) {
    for (let j = i + 1; j < results.length; j++) {
      const a = words(results[i]._desc);
      const b = words(results[j]._desc);
      const inter = [...a].filter((w) => b.has(w)).length;
      const union = new Set([...a, ...b]).size;
      const sim = union ? inter / union : 0;
      if (sim >= 0.5) out.push({ id: 'DUP-01', criterion: 'effectiveness', severity: 'minor', message: `Descriptions of "${results[i].name}" and "${results[j].name}" overlap (${Math.round(sim * 100)}% shared words): triggering may confuse them.`, fix: 'Make each description say what the other one does not cover.' });
    }
  }
  return out;
}

if (process.argv[2] === '--score') {
  console.log(JSON.stringify(score(process.argv.slice(3))));
  process.exit(0);
}
const { targets, forbid, pretty } = parseArgs(process.argv.slice(2));
const results = resolveTargets(targets).map((it) => auditOne(it, forbid));
const output = { audited: results.map(({ _desc, ...r }) => r), crossChecks: crossChecks(results) };
console.log(JSON.stringify(output, null, pretty ? 2 : 0));
