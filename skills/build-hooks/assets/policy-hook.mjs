#!/usr/bin/env node
// PreToolUse policy hook. Exit 0: allow. Exit 2: block, stderr gives the reason to Claude.
// Any error blocks: a policy that cannot decide must not let the action through.
import fs from 'node:fs';

// Adapt: return the reason to block, or null to allow.
function check({ tool_name, tool_input }) {
  if (!['Bash', 'PowerShell'].includes(tool_name)) return null;
  if (typeof tool_input?.command !== 'string') throw new Error('tool_input.command is missing.');
  const forced = /\brm\s+-(rf|fr)\b|\bRemove-Item\b(?=.*-Recurse\b)(?=.*-Force\b)/i;
  if (forced.test(tool_input.command)) return 'forced recursive deletion is not allowed.';
  return null;
}

try {
  const reason = check(JSON.parse(fs.readFileSync(0, 'utf8')));
  if (reason) {
    console.error(`Blocked: ${reason}`);
    process.exitCode = 2;
  }
} catch (e) {
  console.error(`Blocked, hook error: ${e.message}`);
  process.exitCode = 2;
}
