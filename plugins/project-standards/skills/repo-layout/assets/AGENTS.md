# AGENTS.md

Guidance for coding agents in this repository.

## What this is

`<project>`: <one sentence on what it does and for whom>. Read `README.md`, then
`docs/README.md`.

## Layout

| Path | Holds |
|---|---|
| `<folder>` | <what belongs there> |

## Rules

- **<Lead in two or three words.>** <The rule, and why when it is not obvious.>
- **Interfaces first.** A schema, trait, tool, or option is in the design or
  reference page before it is in code.
- **Never commit to `main`.** Branch, verify, then open a pull request.
- **No credentials** in the repository, configuration, fixtures, or output.
- **No real content in fixtures.** Everything under `fixtures/` is invented.

## Code navigation (LSP)

- For questions about code symbols, use the LSP tool where names are ambiguous. ToolSearch with "select:LSP" loads it. Check its first answer with a text search.
- Before using LSP, set the working directory to the root of the repository or worktree that holds the code.
- Use one LSP instance per repository or worktree. Never let one instance span repositories.
- To work in another repository, use a separate session or subagent rooted there. If you cannot, say so and use text search.

## Gates

The checks run once, on the finished work, before it merges to `main`: `<just check>`, and the
tests of what changed. Nothing else is required. Report what you ran and the real result.

| Command | What it is |
|---|---|
| `<just check>` | Format, lint, and types |
| `<just gate>` | CI runs it on every pull request. No build, tests, or coverage |
| `<just release>` | Everything, with one build. The release workflow runs it |

## Documentation

Diátaxis under `docs/`. Decisions are Structured MADR records under
`docs/adr/`. When behavior changes, its page changes in the same commit.
