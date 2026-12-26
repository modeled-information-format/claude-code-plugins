# Pull requests for the fixes

Never stack them. In a stack, a fix to a lower pull request changes every one above it,
and each may then need its review again.

| Review | Pull requests |
|---|---|
| Finished work that will become a pull request | One. The fixes go into it, whatever the number of slices |
| An existing codebase, one slice | One |
| An existing codebase, several slices | One for each slice, then one for the seams |

A part's pull request opens when that part has finished its whole climb, not after each
level. A part in which nothing had to be fixed needs none. If a part's fixes are too many
to read in one sitting, make the remaining slices smaller; do not split it into a stack.

The climb is the review. Once a part is settled or healthy, suggest no other review on the
pull request; the last round's fixes are not a reason for one. The one exception is
program code or workflows outside the slices: suggest `medium` for those files only. Say
in the description which levels ran and what is unreviewed.

## Between two parts

1. Ask the owner before the push, the pull request, and the merge, as `git-workflow`
   says. Wait for the merge: do not begin the next part on top of open work.
2. Keep the commits that the record names, because a squash merge replaces them and
   Git may later delete them:
   `git update-ref refs/health-review/<record>/<slice>-<short head> <head>`, where `<head>`
   is the last commit of the merged branch. A part that is merged twice then has two refs.
   `<record>` is the record's file name without `.json`, so that two reviews never share a
   ref. In both names, put a hyphen for anything but letters, digits, and hyphens.
3. Fetch. Add the part, and any other part whose fixes the branch held, to `merges`, with
   that `head` and the `commit` the merge made.
4. Start a new branch for the next part from the default branch. Run the gate.

`status` lists a part that began before an earlier part had finished its climb, or before
its fixes were merged.
