# project-standards

One owner's standing decisions about how a project is built, as Claude Code
skills. They cover languages, layout, documentation, decision records, command
lines, configuration, errors, testing, security, releases, and ways of working,
so that each one comes up at the start of a project instead of late in it.

The preferences are opinionated and general, and the skills name no product or
organization, with one exception: `project-docs` writes MIF documents. Where the owner has a written style guide, the skills and the
audit follow it: the file names, folder names, and README opening here are that
guide's.

## Install

```bash
claude plugin marketplace add modeled-information-format/claude-code-plugins
claude plugin install project-standards@modeled-information-format
```

The marketplace's own README covers other tools. The skills are written for
Claude Code first.

## Use

Ask for the work as usual. Claude loads the skills that fit: writing Rust loads
`rust`, adding a flag loads `cli-design`. To start a project or check one:

- "Start a new Rust command-line tool called tidepool."
- "Audit this repository against my standards."

To call one yourself, type its name and an argument, such as
`/project-standards:project-start audit .`. Each skill shows a hint of what it
accepts. `health-review` can use much of your plan, so it starts when you have asked for
it or told the agent to continue. Otherwise the agent suggests it once.

| Area | Skills |
|---|---|
| Entry point and audit | `project-start` |
| Languages | `rust`, `typescript`, `python`, `shell` |
| Repository | `repo-layout`, `documentation`, `decision-records`, `planning` |
| Interfaces | `cli-design`, `config-and-folders`, `error-reporting`, `mcp-servers`, `observability`, `data-handling` |
| Documents | `project-docs` |
| Quality and delivery | `testing`, `ci-security`, `releases`, `git-workflow`, `stacked-prs`, `health-review`, `session-review` |
| Claude Code | `claude-plugins` |

To write, check, or review documents, ask for that, such as "update the docs
for this branch" or "audit the documentation". `project-docs` runs in any
assistant that supports skills. Its script checks facts first, and also runs
by itself:

```bash
node skills/project-docs/scripts/docs.mjs scan <repository>
```

The audit also runs by itself. It only reads files, and needs Git and Node 22 or
later:

```bash
node skills/project-start/scripts/audit.mjs <repository>
```

[Audit reference](skills/project-start/references/audit.md) lists the checks and
how to record an exception.

## Find what keeps going wrong

Type `/project-standards:session-review`. A script counts the problems that repeat
across your Claude Code sessions: broken lint rules, failing hooks, and questions asked in
text. You choose one, agree the fix, and later see whether it helped. The counts stay on
your computer, in `~/.local/state/session-review`, and hold no message text.

After your first scan, a hook repeats it daily in the background and tells you once about
each new problem. To turn the hook off, set `PROJECT_STANDARDS_REVIEW=off`.

## The question hook

When an agent ends its turn with a question for you in
text, the hook sends it back once, to ask through the question tool. Quoted text,
code, and tables do not count, and it stays quiet in CI and in scripted runs. To turn it off, set `PROJECT_STANDARDS_ASK=off` in
the `env` part of your Claude Code settings.

## Change a preference

[The decision log](skills/project-start/references/decisions.md) says which rules
the owner decided, which were derived from their repositories, and which fill a
gap. Edit the log and the skill in the same commit. A project's own `AGENTS.md`
always wins over these skills.

## Develop

```bash
node --test tests/*.test.mjs
claude plugin validate .
claude plugin eval .        # real, billed model runs
```

MIT license.
