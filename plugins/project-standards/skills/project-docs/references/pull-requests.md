# Deliver the work as stacked pull requests

A reviewer can judge a small change on one subject. Nobody can judge forty fixes at once. So the
work reaches the owner as a stack: small draft pull requests, each built on the one below it.

**The `stacked-prs` skill says how to start, change, publish, and merge a stack. Load it now, and use it for
each of those steps.** This page adds what documents need: the groups, and when to do what.

## Choose the groups before you write

A group is what one person can judge together, and it becomes one part of the stack. Use the first of
these that fits:

1. **By reader and task**: "roll back a release", "install a release", "first steps".
2. **By cause**, where one mistake is on many pages, such as a renamed option.
3. **By kind**, for changes that need little thought: MIF front matter that `convert` added is a group of
   its own, and the lowest.

- Never make one for each finding or each file, and never one called "other fixes" for what is important.
- Aim for a change that takes a few minutes to read. Split a group that has more than one subject.
- **Put first what the others need.** A page comes before, or together with, the links to it.
- Fixes that prevent harm come as low as they can, so that they can be merged first.
- Where all of the work is one subject, one ordinary pull request is right. Do not split it to make a stack.

## Find out what it will cost

The owner reviews the parts, and then says yes to **one** merge. Before you show the groups, look up:

| Fact | On GitHub |
|---|---|
| Which checks and reviews are required, and whether a branch must be up to date | Read both `gh api repos/<owner>/<repo>/branches/<default branch>/protection` and `gh api repos/<owner>/<repo>/rules/branches/<default branch>`: a project can use either |
| Which merge methods are allowed | `gh api repos/<owner>/<repo>`: `allow_squash_merge`, `allow_rebase_merge`, `allow_merge_commit`. It is a squash where that is allowed; otherwise name the other method when you show the groups |
| How long one round of checks takes | `gh run list --event pull_request`: compare start and end |

Every part runs the full checks, at the same time where there is room. All run once more if the stack has to be
brought up to date before the merge. Show the groups in step 2, or with the open decisions when you fix what an audit found, in
their order. Say that they become draft pull requests, and what that costs: "five parts to review, one
merge, five rounds of checks at the same time, about 25 minutes". If you cannot find a fact, say so. One
yes covers the plan, the push, and the drafts, but not the merge.

## Write each group in its own part

1. **Start the stack before you change a page.** The first group is the lowest branch.
   For documents of a feature that is not merged yet, the feature's own branch is the lowest, and the groups go
   on top of it: only there do the pages and the code agree.
2. Write the group, run `scan`, and commit. Only then add the branch for the next one.
3. A page with changes for two groups is edited in both, each time only for that group.
4. **What you find later goes into the part where it belongs**, also after a review: change that lower part,
   and move the ones above it. A review record keeps the contents of files and not commits, so this does
   not disturb it. Do it between passes, never while a reader reads.
5. When every group is written and reviewed, check the stack with its top branch checked out:

   ```bash
   node "$D" stack <repo>
   ```

   It names what is not committed, what is out of order, and each part that is wrong by itself, such as a
   link to a page of a later part. Correct that in the part it names until it says `ready`.

## Open the drafts, and merge once

Follow the project's rules for reviews before a push, for the account, and for who must say yes. Then publish
as `stacked-prs` says.

- In each description, say what readers can do now that they could not do before, and which findings it
  settles. The lowest also says who read the documents, and what nobody checked.
- Give the owner the list in reading order, with a line on each. Say that one merge delivers them all, that
  it waits for their yes, what it costs, and which checks have not run yet.
- **When the owner questions the plan**, stop and check it against the repository again. Do not explain it again.
- The owner may want only the lower parts. `stacked-prs` can merge those and leave the others open.

If there is no remote, or no yes, keep the branches. Give the owner the list with the titles, and say what was
not pushed. Where `gh stack` is missing or the project is not on GitHub, do what `stacked-prs` says for that:
one group at a time, each merged before the next one starts. `scan --base <default branch>` checks each of them.
