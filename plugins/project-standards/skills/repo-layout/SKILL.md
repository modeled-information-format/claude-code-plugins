---
name: repo-layout
description: The owner's repository layout - root files, top-level folders per project type, and how AGENTS.md and CLAUDE.md relate. Use when creating a repository or a folder in one, deciding where a file belongs, writing or fixing AGENTS.md, CLAUDE.md, README.md, LICENSE, SECURITY.md, or .gitignore, choosing a license, or reorganizing a project, even when the user only asks "where should this go".
argument-hint: "<the file or folder to place, or the repository to lay out>"
---

# Repository layout

## Root files

| File | Rule |
|---|---|
| `README.md` | What it does, what works and what does not yet, how to use it, development commands, documentation link, license last |
| `LICENSE` | MIT |
| `SECURITY.md` | From [the template](assets/SECURITY.md) |
| `CHANGELOG.md` | Keep a Changelog, `[Unreleased]` on top; see `documentation` |
| `AGENTS.md` | Every rule an agent needs, from [the template](assets/AGENTS.md) |
| `CLAUDE.md` | A short file that imports `@AGENTS.md` |
| `justfile` or `package.json` | One task runner, with one command that runs the full gate |
| Lockfiles | Committed, for applications and libraries alike |
| `.gitignore` | Build output, caches, environment files, and editor files |
| `.githooks/` | Local checks; see `testing` |
| `.github/` | Workflows and Dependabot; see `ci-security` |

`CLAUDE.md` in full:

```markdown
# CLAUDE.md

The rules for this repository are in `AGENTS.md`, so every agent reads the same
text. Change that file, not this one.

@AGENTS.md
```

Two files with separate rules drift: one older repository ended up stating two
different tool counts. If a repository has both, merge them into `AGENTS.md`.

## Folders by project type

| Type | Folders |
|---|---|
| Rust workspace | `crates/<project>-<role>/`, `docs/`, `fixtures/`, `scripts/` when needed |
| TypeScript app or plugin | `src/`, `tests/`, `docs/`, `scripts/`, `schemas/` when needed |
| Python tool | `src/<package>/` or a flat tool folder, `tests/`, `docs/` |
| Claude Code plugin | `.claude-plugin/`, `skills/`, `hooks/`, `evals/`, `docs/`, `tests/`; see `claude-plugins` |
| Any | `docs/` as described in `documentation`, with `docs/decisions/` and `docs/specs/` beside the four modes |

The three type-specific skills hold the files that belong to each language.

## Rules

- **Commit product content only.** Plans in progress, findings, spike reports,
  and working notes stay out. Accepted specs under `docs/specs/` are product
  content. Ask before adding a new kind of non-code document.
- **Put only invented data in `fixtures/`.** See `data-handling`.
- **Generate, ignore, and never hand-edit build output.** When output must be
  committed, such as a bundled plugin script, CI compares it with a fresh build.
- **Vendor outside files with a lock file** that records the source and its
  commit or SHA-256, and fail when they do not match.
- **Never hard-code a path outside the repository.** Take it from an argument
  or an environment variable.
- **Link, do not copy.** Give each fact one home.
- **If the repository came from a template, keep its answers file** (such as
  `.copier-answers.yml`), so later template fixes can be pulled in, and replace
  the template's sample content. Samples left in place have shipped.
