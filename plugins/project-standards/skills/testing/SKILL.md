---
name: testing
description: The owner's testing strategy for any language - one full gate, 90% coverage, invented fixtures, regression tests, conformance kits, golden and parity tests, evaluations, and Git hooks. Use whenever writing or reviewing tests, deciding what to test, fixing a bug, setting up a test runner, coverage, pre-commit or pre-push hooks, or before calling any change done.
argument-hint: "<the file, bug, or behavior to test>"
---

# Testing

## One gate

`just check` (or `npm run check`) runs everything CI requires, with the same
flags. Only checks that need GitHub or the network, such as CodeQL, secret
scanning, and the decision record validator, may run in CI alone. Project-specific checks go at the end. A local gate weaker than CI is
worse than none, because it says yes to code that CI refuses.

Run it before calling anything done, and report the actual result. Never claim a
gate you did not run, and never weaken a test or a rule to make one pass.

For a small change in a repository with no gate, test the change and report what
you ran. Mention the missing gate; do not build one unasked.

## Coverage

At least 90% in every language, and the gate fails below it. Measure lines,
branches, functions, and statements where the tool can. Coverage shows what was
never run; it does not show that the tests are good, so do not write empty tests
to reach it. Exclude only generated code and thin entry points, by name.

## What to test

- **Public behavior through the public interface**, as a user would see it.
  Name each test as a sentence: "a removed record is refused".
- **Every bug gets a test that fails on the old code.** Watch it fail first.
- Failure paths as well as success, with the message and the exit code.
- Properties, where there is an invariant: round trips, ordering, idempotence.
- **The gates themselves.** Feed each checking script something broken, and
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
| Search, ranking, or model quality | Set targets first. Tune on one split and report on another. Keep a fast fixed evaluation in the gate and run the full one by hand |

## Git hooks

Copy [assets/githooks/](assets/githooks/) to `.githooks/` and add a `hooks`
recipe that runs `git config core.hooksPath .githooks`. Quick checks run at
commit, the full gate at push and at merge. No hook manager to install.

This setting replaces a global hooks folder for the repository. If `git config
--global core.hooksPath` prints one, tell the owner before turning these on. Each
template runs the global hook of its own name first; a global hook of any other
name, such as `commit-msg`, needs a file here too.
