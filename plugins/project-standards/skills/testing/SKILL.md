---
name: testing
description: The owner's testing strategy for any language - three levels of checks (check, gate, release) with time limits, one build for each release, 90% coverage, invented fixtures, regression tests, conformance kits, golden and parity tests, evaluations, and Git hooks. Use whenever writing or reviewing tests, deciding what to test, fixing a bug, setting up a test runner, coverage, or Git hooks, when checks take too long, or before calling any change done.
argument-hint: "<the file, bug, or behavior to test>"
---

# Testing

## Three levels

**Development stays light. The heavy work belongs to the release cycle.** When everything
ran at every step, waiting took more time than the work.

| Level | When | Holds | Limit |
|---|---|---|---|
| `check` | Every commit, and after each batch of fixes | Format, lint, types, document and script lint | 2 minutes |
| `gate` | Once before a pull request or a stack is published, at the end of a phase, and in CI on every pull request | The steps of `check` that compile nothing, and licenses. **No build, documentation, tests, or coverage** | 5 minutes |
| `release` | In the release cycle only: on your computer before the release pull request is pushed, and in the release workflow before anything is attested | Everything: both levels above, all tests with coverage, the documentation build, the lowest supported version, conformance, every feature set, containers, several platforms, generated projects | None |

They are recipes in the `justfile`, or npm scripts: `just check`, `npm run gate`.

- **A check that breaks its level's limit** is made faster or moves up a level. Show the time
  of each step, so that a slow one is seen: `just --time gate`; in Node,
  the `steps.mjs` of the `typescript` skill does it.
- **Build the binary once in a release run.** One step builds it, and every later step uses
  that file: packaging, containers, the SBOM, scans, signing. A step that builds its own copy
  costs time, and checks something other than what ships. Only a build that has to differ,
  such as one instrumented for coverage or for another platform, is a build of its own.
- **Run the tests once in a release run**: the coverage step is the test run.
- `gate` is the same command on your computer and in CI. Only checks that need GitHub or the
  network, such as CodeQL, secret scanning, and the decision record validator, run in CI alone.
- **While you work, run the tests of what you changed**, by name. No level does it for you
  before the release, so say which you ran. If you changed a documentation site, or the source of a
  committed bundle, build that too: it goes live when the change merges. Never run `release` inside a loop of fixes.
- **After a failure, do not start again from the top.** Fix it, then run the failed step, every
  step whose input the fix touched, and those that had not run yet. If you cannot tell what a
  step reads, run it. Report which steps ran on which commit. The exception is `release`: one
  complete run on the commit to be released.
- Run one long level at a time on a computer, and keep the build folder between runs. A
  new folder, as for a generated project, compiles everything again.

Run `check` and the tests of what changed before calling a change done, and `gate` before calling a phase done. Report the
actual result and the level. Never claim one you did not run, and never weaken a test or a
rule to make one pass.

A project with a single command uses it at each point where these skills name a level. If it breaks
the limit for `check`, propose the split once, with the time of each step, and make it only on a yes.
For a small change in a repository with no checks, test the change, report what you ran, and
mention what is missing; do not build it unasked.

## Coverage

At least 90% in every language, and `release` fails below it. Measure lines,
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
| Search, ranking, or model quality | Set targets first. Tune on one split and report on another. Keep a fast fixed evaluation in `release`, and run the full one by hand before a release |

## Git hooks

Copy [assets/githooks/](assets/githooks/) to `.githooks/` and add a `hooks`
recipe that runs `git config core.hooksPath .githooks`. They run `check` at each commit and
merge. Nothing runs at push: CI runs `gate`. No hook manager to install.

This setting replaces a global hooks folder for the repository. If `git config
--global core.hooksPath` prints one, tell the owner before turning these on. Each
template runs the global hook of its own name first; a global hook of any other
name, such as `commit-msg` or `pre-push`, needs a file here too.
