---
name: python
description: The owner's Python standard - uv, ruff, mypy strict, pytest, standard library first, typed code, and script shape. Use whenever writing, reviewing, or setting up Python, including one-file scripts, fixture generators, and data tools, or editing pyproject.toml, requirements files, or ruff, mypy, or pytest settings.
argument-hint: "<the file or task>"
---

# Python

Typed, linted, and tested applies to every Python file, single scripts included,
because defects have hidden in untyped helpers. The project files below are for a
new project. When asked for a change in a repository that lacks them, write the
change to this standard and test it, then say in one line what is missing. Do not
add scaffolding nobody asked for.

## Set up

Copy [assets/pyproject.toml](assets/pyproject.toml) and
[assets/justfile](assets/justfile). `just check` runs ruff format and lint,
mypy, and the workflow and script checks. `just release` adds pytest with coverage. See `testing`.

- uv with a committed `uv.lock`. Python 3.11 or later as the floor; test the
  floor and the current release in the `release` level: `coverage` names the current one, and `test-floor` the floor. Without `--python`, uv may pick an older one. Do not raise the floor of an existing script by
  accident: `tomllib` needs 3.11, so import it only once there is a settings file
  to read, and say what is needed if it is missing. Do not claim a version that no level runs.
- Where CI cannot use uv: `pip install --require-hashes -r requirements.txt`.
- **Standard library first**, then PyYAML. Anything else needs a reason. No
  requests, click, or pydantic by habit.
- New code in an older project is strict; list exempt old files by name.

## Code

- Start a script with `#!/usr/bin/env python3` and a docstring that says what it
  does and shows how to run it.
- `from __future__ import annotations`, full annotations, `X | None`.
- `pathlib`, anchored on `Path(__file__).resolve().parent`. Pass
  `encoding="utf-8"` whenever you open text.
- `@dataclass(frozen=True)` for records. Constants and compiled patterns in
  capitals at the top.
- Catch named exceptions only, never bare `except` or `except Exception`.
- End with `def main() -> int` and `raise SystemExit(main())`.
- `snake_case.py` file names, so tests can import them.
- Results to standard output, problems to standard error.

## Behavior

- **Fail closed.** A missing tool or output you cannot interpret is an error,
  never a pass.
- Generators give the same bytes for the same input: sort, and derive choices
  from hashes, never from chance. Give each a `--check` mode that fails when
  the committed output is out of date.

## Tests

pytest in `tests/test_<module>.py`, named as sentences, with `tmp_path`. Give
every checking script a deliberately broken fixture that proves it fails. Never
write `pytest ... || echo`: a test step that cannot fail is not a test step.

In a repository with no `pyproject.toml`, use
`uv run --no-project --with pytest python -m pytest`, which can import the script.
