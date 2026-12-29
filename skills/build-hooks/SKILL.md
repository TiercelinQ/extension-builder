---
name: build-hooks
description: Guide the creation, modification or debugging of a Claude Code hook, from the event to the test. For any request about a hook, matcher, exit code, tool blocking or deterministic automation. Mots-clés FR - créer ou modifier un hook, matcher, code de sortie, bloquer un outil, automatisation déterministe.
---

# Claude Code hooks: guided workflow

## On trigger

Start the first reply with a recap of 1 to 2 sentences, in the user's language, then continue with the workflow. Content, adapted to the request:

- Objective: guide the creation, modification or debugging of a hook, a deterministic script that Claude Code runs on an event (tool call, stop, session start) whatever the agent decides.
- Related notions, in one clause: a skill or a subagent carries a procedure or a delegated task but the agent may not follow it, a plugin can ship hooks, and a hook can also be declared in the frontmatter of a skill or subagent.
- Skip the recap on later turns of the same conversation.

## Standing rules

- Languages: conversation in the user's language. Scripts, code comments, file and variable names, stdout and stderr messages: in English.
- Produce strictly what is asked: one hook, its script, its test. No neighboring hook, no added logging.
- User choices: use `AskUserQuestion` whenever the answer can be enumerated (see "User input"). Free-form text only when options cannot be listed.
- Uncertainty: say so. Never infer an input or output field specific to an event that is absent from this skill.
- Compromise: explain it before applying it.
- Replies in the user's language, dense, in lists. No opening or closing formula, except the trigger recap.

## User input

- Use `AskUserQuestion` for every closed question: event, scope, blocking or informing, handler type, OS, plan approval, next step.
- Limits per call: 4 questions at most, 2 to 4 options each. "Other" free-form input is added automatically, do not list it.
- Recommendation: put the recommended option first and end its label with "(Recommended)". The description of each option states the consequence in one line. The recommendation is justified by what the user already said or by the rules below.
- Options are directly usable values (`PreToolUse`, `.claude/settings.local.json`, `exit 2`), not vague descriptions.
- Several possible readings of a request: one question, one option per reading, the most likely first.
- Free text goes in the message body, not in options: matcher, exact action, script content.
- One series only: a single message plus a single `AskUserQuestion` call. If more than 4 closed questions remain, keep the ones that change the output and apply the recommended default to the others, announced in the plan.
- A question whose answer is already known (stated by the user, visible in the project) is not asked again.
- If `AskUserQuestion` is not available: the same questions as a numbered list in the message, with the recommended choice marked "(recommended)".

## Sources

- Reference, including the input and output schema of each event: https://code.claude.com/docs/en/hooks.md (`.md` suffix required for the fetch tool), or the section pasted by the user.
- Read a page only when the answer depends on it and the user's rules allow the fetch. Otherwise say that the point is not verified.
- Skills, subagents and plugins: skills build-skills-and-subagents and build-plugins, if installed.

## Workflow

Debugging an existing hook: read its configuration and script, start at step 7, then steps 3 to 6.

### 1. Scope

A hook fits a deterministic action that does not depend on the LLM. Otherwise: CLAUDE.md (fixed instructions), skill (procedure), permissions (strict allow or deny).

Event by need:

- Block a tool call: `PreToolUse`.
- React after an edit: `PostToolUse` (the tool has already run, nothing to undo).
- Prevent Claude from stopping: `Stop`.
- Context or variables at startup: `SessionStart`.
- Filter a prompt: `UserPromptSubmit`.
- Alert the user: `Notification`.
- See changes made through Bash too: `FileChanged` for files named in advance (`matcher` or `watchPaths`), `Stop` for any file.

Ask everything in one message:

- `AskUserQuestion`: event (the likely candidates, recommended first), block or only inform, scope (user, shared project, local project, or component: plugin, skill or subagent), OS.
- Free text: matcher, exact action.

### 2. Plan

