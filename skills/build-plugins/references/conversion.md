# Conversion from `.claude/`

Work in a new `my-plugin/` folder. The project's own files are not modified before step 9.

1. Inventory: list the first level of `.claude/`, plus `.mcp.json` and `CLAUDE.md` at the project root. Give each entry a destination from the table, or "not converted" with the reason, and show the result in the plan.

| In the project | In the plugin |
| --- | --- |
| `commands/`, `agents/`, `skills/` | same folder |
| `hooks` object of `settings.json` | `hooks/hooks.json`, under a `"hooks"` key |
| scripts in `.claude/hooks/` or `.claude/scripts/` | `scripts/` |
| `references/`, `docs/`, templates read by the skills | same folder |
| `.mcp.json` | `.mcp.json`, each secret replaced with `${user_config.KEY}` |
| `rules/`, `CLAUDE.md` | no known equivalent, see step 5 |
| other keys of `settings.json` (permissions, env) | not converted: tell the user what to set in each project |
| `settings.local.json`, `.env*`, `secrets/` | never copied, never opened |

2. Create `.claude-plugin/plugin.json`, then copy the listed entries one by one. No `cp -r .claude`.
3. Rewrite the paths in skills, agents, commands and hooks:
   - `.claude/scripts/x`, `.claude/hooks/x` and `${CLAUDE_PROJECT_DIR}/.claude/hooks/x` become `${CLAUDE_PLUGIN_ROOT}/scripts/x`;
   - `@references/x` and `.claude/references/x` become `${CLAUDE_PLUGIN_ROOT}/references/x`;
   - `${CLAUDE_SKILL_DIR}/../../scripts/x` still works, leave it;
   - the variable is replaced in skills, commands, agents and hooks. Inside a reference file it is not: write a path relative to that file.
4. Rename the calls between skills: `/other-skill` becomes `/my-plugin:other-skill`.
5. Rules that must always apply: ask with `AskUserQuestion` between `one skill per theme` (loaded only when it triggers), `short CLAUDE.md in each project` (always loaded, copied by hand), `SessionStart hook` (close to permanent, to test first).
6. Check: run the `check-plugin.mjs` command of SKILL.md, section 4, on `my-plugin` with `--source .` added. Fix every `error`, decide on every `review`, run it again until no error is left.
7. Test (SKILL.md, section 4). Until step 9, a hook present in both places runs twice: expected.
8. If a distribution was chosen at scoping, share the plugin (SKILL.md, section 6), or list this step as not done.
9. Ask with `AskUserQuestion` before touching the originals: `keep` or `move to .claude-backup/`. Once they are moved, the project loses these hooks, skills and agents unless the plugin is installed (`--plugin-dir` lasts one session). Recommend `keep` as long as `claude plugin list` does not show the plugin, the move after that, and state this consequence in the option. To move: copy `settings.json` to the backup first, then remove only its `hooks` key, and move only the files that were converted. Never delete them. Rules and other entries that were not converted stay in place.
