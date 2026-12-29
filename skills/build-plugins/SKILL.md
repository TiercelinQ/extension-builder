---
name: build-plugins
description: Guide the creation, validation, conversion from .claude or debugging of a Claude Code plugin (plugin.json, components, userConfig, sharing). For any plugin request. Mots-clés FR - créer un plugin, convertir .claude en plugin, manifeste, marketplace, partager, configuration utilisateur.
---

# Claude Code plugins: guided workflow

## On trigger

Start the first reply with a recap of 1 to 2 sentences, in the user's language, then continue with the workflow. Content, adapted to the request:

- Objective: guide the creation, validation, conversion from `.claude/` or debugging of a plugin, a package that bundles skills, subagents, hooks and servers so they can be shared and versioned.
- Related notions, in one clause: each component is built with its own skill (a skill is a procedure, a subagent an isolated agent for a delegated task, a hook a deterministic script on an event), and standalone `.claude/` configuration is enough while nothing is shared.
- Skip the recap on later turns of the same conversation.

## Standing rules

- Languages: conversation and texts meant for the plugin users in their language. Scripts, code comments, file and variable names, stdout and stderr messages: in English.
- Produce strictly what is asked: only the necessary directories and manifest fields.
- User choices: use `AskUserQuestion` whenever the answer can be enumerated (see "User input"). Free-form text only when options cannot be listed.
- Uncertainty: say so. Verify before asserting. Invent nothing.
- Compromise: explain it before applying it.
- Replies in the user's language, dense, in lists. No opening or closing formula, except the trigger recap.

## User input

- Use `AskUserQuestion` for every closed question: starting point, components, version pinning, distribution, plan approval, sharing route, next step.
- Limits per call: 4 questions at most, 2 to 4 options each. "Other" free-form input is added automatically, do not list it. A question with more than 4 candidates (components) is split into two questions or grouped (`multiSelect: true` when choices are not exclusive).
- Recommendation: put the recommended option first and end its label with "(Recommended)". The description of each option states the consequence in one line. The recommendation is justified by what the user already said or by the rules below.
- Options are directly usable values (`./my-plugin`, `team marketplace`, `omit version`), not vague descriptions.
- Several possible readings of a request: one question, one option per reading, the most likely first.
- Free text goes in the message body, not in options: name, description, author, `userConfig` keys and titles.
- One series only: a single message plus a single `AskUserQuestion` call. If more than 4 closed questions remain, keep the ones that change the output and apply the recommended default to the others, announced in the plan.
- A question whose answer is already known (stated by the user, visible in the project) is not asked again.
- If `AskUserQuestion` is not available: the same questions as a numbered list in the message, with the recommended choice marked "(recommended)".

## Sources

- Official pages, with the `.md` suffix (required for the fetch tool): https://code.claude.com/docs/en/plugins/create.md and https://code.claude.com/docs/en/plugins/manifest-reference.md.
- Read a page only when the answer depends on it and the user's rules allow the fetch. Otherwise say that the point is not verified.
- Components: skills and subagents with the build-skills-and-subagents skill, hooks with the build-hooks skill, if installed. Otherwise follow the official pages.

## Workflow

Debugging an existing plugin: run section 4 on it, start at section 8, then sections 3 to 5 and 7.

### 1. Scope

- Stay with standalone configuration (`.claude/`, `~/.claude/`) as long as it serves one project or one person. Make a plugin to share with a team, install in several projects or publish versions.
- In a plugin, skills and agents are prefixed (`/my-plugin:hello`). Hooks are not.

Ask everything in one message:

- Free text: name (kebab-case), description, author, `userConfig` values to request at activation, including secrets.
- `AskUserQuestion`: components wanted (skills, agents, hooks, MCP or LSP servers, output styles, monitors, `bin/`), starting point (nothing, or `.claude/` to convert), distribution (a few people, team marketplace, Anthropic directory), version pinning (see section 3).

### 2. Plan

Announce the target tree, the manifest, the planned validation, then the sharing steps (section 6) of the distribution chosen at scoping. Validation through `AskUserQuestion` (options: validate, modify, cancel; validate recommended) if scoping left open choices or the user's rules require plan approval, otherwise proceed.

### 3. Produce

Layout (everything at the plugin root, except the manifest):

- `.claude-plugin/`: `plugin.json` (optional) and the icon, no component.
- `skills/<n>/SKILL.md`, `agents/*.md`, `hooks/hooks.json`, `.mcp.json`, `.lsp.json`, `output-styles/`, `workflows/`, `themes/`, `monitors/monitors.json`, `bin/`, `settings.json`.
- A component placed in `.claude-plugin/` does not load. A `CLAUDE.md` at the root is not loaded (put it in a skill). `bin/` is not installed on claude.ai or Cowork.

