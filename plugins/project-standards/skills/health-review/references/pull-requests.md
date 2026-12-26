# Pull requests for the fixes

Open one small pull request for each group of related fixes, stacked in the order they
were made. Each builds on the one below it, so a reader sees one change at a time and the
whole keeps one history. One for every single defect would be too many.

## While the review runs

Work on one branch, and commit each group by itself. A later part goes on from the one
before it, so nothing waits for a merge. Until the review has finished, do not rebase or
squash, and do not merge the fixes into the default branch: a rebase or a squash replaces
the commits that the record names, and the passes that read them stop counting. Merging
the default branch into this one is allowed, because it keeps every commit. It has a cost:
each file in scope that the merge changed has to be read again, and a new one needs a slice.
So merge only what the work needs, and before a round rather than after the last one.

## When it has finished

1. Ask the owner before the push and the pull requests, as `git-workflow` says.
2. Put a branch on the last commit of each group, from the oldest to the newest:
   `git branch <name> <commit>`. No commit changes, so the record stays true. Where the
   review covered work that has no pull request yet, that work is the lowest branch.
3. Create the stack, lowest branch first. GitHub's extension pushes the branches and opens
   the pull requests as drafts:

   ```bash
   gh extension install github/gh-stack   # once, with the owner's yes
   gh stack link <lowest> <next> ... <highest>
   ```

   Without the extension, push the branches, and give each pull request the branch below
   it as its base.
4. Say in each description what the group fixes. In the lowest, say also which levels ran,
   and what no review covered.

If the repository's merge rules or tools cannot handle a stack, use one pull request, with
the groups as its commits. If the work already has an open pull request, that one is the
lowest.

## Changes and merges

- `gh stack link` keeps no record of the stack on this computer, and the commands below
  need one. Run `gh stack checkout <pull request number>` once, first.
- To change a lower pull request, commit on its branch, then run `gh stack rebase` and
  `gh stack push`. Those above it follow.
- A draft cannot be merged, so mark each one ready first: `gh pr ready <number>`.
- Merge from the bottom up, each with the owner's yes. GitHub then moves the rest onto the
  default branch. Where the lowest holds work whose defects are fixed further up, merge
  the whole stack at once, with `gh stack merge <number of the highest pull request>`.

## No other review

The rounds are the review. Once a part is settled or healthy, or the owner has closed
the review, suggest no other review on
its pull requests; the last round's fixes are not a reason for one. The one exception is
program code or workflows outside the slices: suggest `medium` for those files only.