Announce: script, configuration block and target file, test outside Claude, verification inside Claude. Validation through `AskUserQuestion` (options: validate, modify, cancel; validate recommended) if scoping left open choices or the user's rules require plan approval, otherwise proceed.

### 3. Produce

Run `claude --version` first and compare it with the minimum versions in "Limits". If it is older, propose the update, or leave the field out and say what is lost.

Order: write the script, test it outside Claude (step 4, point 1), then add the configuration. A faulty policy hook that is already active can block the tools needed to repair it.

Structure: `hooks` > event name > group (optional `matcher`) > `hooks` array of handlers.

Locations: `~/.claude/settings.json` (you), `.claude/settings.json` (project, committable), `.claude/settings.local.json` (project, not shared), `hooks/hooks.json` of a plugin (`"hooks"` key required), skill or subagent frontmatter. Strict JSON: no trailing comma, no comment.

Example, a policy hook in `.claude/settings.json` (merge it into the existing `hooks` object, keep the entries already there):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|PowerShell",
        "hooks": [
          {
            "type": "command",
            "command": "node",
            "args": ["<PROJECT_DIR>/.claude/hooks/<name>.mjs"],
            "onFailure": "block"
          }
        ]
      }
    ]
  }
}
```

`<PROJECT_DIR>` stands for the `CLAUDE_PROJECT_DIR` variable and `<PLUGIN_ROOT>` for the `CLAUDE_PLUGIN_ROOT` variable (hooks of a plugin). In the real file, write the variable name in braces after a `$`. Never write an absolute path instead, except in `~/.claude/settings.json`: neither variable points to that folder, and the file is not shared. There, write the absolute path of the script, with forward slashes.

Handlers:

- `command` by default. Exec form (`args` present, even `[]`) as soon as a path uses `<PROJECT_DIR>` or `<PLUGIN_ROOT>`: no quoting. Shell form for pipes and `&&`, placeholders in double quotes.
- `mcp_tool`: ignored at session launch (servers not ready), so use `command` for `SessionStart`. `prompt` and `agent` only if a decision requires judgment (`agent` is experimental).
- Shell commands go through two tools: `Bash` and, mostly on Windows, `PowerShell`. A hook on commands covers both, in the matcher and in the script, with the syntax of each (`rm -rf`, `Remove-Item -Recurse -Force`). The same applies to `if`: `Bash(git *)` and `PowerShell(git *)` are two rules, so two handlers.
- Matchers are case-sensitive. MCP tools: `mcp__<server>__<tool>` (all tools of a server: `mcp__<server>__.*`), plugin: `mcp__plugin_<plugin>_<server>__<tool>`. Some events accept no matcher (UserPromptSubmit, Stop, PostToolBatch, CwdChanged and others): check the event on the hooks page.
- `if` (a single rule, for example `Bash(git *)`): only on PreToolUse, PostToolUse, PostToolUseFailure, PermissionRequest, PermissionDenied. Elsewhere the hook never runs.
- Default timeouts: 600 s (`command`, `http`, `mcp_tool`), 30 s (`prompt`), 60 s (`agent`).

Output, one approach per hook:

- Exit codes: 0 success, 2 blocks (stderr = reason) on events that can block (listed on the hooks page), any other code = non-blocking error. Exit code 1 does not block: for a policy, `exit 2`.
- Or `exit 0` plus a single JSON object on stdout. Blocking: `{"decision": "block", "reason": "..."}` (UserPromptSubmit, PostToolUse, Stop and others) or, for PreToolUse, `hookSpecificOutput` with `hookEventName`, `permissionDecision` (allow, deny, ask, defer) and `permissionDecisionReason`.
- `additionalContext` goes inside `hookSpecificOutput` (ignored at the top level), as factual statements.
- Guard: `"onFailure": "block"` on a policy hook, otherwise a wrong path or a timeout lets everything through. No effect on Stop, SubagentStop, TaskCompleted, TeammateIdle.
- `Stop` hook: read `stop_hook_active` and exit 0 if it is `true`.
- A `deny` applies in every mode. An `allow` does not bypass the deny rules of permissions.

Script:

- Input on stdin, JSON: `tool_name` and `tool_input`, with `command` for Bash and PowerShell, `file_path` for Edit and Write. Other tools and events: check the hooks page.
- Default: Node, same behavior on Windows, macOS and Linux. For a policy, start from `assets/policy-hook.mjs` (in this skill's folder) and adapt its `check` function. It blocks when it cannot decide.
- Declare it in exec form, as in the example above. `onFailure` is for a policy only.
- Bash with `jq` only if the user asks for it: check both with `command -v` before writing it. For a policy, start the script with `command -v jq >/dev/null || exit 2`, then `set -euo pipefail` and `trap 'exit 2' ERR`. The trap does not fire for a command inside an `if`: without the first line, a missing `jq` makes the hook exit 0 and everything passes.
- An informing hook does the opposite on error: message on stderr, exit 1, which does not block but reports the failure. With exit 0 the failure may stay invisible.
- Reason on stderr, nothing else on stdout if JSON.
- A regex on a command is a guard against mistakes, not a security boundary (`rm -r -f` or an alias avoids the template). For a strict ban, add a `deny` permission.

### 4. Verify

1. Outside Claude, with the input in a file of the system temp folder, for example `{"tool_name":"Bash","tool_input":{"command":"ls"}}`:
   - Bash: `node hook.mjs < payload.json; echo $?`. PowerShell: `Get-Content payload.json -Raw | node hook.mjs; $LASTEXITCODE` (`<` does not work there, and `$?` shows `False` for 1 and for 2).
   - Cases: one that must pass, one that must block, and invalid JSON (a policy must exit 2). For a hook on commands, repeat with `"tool_name":"PowerShell"`.
   - Create the file with the Write tool. Never put the forbidden text in the test command: a hook that is already active would block that command, which looks like a successful test.
2. Inside Claude: `/hooks` (the hook appears under the right event), then trigger the event. If the action is destructive or outward, use a target that is harmless when the hook lets it through and that the rule still covers: an empty folder created in the system temp folder, `git push --dry-run`. Same rule for the tests of step 5.
   After a change of the configuration, the first command can still run with the old one: run the same test again before you conclude, here and in step 5.
3. `Ctrl+O` (transcript), or `claude --debug-file <file in the system temp folder>`.

### 5. Test with the user

Run two cases: an action that must be blocked (or reported) and one that must pass. For a policy hook, add a third: a deliberately broken hook (missing script) to confirm the effect of `onFailure`.

For the broken hook, copy the settings file first, tell the user how to restore it by hand, then restore it right after the test and confirm that the hook works again. With `"onFailure": "block"`, a broken hook also blocks the tools of its matcher, including the one needed to repair it: never run this test on a hook that matches `Edit` or `Write`.

### 6. Wrap-up

End with: files modified, test commands, remaining uncertainties. For the single next step, use `AskUserQuestion` with the possible follow-ups as options (for example package it in a plugin, nothing more), recommended one first.

### 7. Troubleshooting

- Does not trigger: wrong event, matcher case, `if` on an event without a tool, invalid JSON, skill hook not yet invoked, `allowManagedHooksOnly` or `strictPluginOnlyCustomization` active.
- "hook error": unexpected non-zero code, `command not found` (executable: check the PATH; script: check its path against step 3), `node` or `jq` missing, script not executable.
- JSON without effect: text before the JSON (an `echo` from the shell profile), field at the wrong level (`claude --debug`, look for `Hook JSON output had unrecognized keys`).
- Windows without Git Bash: only 0 and 2 count in shell form on PreToolUse and PermissionRequest. Set `onFailure` and `shell`, or use the exec form with Node.
- Background process started by the hook: print the decision first, redirect the process stdout and stderr.

## Limits

Minimum Claude Code versions, from its changelog: `args` (exec form) 2.1.139, `onFailure` on `command` and `http` hooks 2.1.295, on `mcp_tool` hooks 2.1.328. The default timeouts and the list of events that accept `if` were not checked again: confirm them on the hooks page if the hook depends on them.