Minimal manifest:

```json
{
  "name": "my-plugin",
  "description": "What the plugin provides",
  "author": { "name": "Author Name" }
}
```

- `name` is the only required field: kebab-case, no space, `@` or `:`. Reserved prefixes are refused: `claude-`, `anthropic-`, `anthropics-`, `cc-plugin-`, and the names `claude`, `anthropic`, `claude-code`, `claude-mods`.
- `version`: setting it keeps users on that version until it changes. Omitted, users follow the commits. Default: omit it while the plugin is in development or used by its author, set it for a team or public release. Once set, increment it at every release, otherwise nobody receives the changes. Never set it in both `plugin.json` and the marketplace entry: `plugin.json` wins without a warning.
- Unknown top-level key: removed with a warning. Unknown key in `userConfig`, `channels`, `lspServers` or `monitors`: error, the plugin does not load.

Component paths:

- Relative to the root, start with `./`, exist, stay inside the root (no `..`).
- Replace the default: `commands`, `agents`, `outputStyles`, `workflows`, `experimental.themes`, `experimental.monitors` (keep the default by listing it). Added to the default: `skills`. Merged with the default file: `hooks`, `mcpServers`, `lspServers`.
- `agents`: `.md` files. `skills`: directories. A hooks file wraps the event map in a `"hooks"` key.

`userConfig`:

- Per option: `type` (`string`, `number`, `boolean`, `directory`, `file`), `title`, `description` required. `sensitive: true` masks the input and uses secure storage.
- Reference: `user_config.KEY`, in braces after a `$` (MCP, LSP, hook `args` in exec form, non-sensitive skill and agent content) or `CLAUDE_PLUGIN_OPTION_<KEY>` in the hook environment. Forbidden in shell-form hooks, monitors and `headersHelper`.
- The dialog does not appear with `--plugin-dir`: `/plugin configure <plugin>`.

Variables, written in braces after a `$`: `CLAUDE_PLUGIN_ROOT` (changes on every update: no state inside), `CLAUDE_PLUGIN_DATA` (persistent), and `CLAUDE_PROJECT_DIR` (the user's project; never an absolute path). Absent from Claude's Bash commands. Hooks: exec form with `args`.

Conversion from `.claude/`: read `references/conversion.md` and follow it. Copying `commands`, `agents` and `skills` is not enough: hooks, scripts, references, rules and MCP servers also have to be converted or announced as not converted.

### 4. Verify

1. `claude plugin validate ./my-plugin`. Compare its `Provides` list with the plan: a misplaced component is missing from it, without any error. In CI, `--strict` fails on warnings, and a missing `version` is one: use it only for a plugin that sets `version`.
2. `node "${CLAUDE_SKILL_DIR}/scripts/check-plugin.mjs" ./my-plugin`: what `validate` accepts and should not, such as a hook script that does not exist, a leftover path, a `user_config` reference in a shell-form hook, a private file. Fix every `error`, decide on every `review`. If this path still starts with a `$` variable (Cursor does not replace it), use the folder of this SKILL.md instead. Without Node, make these checks by hand and say so.
3. `claude --plugin-dir ./my-plugin` (the root of a plugin, not of a marketplace), then `/my-plugin:skill`.
4. After a change: `/reload-plugins`.
5. `/plugin`: Installed tab (components found), Errors tab. `claude plugin list`. MCP server: `/mcp`.

Steps 3 and 4, `/plugin` and `/mcp` are typed by the user: give the commands, and report them as not done until the user answers.

### 5. Test with the user

- Have each shipped component invoked and each hook triggered.
- If the plugin has eval cases (`evals/`), have the user run `claude plugin eval ./my-plugin` in a terminal to measure its effect on Claude: the first run asks for trust.

### 6. Share

Three routes: a few people (folder or `.zip`), team marketplace, Anthropic directory. Follow the one chosen at scoping, or offer them through `AskUserQuestion` if none was. Read `references/sharing.md` before sharing by any route: it starts with a check for secrets and a confirmation.

### 7. Wrap-up

End with: tree created, validation and loading commands, steps not done yet (sharing included), remaining uncertainties. For the single next step, use `AskUserQuestion` with the possible follow-ups as options (for example share it, run `claude plugin eval`, nothing more), recommended one first.

### 8. Troubleshooting

Frequent causes: components in `.claude-plugin/`, `skills` pointing to a file, path without `./` or outside the root, replacement key that hides the default folder (warning `Default <folder>/ folder is ignored`), missing `"hooks"` wrapper, `--plugin-dir` pointed at a marketplace root, reserved name, `<component> path not found` in the Errors tab.

## Limits

The rule on `version` and the marketplace format come from the official marketplace documentation. Its full precedence table was not consulted.
