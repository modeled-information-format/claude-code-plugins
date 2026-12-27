# Deliver the work as stacked pull requests

A reviewer can judge a small change on one subject. Nobody can judge forty fixes at once. So the
work reaches the owner as a stack: small draft pull requests, each built on the one below it.

## Choose the groups before you write

A group is what one person can judge and merge together. Use the first of these that fits:

1. **By reader and task**: "roll back a release", "install a release", "first steps".
2. **By cause**, where one mistake is on many pages, such as a renamed option.
3. **By kind**, for changes that need little thought: MIF front matter that `convert` added is a group of
   its own, and the lowest.

- Never make one for each finding or each file, and never one called "other fixes" for what is important.
- Aim for a change that takes a few minutes to read. Split a group that has more than one subject.
- **Put first what the others need.** A page comes before, or together with, the links to it.
- Fixes that prevent harm come as low as they can, so that they can be merged first.
- Where all of the work is one subject, one pull request is right. Do not split it to make a stack.

## Find out what merging will cost

The owner reviews the parts, and then merges **once**. Before you show the groups, look up:

| Fact | On GitHub |
|---|---|
| Must a branch be up to date, and which checks and reviews are required | Read both `gh api repos/<owner>/<repo>/branches/<default branch>/protection` and `gh api repos/<owner>/<repo>/rules/branches/<default branch>`: a project can use either |
| Which merge methods are allowed | `gh api repos/<owner>/<repo>`: `allow_rebase_merge`, `allow_merge_commit`, `allow_squash_merge`. A linear history excludes merge commits, and required signatures exclude a rebase merge |
| How long one round of checks takes | `gh run list --event pull_request`: compare start and end |
| Which checks run on a pull request whose base is not the default branch | The `on:` part of each workflow. The upper ones can look green after a few short checks |

Show the groups in step 2, or with the open decisions when you fix what an audit found, in their order.
Say that they become draft pull requests, how they will be merged, and what that costs: "five parts to
review, one merge, one round of checks, about 25 minutes". If you cannot find a fact, say so. One yes
covers the plan, the push, and the drafts, but not the merge.

## Build the stack

1. Work on one branch, and commit each group by itself. Fixes that a review adds are commits too.
2. When the work is finished and reviewed, fetch. If the base has moved on, merge `origin/<default branch>` into the finished
   work first, and use that as `<base>`: files taken from older work would undo what the base gained. Then make the branches from the bottom up. Take each file from
   the finished work, so that nothing is typed twice:

   ```bash
   git switch --no-track -c docs/<first-group> <base>
   git checkout <finished> -- <files of this group>    # for a deleted file: git rm <file>
   git commit
   git switch -c docs/<second-group>                   # starts from the first
   ```

   Where the commits are already in clean groups, and you merged no newer base into them,
   `git branch <name> <last commit of the group>` is enough. A file with changes for two groups goes in both: use `git checkout -p` for each part.
3. Check it. This changes nothing, and compares the top branch with the finished work:

   ```bash
   node "$D" stack <repo> --base <base> --finished <branch> --branch <lowest> --branch <next>
   ```

   Correct what it names until it says `ready`. Never push a stack that is not.

## Open the pull requests

Follow the project's rules for reviews before a push, for the account, and for who must say yes.

1. Push the branches, lowest first: `git push -u origin <branch>`.
2. Open each as a **draft** whose base is the branch below it. The lowest has the default branch:

   ```bash
   gh pr create --draft --base <branch below> --head <branch> --title <title> --body-file <file>
   ```

   `gh stack link <lowest> <next> ...` does both steps where the owner has installed that extension.
3. In each description, say what readers can do now that they could not do before, which findings it
   settles, and its place: "2 of 4, on top of #12". The lowest also says who read the documents, and
   what nobody checked.
4. Give the owner the list in reading order, with a line on each. Say that one merge of the top one
   delivers them all, what it costs, and which checks have not run yet.

If there is no remote, no way to open pull requests, or no yes, keep the branches. Give the owner the
list with the titles. Say what was not pushed, that one merge of the top branch delivers them all, and what
that costs. Where no checks run, or you cannot find out, say that instead.

## After that

- **To change a lower one**, add a commit on its branch, and then move the ones above it:
  `git rebase --update-refs <changed branch> <top branch>`. Run `stack` again, with the top branch as
  `--finished`, and push every branch that moved with `--force-with-lease`. Do this only to branches that you made.
- **When the owner questions the plan**, stop and check it against the repository again. Do not explain it again.

## Merge once, through the top one

The top branch holds every group. So one merge, after one full round of checks, delivers the stack. Do
this only with the owner's yes for all of the groups.

1. Fetch. If the default branch moved on, run `git rebase --update-refs origin/<default branch> <top branch>`,
   which moves the whole stack. If there was a conflict, show the owner what you changed. If a group got more
   commits during the review, squash them into its first one in that same rebase, so that each group is one
   commit and the upper branches follow.
2. Push every branch that moved with `--force-with-lease`, and point the top one at the default branch:
   `gh pr edit <top> --base <default branch>`. Say in its description that it now delivers every group.
3. Wait for the full checks. A change of base alone starts none in many projects: if they do not start,
   close the pull request and open it again.
4. Mark it ready, and run `gh pr merge <top> --rebase`: one commit for each group, which can be undone
   by itself. Where only merge commits are allowed, use `--merge`. This takes the place of the squash merge that
   other work uses.
5. Confirm that it is merged. Then close each lower one with a comment that names the one that delivered it.

**Where only a squash is allowed**, one merge makes one commit of all the groups. Let the owner choose
between that and one merge for each group, with the rounds and minutes of both.

**One merge for each group, from the bottom up**, is for an owner who wants only some groups, or wants
them at different times. Where a branch must be up to date, each needs its own full round, one after another.
After a squash or rebase merge, fetch, and move all of the others at once:
`git rebase --update-refs --onto origin/<default branch> <merged branch> <top branch>`. Push them, and check
that the next one now has the default branch as its base. Do this before the merged branch is deleted,
because on some hosts that closes the pull request above it.
