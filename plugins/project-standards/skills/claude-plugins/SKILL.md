---
name: claude-plugins
description: The owner's standard for authoring Claude Code plugins, skills, hooks, and marketplaces - folder layout, manifest fields, SKILL.md descriptions, when to use scripts, evals, validation, and versioning. Use whenever creating, changing, reviewing, or publishing a plugin, skill, hook, subagent, or marketplace entry, and when turning a repeated instruction into something reusable.
argument-hint: "<the plugin or skill to create or review>"
---

# Claude Code plugins

```text
<plugin>/
  .claude-plugin/plugin.json   name, version, description, author, license, repository, homepage, keywords
  README.md                    what it does, install, use; about 40 lines
  skills/<name>/SKILL.md       plus references/, assets/, scripts/ as needed
  hooks/hooks.json             only when something must always happen
  evals/<case>/                one folder per test case
  tests/                       tests for the scripts
```

`category` goes in the marketplace entry. Strict validation refuses it in
`plugin.json`.

## Skills

- Skills, not commands.
- `name` equals the folder. One `description` says what it does, then when to use
  it, with the words people really type, and when not to if it has a close
  neighbor. It is the only part always in context.
- Give every skill an `argument-hint`, which shows what to type after its name:
  `<...>` for what it needs, `[...]` for what is optional, and `|` between forms,
  as in `argument-hint: "<the task to accomplish> [--level 1|2|3]"`. Quote it,
  because brackets mean a list in YAML. When an argument does more than name the
  target, say in the body what it changes.
- Keep `SKILL.md` short, around 150 lines. Move what only some tasks need into
  `references/`, and say when to read each file.
- Give the reason for a rule. A model that knows why can handle the case you did
  not foresee.
- Put files meant for copying in `assets/`, and test that they work.
- One job should load one or two skills. An earlier plugin was dropped because a
  single result took a chain of five.

## Scripts and hooks

- **Deterministic work goes in a script; judgment stays with the model.**
- Node `.mjs` with no dependencies, because nothing installs packages when a hook
  runs. Find files through `${CLAUDE_PLUGIN_ROOT}`.
- A hook either enforces and fails closed, or advises and never blocks. Say which
  in its first comment. Set a timeout.
- Never put npm `overrides` in a plugin's root `package.json`: Claude Code then
  skips installing its packages. Keep tools that need them in their own folder.
- Bundle an MCP server to one file, and commit it together with the source it is built from. The
  `release` level compares it with a fresh build. See `mcp-servers`.

## Evals

One folder per case with `prompt.md`, `case.yaml`, and `graders/`, the layout
`claude plugin eval` reads. Run each with and without the plugin. A check that
passes both ways shows nothing about the plugin.

## Validate and publish

- `claude plugin validate <plugin folder>`. Validating only the marketplace root
  does not read the plugin's skills, and passes even when its folder is missing.
- Install it from a clean configuration before release. A plugin that worked for
  its author has failed on every fresh install.
- Skills also run in other tools, where hooks and `CLAUDE_PLUGIN_ROOT` may not
  exist. Keep a skill useful without them, and list the plugin in every catalog
  the marketplace keeps, under the name in its manifest.
- Keep the version the same everywhere it is written.
- Pin an outside plugin in a marketplace to a full commit SHA. **A plugin stored
  inside the marketplace repository can be installed by anyone as soon as its entry
  reaches the default branch**, so hold the entry until the owner approves the release.
