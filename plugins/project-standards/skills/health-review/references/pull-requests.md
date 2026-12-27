# Pull requests for the fixes

The owner reviews small parts, and merges **once**. So the fixes become a stack: one small draft pull
request for each group of related fixes, each built on the one below it.

## Choose the groups

- A group is one cause, or one behavior that changes: "a refused command leaves no file behind".
- **Never group by round, by level, or by slice.** Nobody can judge "fixes from round two".
- Aim for what one person can read in a few minutes. Split a group of more than about 15 files, unless it is
  the same mechanical change in each. One pull request for every single defect would be too many.
- What the others need comes first. Fixes that prevent harm come as low as they can.
- Where all of the fixes are one subject, one pull request is right.

## Find out what merging will cost

Look this up before the plan, and say it there and again when you close: "about six parts to review, one merge,
one round of checks, about 25 minutes". If you cannot find a fact, say so.

- **Must a branch be up to date, and what is required?** Read both
  `gh api repos/<owner>/<repo>/branches/<default branch>/protection` and
  `gh api repos/<owner>/<repo>/rules/branches/<default branch>`.
- **Which merge methods are allowed?** `gh api repos/<owner>/<repo>`: `allow_rebase_merge`, `allow_merge_commit`,
  `allow_squash_merge`. A linear history excludes merge commits, and required signatures exclude a rebase merge.
- **How long is one round of checks?** `gh run list --event pull_request`.
- **Which checks run on an upper pull request?** The `on:` part of each workflow. The upper ones can look green
  after a few short checks.

## While the review runs

Work on one branch, and commit each group by itself. A later part goes on from the one
before it, so nothing waits for a merge. Until the review has finished, do not rebase or
squash, and do not merge the fixes into the default branch: a rebase or a squash replaces
the commits that the record names, and the passes that read them stop counting. Merging
the default branch into this one is allowed, because it keeps every commit. It has a cost:
each file in scope that the merge changed has to be read again, and a new one needs a slice.
So merge only what the work needs, and before a round rather than after the last one.

## When it has finished

1. Ask the owner before the push and the pull requests: show the groups, the files in each, and the cost.
2. Make the branches from the bottom up. Where the commits are in clean groups, `git branch <name> <last commit
   of the group>` is enough. Where fixes for one cause are spread over several rounds, or the default branch was
   merged into the review's branch, build new branches from the finished work:

   ```bash
   git tag --no-sign <review name> <finished>           # a name that no branch has; keeps the commits of the record
   git switch --no-track -c <first group> <start>
   git checkout <finished> -- <files of this group>    # git checkout -p for a part of a file; git rm for a deleted one
   git commit
   git switch -c <second group>                        # starts from the first
   ```

   `<start>` is where the review began, or the default branch's commit that was last merged in: an older start
   would mix the default branch's own changes into a fix. Always make the tag, also for clean groups: a later
   rebase can move the review's own branch. Do not push it.

   Where the review covered a branch with work of its own, that work is the lowest branch, with the default
   branch merged into it if the review's branch had that too. Start the first group of fixes from there.
3. Check the stack. Push nothing until all of this is true:

   ```bash
   git merge-base --is-ancestor <lower> <upper>   # for each pair: no error
   git diff --stat <lower> <upper>                # for each pair: one subject, and few files
   git diff --quiet <top> <finished>              # no error: nothing is lost
   ```

   Run the project's gate on each branch.
4. Push the branches, lowest first: `git push -u origin <branch>`. Open each as a draft, with the branch below it
   as its base: `gh pr create --draft --base <branch below> --head <branch>`.
5. Say in each description what the group fixes, and its place: "2 of 6, on top of #12". In the lowest, say also
   which levels ran, and what no review covered.
6. Give the owner the list. Say that one merge of the top one delivers them all, and which checks have not run yet.

If the work already has an open pull request, that one is the lowest.

## Changes, and the one merge

- **To change a lower one**, commit on its branch, and move those above it:
  `git rebase --update-refs <changed branch> <top branch>`. Push every branch that moved with
  `--force-with-lease`. Do this only to branches that you made.
- **When the owner questions the plan**, stop and check it against the repository again.
- **To merge**, get the owner's yes for all of the groups, and use the top one:
  1. Fetch. If the default branch moved on, run
     `git rebase --update-refs origin/<default branch> <top branch>`, and push every branch that moved.
  2. `gh pr edit <top> --base <default branch>`. Wait for the full checks. A change of base alone starts none in
     many projects: if they do not start, close the pull request and open it again.
  3. `gh pr ready <top>`, and `gh pr merge <top> --rebase`: each commit stays, so that a group can be undone.
     Where only merge commits are allowed, use `--merge`.
  4. Confirm the merge. Then close each lower one with a comment that names the one that delivered it.
- **Where only a squash is allowed**, one merge makes one commit of all the groups. Let the owner choose between
  that and one merge for each group, with the rounds and minutes of both.
- **One merge for each group, from the bottom up**, is for an owner who wants only some groups. Where a branch
  must be up to date, each needs its own full round of checks, one after another. After each squash or rebase
  merge, fetch, and move the others: `git rebase --update-refs --onto origin/<default branch> <merged branch>
  <top branch>`. Push them, and check that the next one has the default branch as its base, before the merged
  branch is deleted: on some hosts that closes the pull request above it.

## No other review

The rounds are the review. Once a part is settled or healthy, or the owner has closed
the review, suggest no other review on
its pull requests; the last round's fixes are not a reason for one. The one exception is
program code or workflows outside the slices: suggest `medium` for those files only.
