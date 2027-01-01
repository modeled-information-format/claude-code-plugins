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

Development stays light, and the heavy checks belong to the release cycle. Report the
level you ran and the real result. Never run `release` inside a loop of fixes.

| Command | Use |
|---|---|
| `<just check>` | Before every commit, and after each batch of fixes, with the tests of what changed |
| `<just gate>` | The end of a phase, and once before a pull request. CI runs it. No build, tests, or coverage |
| `<just release>` | Everything, with one build: before the release pull request is pushed. The release workflow runs it again |

## Documentation

Diátaxis under `docs/`. Decisions are Structured MADR records under
`docs/adr/`. When behavior changes, its page changes in the same commit.
