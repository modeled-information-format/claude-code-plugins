# project-reviews

Reviews that take time or read your session logs, as Claude Code skills, kept apart so that you can turn them off.
It works without [project-standards](../project-standards/README.md) and
[project-process](../project-process/README.md).

## Install

```bash
claude plugin marketplace add modeled-information-format/claude-code-plugins
claude plugin install project-reviews@modeled-information-format
```

To turn it off for one project, add this to the project's `.claude/settings.local.json`:

```json
{ "enabledPlugins": { "project-reviews@modeled-information-format": false } }
```

## Use

| Area | Skills |
|---|---|
| Reviews | `health-review`, `session-review` |

`health-review` can use much of your plan, so it starts when you have asked for it or told the agent to continue.
Otherwise the agent suggests it once.

## Find what keeps going wrong

Type `/project-reviews:session-review`. A script counts the problems that repeat
across your Claude Code sessions: broken lint rules, failing hooks, and questions asked in
text. You choose one, agree the fix, and later see whether it helped. The counts stay on
your computer, in `~/.local/state/session-review`, and hold no message text.

After your first scan, a hook repeats it daily in the background and tells you once about
each new problem. To turn the hook off, set `PROJECT_STANDARDS_REVIEW=off`.

## Develop

```bash
node --test tests/*.test.mjs      # some tests read ../project-process
claude plugin validate .
claude plugin eval .              # real, billed model runs
```

MIT license.
