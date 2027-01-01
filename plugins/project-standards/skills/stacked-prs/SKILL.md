---
name: stacked-prs
description: Split dependent work into a stack of small pull requests with GitHub's gh stack, from the first branch to one squash merge, without losing anyone's commits. Use whenever work has parts that build on each other, when the user says stack, stacked pull requests, gh stack, layers, or "split this into smaller PRs", when a lower part of an open stack needs a change, when a stack has to be brought up to date, published, merged in whole or in part, or repaired, and when another skill or workflow delivers its work as a stack. Not for a change with a single subject, which is one ordinary pull request, and not for stack traces or the call stack.
argument-hint: "[plan <work>|change <part>|publish|update|land [<part>]|repair]"
compatibility: Needs Git 2.36 or later, Node 22 or later, and gh with the github/gh-stack extension. For repositories on GitHub, with all branches in one repository.
---

# Stacked pull requests

**One subject for each part, one yes to publish, one yes to merge.** A stack is a line of branches, each
built on the one below. Reviewers read small parts, and GitHub merges them together.

Use `gh stack` for every step, because it keeps the branches and GitHub in agreement. It has faults that
lose work, though, so a script checks before each risky step. The script is in this skill's folder:

```bash
S="<this skill's folder>/scripts/stack.mjs"       # set it again in each call
node "$S" guard <init|add|rebase|push|submit|sync> [<branch>...]    # before that step
node "$S" check                                   # the parts are in order, and all work is committed
node "$S" land <pr>...                            # before a merge, lowest first
node "$S" landed <pr>... [--base <branch>]        # after it
```

**Exit 1 means stop.** Read the reason and settle it; never go on because the reason looks harmless.

If another skill sent you here, it decides what the parts are and when they are finished, and it asks the
owner. Do not ask for the same yes twice. A project's own `AGENTS.md` wins over this skill.

## Is it a stack?

| The work | Do |
|---|---|
| One subject, however many files | One ordinary pull request. Do not start a stack |
| Parts that do not need each other | A pull request for each, all from the default branch |
| Parts that build on each other | A stack |

Run `gh stack --version`. If it is missing, **ask whether to install it**, with
`gh extension install github/gh-stack`, and wait. Do not copy what it does by hand. If the owner declines,
or the project is not on GitHub, deliver one part at a time: open the lowest, and start the next one from
the default branch once that is merged.

## 1. Plan the parts before you write

Splitting finished work is harder than building it in parts. So name the parts first, lowest first:

- One sentence says what each part does. If it needs "and", it is probably two parts.
- What other parts need goes lowest. Tests and documents go with the code they belong to.
- Each part is right by itself: it builds, and the project's `check` and the tests of what it changes pass on it.
- Two to six parts suit most work. CI runs `gate` on each one, so say what that costs.

## 2. Build

Work in one worktree for the whole stack, from the current default branch.

```bash
git fetch origin && node "$S" guard init <type>/<first-part> &&          # before the branch exists
git worktree add <folder> -b <type>/<first-part> --no-track origin/<default branch> && cd <folder> &&
gh stack init --base <default branch> <type>/<first-part>                # adopts it; commit as usual

node "$S" guard add <type>/<next-part> && gh stack add <type>/<next-part>     # for each next part
```

Keep the `&&`: if a step fails and the next ones run, the commits land outside the stack. `gh stack` needs a
branch that is checked out, so never use a worktree made with `--detach`. Commit before `add`: work that is
not committed moves along to the new branch.

**Where the work needs a branch that is not merged yet**, that branch is the lowest part. Check it out in the
worktree instead of making a new one, adopt it with the same `gh stack init`, and add the parts on top.

**To change a lower part**, put the change where it belongs, not on top:

```bash
gh stack checkout <branch>                        # then commit the change there
gh stack rebase --upstack --no-trunk              # moves the parts above it
gh stack top
```

A conflict stops the rebase with exit 3. Correct the files so that both changes keep their purpose, run
`git add`, then `gh stack rebase --continue`. If you cannot tell what is right, `gh stack rebase --abort`
puts every branch back; then ask. For a part in the middle, another order, or other trouble, read
[references/recovery.md](references/recovery.md).

## 3. Publish

1. Run this script's `check`, the project's own `check` and the tests of what changed on every part, and its `gate` once, on the top part. CI runs no tests. Review the work as the project asks.
2. Show the owner the parts in order, and what merging will cost: the parts times one round of checks,
   which run at the same time where there is room. **Ask before the first push.** One yes covers the
   push and the drafts.
3. Open the drafts, then give each its title and description:

   ```bash
   node "$S" guard submit && gh stack submit --auto         # drafts, linked as a stack
   gh pr edit <pr> --title <title> --body-file <file>       # for each part
   ```

   Give each a title in the project's commit style, because a squash merge makes it the commit message.
   Say in the body what this part changes for the user.
4. Give the owner the list, lowest first.

After later changes: `node "$S" guard push && gh stack push`. Keep the `&&`: without it, a stop does not stop the push.

## 4. Bring it up to date

- **Not published yet:** `node "$S" guard rebase && gh stack rebase`. It stays on this computer. Never use
  `sync` here, because it also pushes, and nobody has said yes to that.
- **Published:** `node "$S" guard sync && gh stack sync`. It rebases every part and pushes, so all checks run
  again: do it when you are about to merge, not each time. Read what it says, since it exits 0 even after
  "Push failed" or "Sync aborted".

`guard` may say that a folder with the default branch checked out will be moved forward. Tell the owner if that
folder is not yours. `gh stack rebase --no-trunk` leaves it alone.

## 5. Land

1. Run `land` with the pull request of each part, lowest first. It stops for a draft, a failed or unfinished
   check, parts that have no check at all, and **a check that ran on one part and not on another**, which can
   make a part look green that was never tested. If the project's path filters explain it, tell the owner that. While the parts are still
   drafts, "is a draft" is the one reason you may pass over here; step 3 settles it.
2. **Ask for the merge**, and name the parts. A yes to publish is no yes to merge.
3. Mark each part that will merge as ready: `gh pr ready <pr>`. That can start new checks, which take a moment
   to appear, so look with `gh pr checks <pr>` until they do and have finished. Only then:

   ```bash
   node "$S" land <pr>... && gh stack merge <pr of the highest part to merge> --yes --squash
   ```

   This merges that part and all those below it, or none. For only some parts, name the highest of those.
   Always give the method, because it otherwise repeats the last one used. Where the project does not allow a
   squash, use the one it does, `--rebase` or `--merge`, and say so when you ask. `gh pr merge` cannot do this.
4. Run `landed` with the same numbers, and report what it says, also when a commit is not signed. Where the
   default branch has a merge queue, the parts only join it, so first wait until `gh pr view` shows them merged.
5. `node "$S" guard sync && gh stack sync --prune`. When every part is merged, remove the worktree.

If a merge fails, do not try another way to merge. Run `landed` to see what arrived, and tell the owner.

## Commands that wait for a person

`gh stack modify` and `gh stack switch` always open a screen. Without their arguments so do `view` (use
`--json`), `submit` (`--auto`), `merge` (`--yes`), `init`, `add`, and `checkout`. For any other question about
a command, `gh stack <command> --help` is right where this page is not.
