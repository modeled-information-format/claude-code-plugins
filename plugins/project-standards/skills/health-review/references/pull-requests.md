# Pull requests for the fixes

The owner reviews small parts, and merges **once**. So the fixes are made as a stack: one small draft pull
request for each cause, each built on the one below it.

**The `stacked-prs` skill says how to start, change, publish, and merge a stack. Load it now, and use it for
each of those steps.** This page adds what a review needs: the groups, the record, and when to do what.

## Choose the groups

- A group is one cause, or one behavior that changes: "a refused command leaves no file behind".
- **Never group by round, by level, or by slice.** Nobody can judge "fixes from round two".
- Aim for what one person can read in a few minutes. Split a group of more than about 15 files, unless it is
  the same mechanical change in each. One pull request for every single defect would be too many: small fixes
  with one subject, such as the wording of errors, are one group.
- Where all of the fixes are one subject, one ordinary pull request is right.

## Find out what it will cost

Look this up before the plan, and say it there and again when you close: "about six parts to review, one merge,
six rounds of checks at the same time, about 25 minutes". If you cannot find a fact, say so.

- **What is required, and must a branch be up to date?** Read both
  `gh api repos/<owner>/<repo>/branches/<default branch>/protection` and
  `gh api repos/<owner>/<repo>/rules/branches/<default branch>`.
- **Which merge methods are allowed?** `gh api repos/<owner>/<repo>`: `allow_squash_merge`, `allow_rebase_merge`,
  `allow_merge_commit`. It is a squash where that is allowed; otherwise name the other method in the plan.
- **How long is one round of checks?** `gh run list --event pull_request`. CI runs `gate` on every part, and
  all run once more if the stack has to be brought up to date before the merge.

## While the review runs

The stack stays on this computer until the owner has closed the review. Every pass reads its top branch, so all
of the fixes are in what it reads.

1. **Start it with the first fix.** Where the review covers a branch with work of its own, that branch is the
   lowest part. Otherwise the first cause is: rename the review's branch after it. Either way, check it
   out in the review's worktree and adopt it with `gh stack init`.
2. **A new cause** gets a new branch on top.
3. **A later fix for a cause that has a part** goes into that part, also where an earlier fix was itself bad:

   ```bash
   gh stack checkout <part>                      # commit the fix, and put its hash in fixed_in
   gh stack rebase --upstack --no-trunk
   gh stack top
   node "$H" moved <record> --repo <repo>        # before `check`, and before status
   ```

4. **`moved` follows the commits that the record names** to their new places, and keeps the old ones. A commit
   with the same change still counts as read. One whose change became another, as after a conflict, does not:
   `moved` names it and exits 1, and `status` asks for the files to be read again. So put fixes for the same
   lines into the same part, and settle each conflict with care: a second look costs a pass.
5. Make all fixes of a round first, then rebase once, and never while a pass runs. With fixes in several parts,
   check out the **lowest** of them for the rebase: it moves only the parts above the one that is checked out.

Do not bring in the default branch during the review: `--no-trunk` prevents it. If the work needs it, do it
before a round and not after the last one, as `stacked-prs` says for a stack that is not published, and then run
`moved`. Never use `gh stack sync`, which also pushes. Each file in scope that it changes has to be read again,
and a new one needs a slice.

Without `gh stack`, or where the project is not on GitHub, `stacked-prs` offers to install it, or delivers one
part at a time. For that, keep one commit for each fix on one branch, and tell the owner in the plan that the
causes will follow one another.

## When it has finished

1. Ask the owner before the push and the pull requests: show the groups, the files in each, and the cost.
2. Run the `check` of `stacked-prs`, the project's own `check` and the tests of what changed on each part, and its `gate` once, on the top part.
3. Publish as `stacked-prs` says. Say in each description what the part fixes. In the lowest, say also which
   levels ran, and what no review covered.
4. Give the owner the list in order. Say that one merge delivers them all, and which checks have not run yet.
5. Merge only with the owner's yes to that. If they question the plan, stop and check it against the repository.
6. Once all of it is merged, or the owner chose hold and says that the record is no longer needed, let go of the
   commits that `moved` kept: `git for-each-ref refs/health-review` lists them, under the name of each record, and
   `git update-ref -d <name>` removes one.

If the work already has an open pull request, that one is the lowest.

## No other review

The rounds are the review. Once a part is settled or healthy, or the owner has closed
the review, suggest no other review on
its pull requests; the last round's fixes are not a reason for one. The one exception is
program code or workflows outside the slices: suggest `medium` for those files only.
