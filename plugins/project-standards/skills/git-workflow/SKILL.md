---
name: git-workflow
description: The owner's way of working with Git, pull requests, reviews, and approvals - branches, worktrees, Conventional Commits, signing, squash merges, watching CI, cleanup, and what needs an explicit yes. Use whenever branching, committing, opening or updating a pull request, responding to review, merging, cleaning up branches, delegating to another agent, or reporting work as done.
argument-hint: "[task or pull request number]"
---

# Git and ways of working

## Before changing anything

- Show the branch and `git status --short`. Uncommitted work belongs to someone.
- `git fetch`, then confirm the base exists upstream with `git ls-remote --heads
  origin <branch>`. A stale local reference gives no error. With no remote or no
  commits yet, say so and carry on.
- **Never commit to `main`**, even to fix a mistake made there.
- Use a worktree for isolated work, one branch each, outside the main clone. The branches
  of a stack share one.
  Never run something destructive or experimental in the main clone. Read all of
  a dry run's output before running it for real.

## Commits

- Conventional Commits: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`.
  A scope is optional. `feat!:` marks a breaking change.
- Say what changes for the user in plain words, not which files changed: "fix:
  let a valid file win when two share an id".
- Branches are `<type>/<purpose>`, with the issue number when there is one.
- Sign every commit. If signing fails, stop and say so; never turn it off.
- Look at the staged files before each commit. Never commit secrets, scratch
  files, or planning notes.
- Crediting Claude as co-author is fine.

## Pull requests

**Where parts of the work build on each other, plan the parts first and use `stacked-prs`**, before the
first commit. Steps 1 to 3 then come before the stack is published, and 4 to 8 hold for each part, except that
`stacked-prs` says how to update it, how to open its drafts, and when to mark them ready.

1. Update from `main`, then run `check` and the tests of what changed. The levels are in `testing`.
   CI runs no tests, so say which you ran. **A release pull request needs the full `release` level
   first**: see `releases`.
2. Fix every defect you know of in the work, small ones included, without asking.
   Do not push a bug and ask whether to fix it.
3. **Review every change before it is pushed**, however small. Commit, then run
   `/code-review low --include-nits --max-findings all` on the branch. Check each
   finding against the code, fix every one that is real, and run `check` and the tests of what changed again. After
   three or more important ones, repeat it. **Then run `gate`, once**, just before the push. A change that `health-review` covered has
   had this. A clean result means ready for a pull request, not ready to merge.
4. **If `health-review` has not covered the change, start it when the owner has asked for it
   or told you to continue.** If they have done neither, suggest it once before the pull
   request is opened, with one line on what it would cover.
5. Open it with `gh pr create --draft`, after checking that `gh` is signed in with the
   right account for that repository. Say what changes for the user, put breaking
   effects in bold, and list the levels you ran and their results. Add one line on the
   first review: "Low review before this pull request: N important and N minor defects
   found, all fixed."
6. **If the pull request is open and had no `health-review`, suggest `/code-review medium`
   on it**, and run it on a yes. If a `health-review` reached its stopping point, the
   review is finished: suggest no other, and do not count the last round's fixes as a
   reason for one. The one exception is program code or workflows it did not cover:
   suggest `medium` for those files only.
7. Fix every finding. If a review found three or more important defects, review the fixes
   with `low`, those commits only. If it found fewer, fix them, run `check` and the tests of what changed, and stop: CI runs `gate`, which has no tests.
   Resolve every conversation: a pushed fix does not resolve one by itself.
8. Watch CI yourself in the background and carry on when it ends. Do not ask the
   owner to report it. Mark the pull request ready once CI is done and the owner has
   had the review they chose.

Green checks and a finished review are separate facts. Look up the current state
each time before reporting it. Wait only for reviewers that are actually set up.

Squash merge, for the parts of a stack too: they are merged once, together. Once the merge is
confirmed, remove the branch and the worktree. The worktree of a stack stays until every part
is merged. If you cannot confirm it, ask before removing anything.

## What needs an explicit yes

| Action | Note |
|---|---|
| Pushing a release tag, publishing, or deploying | See `releases` |
| Merging | For that pull request, or for the parts of a stack that the question names; it does not carry over to the next. Where a merge deploys a documentation site, say so in the question: the yes covers that deploy |
| Opening a pull request nobody asked for, or changing an approved one | |
| Creating a repository, or changing its settings or remotes | |
| Making a private project public | |
| Reversing a recorded decision | |
| Deleting work that cannot be recovered | |

## Reporting

- Lead with the consequence or the decision needed. If an approach closes or
  replaces existing work, say which, before doing it.
- Report what happened, failures and skipped steps included.
- Check a reviewer's or helper's claim against the code before acting on it.
- A review is only as good as its scope: when several documents change together,
  check them against each other.

## Helpers and searches

Tell every helper what it may read and change. Keep all searches inside the
project: one that starts at `/` or the home folder walks into network drives and
private folders.
