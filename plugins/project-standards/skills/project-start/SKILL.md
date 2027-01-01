---
name: project-start
description: Start a project to the owner's standards, or check an existing repository against them. Use at the beginning of any new repository, service, library, command-line tool, plugin, or site, before the first file is written, and whenever the user asks to scaffold, bootstrap, set up, standardize, audit, or align a repository, asks "what am I missing", or asks what their preferences or conventions are, even if they name only one concern such as linting. Holds the short list of every standing decision, says which other project-standards skill covers each area, and runs the read-only audit.
argument-hint: "new <what to build> | audit [path]"
---

# Start or audit a project

The owner has settled these choices once so that nobody has to remember them
one at a time, late in a project, when each is expensive to retrofit. Raise all
of them at the start. Ask only about what the standards leave open.

A project's own written instructions (`AGENTS.md`, an accepted decision record,
what the user says now) win over these skills. When one differs, follow it and
say so in one line.

Called with `new` and a description, start that project. Called with `audit`, with
or without a path, audit that repository or the current one. With neither, go by
what the user asked: in a repository with code, audit; in an empty one, start.

## Starting something new

1. Find out what is being built, who runs it, and whether it will be public.
   Ask only what you cannot tell from the request.
2. If the owner has a repository template, start from it: instantiate it and
   keep its answers file. Its CI and release wiring take the place of the
   templates in `ci-security` and `releases`, which are for a repository that
   stands alone. Go on with what the template leaves open.
3. Read the card below and load the skills for the parts this project has. A
   Rust command-line tool needs `rust`, `cli-design`, `config-and-folders`, and
   `error-reporting`; a static site needs `documentation` and little else. Open
   `repo-layout`, `testing`, `ci-security`, and `documentation` when you reach that
   part, and `releases` only when there is something to release. Do not load
   skills for parts that do not exist.
4. Put the open choices to the owner in one round, recommendation first. Include
   the GitHub owner and repository name, which end up in permanent addresses. If
   they cannot answer, write `OWNER` and say where to replace it; never guess an
   account.
5. Look up current versions (language, runtime, actions, dependencies) when you
   write them down. Version numbers in these skills were right on the date
   beside them, or on 2026-12-16, and will age.
6. Create the core below, then run the audit. Fix what it finds, or record an
   exception with its reason.
7. End with the list of what you left for later and what would call for each.

### Core first

| From the first commit | Added when the project needs it |
|---|---|
| Root files, layout, and the `check` and `gate` commands | Release workflow, and the slow checks of `release`: before the first release |
| Lints, types, tests, and 90% coverage, which `release` enforces | A page for each error type: when there are too many for one page |
| CI with pinned actions, secret and dependency scanning, Dependabot | Tutorial and explanation pages: when there are users to teach |
| Exit codes, output format, folders, and error shape, which are costly to change later | Settings file: when there is a setting worth keeping |
| `docs/README.md` and one reference page | Scorecard and CodeQL: when the repository is public |
| A decision record for a choice that is costly to reverse | Documentation site, containers, telemetry: when asked for |

Do not build the right-hand column early, and do not leave it unsaid. A throwaway
script needs neither column: give it a header comment and error handling.

