# project-process

How one owner's work proceeds, as Claude Code skills: Git and pull requests, planning, releases, and the care of
a project's documents. The standards for the code itself are in
[project-standards](../project-standards/README.md). Each plugin works without the other.

## Install

```bash
claude plugin marketplace add modeled-information-format/claude-code-plugins
claude plugin install project-process@modeled-information-format
```

To turn it off for one project, add this to the project's `.claude/settings.local.json`:

```json
{ "enabledPlugins": { "project-process@modeled-information-format": false } }
```

## Use

Ask for the work as usual, and Claude loads the skill that fits.

| Area | Skills |
|---|---|
| Ways of working | `git-workflow`, `stacked-prs`, `planning` |
| Delivery | `releases` |
| Documents | `project-docs` |

To write, check, or review documents, ask for that, such as "update the docs for this branch" or "audit the
documentation". `project-docs` writes MIF documents and runs in any assistant that supports skills. Its script
checks facts first, and also runs by itself:

```bash
node skills/project-docs/scripts/docs.mjs scan <repository>
```

## The question hook

When an agent ends its turn with a question for you in
text, the hook sends it back once, to ask through the question tool. Quoted text,
code, and tables do not count, and it stays quiet in CI and in scripted runs. To turn it off, set `PROJECT_STANDARDS_ASK=off` in
the `env` part of your Claude Code settings.

## Develop

```bash
node --test tests/*.test.mjs
claude plugin validate .
claude plugin eval .        # real, billed model runs
```

MIT license.
