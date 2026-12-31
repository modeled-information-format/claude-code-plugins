---
name: testing
description: The owner's testing strategy for any language - three levels of checks (check, gate, release) with time limits, 90% coverage, invented fixtures, regression tests, conformance kits, golden and parity tests, evaluations, and Git hooks. Use whenever writing or reviewing tests, deciding what to test, fixing a bug, setting up a test runner, coverage, or Git hooks, when checks take too long, or before calling any change done.
argument-hint: "<the file, bug, or behavior to test>"
---

# Testing

## Three levels

Checks grow with the proof behind the code. **The longest run least often, last, and only
on code that has passed the levels below.** When everything ran at every step, waiting
took more time than the work.

| Level | When | Holds | Limit |
|---|---|---|---|
| `check` | Every commit, and after each batch of fixes | Format, lint, types, tests, document and script lint | 2 minutes |
| `gate` | The end of a phase, once before a pull request or a stack is published, and in CI on every pull request | `check`, and coverage, the lowest supported version, licenses, the documentation build, conformance, every feature set | 15 minutes |
| `release` | Before a release, and at no other time | `gate`, and what is slow: containers, several platforms, generated projects | None |

They are recipes in the `justfile`, or npm scripts: `just check`, `npm run gate`.

- **A check that breaks its level's limit** is made faster or moves up a level. Show the time
  of each step, so that a slow one is seen: `just --time gate`; in Node,
  the `steps.mjs` of the `typescript` skill does it.
- **`gate` holds everything CI requires**, with the same flags. Only checks that need GitHub
  or the network, such as CodeQL, secret scanning, and the decision record validator, may run
  in CI alone. A local gate weaker than CI says yes to code that CI refuses.
- **Never run `gate` or `release` inside a loop of fixes.** Run `check`, and the tests of what changed.
- **After a failure, do not start again from the top.** Fix it, then run the failed step, every
  step whose input the fix touched, and those that had not run yet. If you cannot tell what a
  step reads, run it. Report which steps ran on which commit. The exception is `release`: one
  complete run on the commit to be released.
- Run one long level at a time on a computer, and keep the build folder between runs. A
  new folder, as for a generated project, compiles everything again.

Run `check` before calling a change done, and `gate` before calling a phase done. Report the
actual result and the level. Never claim one you did not run, and never weaken a test or a
rule to make one pass.

A project with a single command uses it at each point where these skills name a level. If it breaks
the limit for `check`, propose the split once, with the time of each step, and make it only on a yes.
For a small change in a repository with no checks, test the change, report what you ran, and
mention what is missing; do not build it unasked.

## Coverage

At least 90% in every language, and `gate` fails below it. Measure lines,
branches, functions, and statements where the tool can. Coverage shows what was
never run; it does not show that the tests are good, so do not write empty tests
to reach it. Exclude only generated code and thin entry points, by name.

## What to test

- **Public behavior through the public interface**, as a user would see it.
  Name each test as a sentence: "a removed record is refused".
- **Every bug gets a test that fails on the old code.** Watch it fail first.
- Failure paths as well as success, with the message and the exit code.
- Properties, where there is an invariant: round trips, ordering, idempotence.
- **The checks themselves.** Feed each checking script something broken, and
  assert that it complains.

## Fixtures and the outside world

- Invented data only (see `data-handling`).
- Never call a real service. Put it behind an interface and use a stand-in. Fail
  on any network call that is not mocked.
- Keep live checks in a separate command that CI does not require. They matter:
  a mock once hid a missing required parameter.
- Isolate tests from the settings of whoever runs them: point the XDG variables
  at a temporary folder.
- **A missing tool fails the test.** Allow skipping only through a named variable
  that CI never sets.

## Larger patterns

| Situation | Do |
|---|---|
| Several implementations of one interface | Write one conformance kit and run each through it |
| A port, or a second engine | Compare with the original's output. List each known difference with its reason. Fail on one that is not listed, and on one that no longer happens |
| Whole-file output | Compare byte for byte with a committed expected file, rewritten only by an explicit switch |
| Search, ranking, or model quality | Set targets first. Tune on one split and report on another. Keep a fast fixed evaluation in `gate`, and run the full one by hand before a release |

## Git hooks

Copy [assets/githooks/](assets/githooks/) to `.githooks/` and add a `hooks`
recipe that runs `git config core.hooksPath .githooks`. They run `check` at each commit and
merge. Nothing runs at push: CI runs `gate`. No hook manager to install.

This setting replaces a global hooks folder for the repository. If `git config
--global core.hooksPath` prints one, tell the owner before turning these on. Each
template runs the global hook of its own name first; a global hook of any other
name, such as `commit-msg` or `pre-push`, needs a file here too.