## Auditing a repository

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/project-start/scripts/audit.mjs" <repo> [--format pretty|json] [--only ID-PREFIX]
```

Where `CLAUDE_PLUGIN_ROOT` is not set, as in tools other than Claude Code, use the
`scripts/audit.mjs` beside this file.

It reads files only: it changes nothing and contacts nothing. It needs Node 22
or later and Git. Exit codes: 0 nothing required is missing, 1 findings, 2
usage, 4 the folder cannot be read, 70 internal error. Only a `required`
finding gives exit 1. A rule the owner's style guide does not state (`AGENTS.md`,
`CLAUDE.md`, the `check` command, `docs/README.md`, a record's form, a page's
`diataxis_type`) is `advice`: report it, and do not call the repository failing
for it. Each finding names the skill that explains the rule. [references/audit.md](references/audit.md) lists
every check and how to record an exception.

Its output names the gaps, so you need not load every skill it mentions; open one
when you must explain or fix its finding. Then read the repository for what the
audit cannot see: test quality, error wording, module boundaries, placeholder
pages that should go rather than be fixed, whether the documentation is true.

**In every review of a repository, also ask the questions in
[references/workload.md](references/workload.md)**, such as: does it build the binary more than it must?
Does it try to do too many things? Answer each from evidence, and report the answers with the findings.

Report in this order: checks that cannot fail, what exposes the project, then the
rest grouped by the file or change that fixes them. Keep it in proportion: for a
small or throwaway project, say which few are worth doing now, using the core
above as the guide. Change nothing in
an existing repository before the owner has seen the list.

## The card

| Area | Standing decision | Skill |
|---|---|---|
| Agent rules | `AGENTS.md` holds them; `CLAUDE.md` only imports it with `@AGENTS.md`. Where there is code, it has the "Code navigation (LSP)" section: if it is missing, offer it, and add it only with the user's consent | `repo-layout` |
| Root files | README, LICENSE (MIT where there is none), CONTRIBUTING, SECURITY, CHANGELOG, `.editorconfig`, markdownlint configuration, AGENTS, CLAUDE, one task runner | `repo-layout` |
| Language | Rust for engines, tools, and servers; TypeScript for web and host-app plugins; Python for data and content tools; bash only to glue commands | `rust`, `typescript`, `python`, `shell` |
| Checks | They run once, on the finished work, before it merges to `main`. Three levels are there as tools: `check`, `gate` in CI with no build, tests, or coverage, `release` with everything and one build, in the release workflow | `testing` |
| Coverage | 90% in every language, enforced | `testing` |
| Documentation | Diátaxis: `docs/{tutorials,how-to,reference,explanation}/`; the README opens with image, H1, and badges; pages change with the code | `documentation` |
| Care of documents | Written, checked, and reviewed as MIF documents in ISO 24495-1:2023 plain language; scripts check facts before anyone reads; new work is followed to the pages it affects | `project-docs` |
| Decisions | Structured MADR in `docs/adr/ADR-NNN-kebab-title.md`, full form, validated | `decision-records` |
| Plans | Requirements in EARS form, design, then phased tasks with gates, in `docs/specs/<topic>/` or `docs/plans/<topic>/` | `planning` |
| Command line | Verb subcommands, long flags, `--format pretty\|json`, published exit codes | `cli-design` |
| User files | XDG folders on every platform, macOS included | `config-and-folders` |
| Configuration | Command line, then project file (only if needed), then user TOML, then built-in; unknown keys are errors | `config-and-folders` |
| Errors | RFC 9457 problem details with a suggested fix | `error-reporting` |
| Logs | JSON Lines on standard error; telemetry off until switched on; never route alerts | `observability` |
| MCP servers | Local standard input/output, prefixed tool names, read-only by default | `mcp-servers` |
| Files and data | Atomic writes, same input gives same bytes, invented fixtures only, the data's creator decides on privacy | `data-handling` |
| CI | Actions pinned to full commit SHAs, least privilege, scanners, secret scanning | `ci-security` |
| Releases | The full checks pass in the workflow before anything is attested. A signed tag is the release: build once, attest, verify, publish; provenance, SBOM, and each gate's verdict attested; changelog entry required; immutable | `releases` |
| Git | Branch and pull request, Conventional Commits, signed, squash merge, no approval count | `git-workflow` |
| Dependent work | A stack of small pull requests, made with `gh stack`, checked before each risky step, and merged once with a squash for each part | `stacked-prs` |
| Finished product | A review at medium effort, repeated only while it finds important defects, up to an agreed bar, with proof of what was read; start it when the owner has asked for it or told you to continue, and otherwise suggest it once | `health-review` |
| Repeated problems | Counted from the session logs by a script; look for a rule to change or remove before one to add; the owner decides, and the count shows whether it helped | `session-review` |
| Claude Code plugins | Skills, not commands; dependency-free Node scripts | `claude-plugins` |

## Where a rule came from

[references/decisions.md](references/decisions.md) lists what the owner decided
outright and what was derived from their existing repositories. Treat a derived
rule as the default and an owner decision as settled. When the owner changes
one, update that file and the skill together.
