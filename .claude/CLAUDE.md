# Rules for working on this plugin

## Keep the guides up to date

After any change in `skills/`, `agents/`, `hooks/` or `scripts/`, in the same branch and without being asked:

1. Reread `docs/guide.en.md` and `docs/guide.fr.md` against the change. Correct what is no longer true: name, command, question, step, limit, message, example. Write the same content in both languages.
2. Component added, renamed or removed: also update the table of `README.md`.
3. Run `node tools/guide-check.mjs --update`. It records that both guides were reread: never run it before step 1, even when nothing had to change.

Write in the guides only what the files of the plugin say, or what was tested. The check runs on every pull request.

## Publish

- `main` is protected: one branch and one pull request per change.
- A change in `skills/`, `agents/`, `hooks/` or `scripts/` needs a new `version`, the same in `.claude-plugin/plugin.json` and `.cursor-plugin/plugin.json`. Otherwise installed copies do not receive it.
- The repository is public: no personal path, email or secret in a published file.
