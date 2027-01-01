---
name: repo-layout
description: The owner's repository layout - root files, top-level folders per project type, and how AGENTS.md and CLAUDE.md relate. Use when creating a repository or a folder in one, deciding where a file belongs, writing or fixing AGENTS.md, CLAUDE.md, README.md, LICENSE, SECURITY.md, or .gitignore, choosing a license, or reorganizing a project, even when the user only asks "where should this go".
argument-hint: "<the file or folder to place, or the repository to lay out>"
---

# Repository layout

## Root files

| File | Rule |
|---|---|
| `README.md` | Opens with the social preview image, the project name as the H1, and the badge row; then what it does, what works and what does not yet, how to use it, development commands, documentation link, license last. See `documentation` |
| `.github/social-preview.png` | The 1280 by 640 card the README opens with |
| `LICENSE` | MIT where the repository has none. An existing license is never changed |
| `CONTRIBUTING.md` | Present, at the root |
| `SECURITY.md` | From [the template](assets/SECURITY.md) |
| `CHANGELOG.md` | Keep a Changelog, `[Unreleased]` on top; see `documentation` |
| `.editorconfig` | The same in every repository of one owner: copied, never adjusted, from the canonical copy that the owner's style guide names. With no such copy, ask the owner before writing one |
| markdownlint configuration | At the root, under one of five names: `.markdownlint.json`, `.markdownlint.jsonc`, `.markdownlint.yaml`, `.markdownlint-cli2.jsonc`, or `.markdownlint-cli2.yaml`. Copied the same way |
| `AGENTS.md` | Every rule an agent needs, from [the template](assets/AGENTS.md) |
| `CLAUDE.md` | A short file that imports `@AGENTS.md` |
| `justfile` or `package.json` | One task runner, with the three levels of checks: `check`, `gate`, and `release`; see `testing` |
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

### The code navigation section

An agent often overlooks its language server (LSP) tool, because the tool has to be
loaded first. A rule in a file that every session reads is what reminds it.

When a repository holds code and its `AGENTS.md` has no section on LSP, offer to add
"Code navigation (LSP)" from [the template](assets/AGENTS.md).

- **Get the user's consent first.** Show the section and name the file it would go in, ask
  with the question tool, and change nothing before a yes. The same goes for creating a
  missing `AGENTS.md` in an existing repository, and for the user's own `~/.claude/CLAUDE.md`.
- A request to set up a new project already covers its `AGENTS.md`, this section
  included. Say in the report that the section is there.
- On a yes, add it word for word, on a branch like any other change.
- On a no, leave it, and do not ask again in that session. With nobody there to answer,
  report that it is missing, and add nothing.
- Leave a section that is already there as it is. Offer none where there is no code.

## Folders by project type

| Type | Folders |
|---|---|
| Rust workspace | `crates/<project>-<role>/`, `docs/`, `fixtures/`, `scripts/` when needed |
| TypeScript app or plugin | `src/`, `tests/`, `docs/`, `scripts/`, `schemas/` when needed |
| Python tool | `src/<package>/` or a flat tool folder, `tests/`, `docs/` |
| Claude Code plugin | `.claude-plugin/`, `skills/`, `hooks/`, `evals/`, `docs/`, `tests/`; see `claude-plugins` |
| Any | `docs/` as described in `documentation`, with `docs/adr/`, and `docs/specs/` or `docs/plans/`, beside the four modes |

The three type-specific skills hold the files that belong to each language.

## Rules

- **Commit product content only.** Plans in progress, findings, spike reports,
  and working notes stay out. Accepted specs under `docs/specs/`, and accepted
  plans under `docs/plans/`, are product content. Ask before adding a new kind of non-code document.
- **Put only invented data in `fixtures/`.** See `data-handling`.
- **Generate, ignore, and never hand-edit build output.** When output must be
  committed, such as a bundled plugin script, build it in the commit that changes
  its source, and let `release` compare it with a fresh build.
- **Vendor outside files with a lock file** that records the source and its
  commit or SHA-256, and fail when they do not match.
- **Never hard-code a path outside the repository.** Take it from an argument
  or an environment variable.
- **Link, do not copy.** Give each fact one home.
- **If the repository came from a template, keep its answers file** (such as
  `.copier-answers.yml`), so later template fixes can be pulled in, and replace
  the template's sample content. Samples left in place have shipped.
