# extension-builder

[![License: MIT](https://img.shields.io/github/license/TiercelinQ/extension-builder)](LICENSE)
[![Claude Code plugin](https://img.shields.io/badge/Claude_Code-plugin-D97757)](https://code.claude.com/docs/en/plugins/create)
![Plugin version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FTiercelinQ%2Fextension-builder%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version&color=blue)
![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-339933)

Guided workflows to create, audit and package Claude Code skills, subagents, hooks and plugins. Each skill asks its questions first, shows a plan, then produces and checks the files.

## Requirements

- Claude Code or Cursor
- Node.js 20 or later, for the audit script, the plugin check and the hook

## Install in Claude Code

```
claude plugin marketplace add TiercelinQ/extension-builder
claude plugin install extension-builder@extension-builder
```

### Update

If the plugin is already installed, run both commands in this order, then start a new session:

```
claude plugin marketplace update extension-builder
claude plugin update extension-builder@extension-builder
```

The first command refreshes the list of versions, the second one installs the new version. To see your version, run `claude plugin list`. The badge at the top of this page shows the latest one.

## Install in Cursor

- Teams and Enterprise plans: import this repository as a team marketplace, then install the plugin from **Customize**.
- Any plan: clone this repository into `~/.cursor/plugins/local/extension-builder`, then run **Developer: Reload Window**. To update, run `git pull` in that folder, then **Developer: Reload Window** again.

The plugin has the same content in both tools, and it helps build extensions for Claude Code. In Cursor, call a skill without the prefix (`/build-hooks`). The Cursor files follow the official documentation and have not been tested in the application yet.

## Contents

| Component | Use |
| --- | --- |
| `/extension-builder:build-skills-and-subagents` | Create, change or debug a skill or a subagent |
| `/extension-builder:build-hooks` | Create, change or debug a hook |
| `/extension-builder:build-plugins` | Create, check, convert or share a plugin |
| `/extension-builder:audit-skills` | Audit a skill or subagent, with scores and fixes to choose from |
| `skill-auditor` (subagent) | Run the audit in a separate context and return only the report |
| Hook after a file edit | When a `SKILL.md` changes, run the audit script and give the defects to the agent |

**Full guide**: [English](docs/guide.en.md) | [Français](docs/guide.fr.md)

The hook runs in every project where the plugin is enabled. It reads the edited skill, blocks nothing and sends nothing over the network.

The skills answer in the language of the user. Their descriptions contain French keywords, so requests in French trigger them too.

## License

MIT
