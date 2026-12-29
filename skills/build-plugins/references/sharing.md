# Sharing a plugin

## Before any share

1. Run the `check-plugin.mjs` command of SKILL.md, section 4, on the plugin. No share while a `SHIP-*` or `LINK-*` finding is open. Never print the value of a secret, give its file and line. A secret already committed or sent must be revoked, not only removed.
2. Show the list of the files that will be shared and ask for confirmation with `AskUserQuestion`. A published file can be copied by others: removing it later is not enough.

## A few people

Give the folder or a `.zip` made from that list, not from the working folder. They load it with `claude --plugin-dir ./my-plugin`.

## Team marketplace

A git repository with `.claude-plugin/marketplace.json`:

```json
{
  "name": "team-plugins",
  "description": "Plugins of the team",
  "owner": { "name": "Team name" },
  "plugins": [
    {
      "name": "my-plugin",
      "source": "./plugins/my-plugin",
      "description": "Text shown when users browse the marketplace"
    }
  ]
}
```

- The entry's `name` is the `name` of `plugin.json`, otherwise the installation fails.
- A relative `source` works only if the marketplace is added through git or a local folder, not through the URL of the JSON file.
- Plugin in its own repository: `"source": { "source": "url", "url": "https://.../my-plugin.git", "ref": "v1.0.0" }`.
- With a `plugin.json`, do not declare components in the entry with `strict: false`: conflict, the plugin does not load.

Test as a user, then push:

1. `claude plugin validate ./team-plugins`
2. `claude plugin marketplace add ./team-plugins`, then `claude plugin install my-plugin@team-plugins`
3. For the team: `claude plugin marketplace add <git URL>` (`#v1.0.0` at the end pins a tag), then the same install command.

To release: increment `version` in `plugin.json` only, then tag.

## Anthropic directory

Check with `claude plugin validate <plugin> --profile directory`. Required: a `README.md` of at least 40 words (what it does, how to use it, setup) and a `LICENSE` file or `license` in `plugin.json`. Expected: a square PNG icon, 512 to 2048 px, under 2 MB, at `.claude-plugin/icon.png`. Fields in `plugin.json` only: `icon`, `documentationUrl`, `supportUrl`, `privacyPolicyUrl`, `termsOfServiceUrl`. The directory also runs a safety scan and a policy review that this command does not.
