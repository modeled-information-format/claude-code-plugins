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

## Gates

`<just check>` runs everything CI requires. Run it before every commit and
report the real result.

| Command | Use |
|---|---|
| `<just check>` | Every gate |

## Documentation

Diátaxis under `docs/`. Decisions are Structured MADR records under
`docs/decisions/`. When behavior changes, its page changes in the same commit.
