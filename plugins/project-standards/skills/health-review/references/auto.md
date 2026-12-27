# A review that does not ask

The owner starts one with `--auto --passes N --stage finished` (or `building`; for a change, `--base` takes the place of `--stage`), or turns
one that is running to `--auto`: set `bar.by` to `auto`. Never add it yourself. Without `--passes` or `--stage`, ask for it: only
the owner sets the limit and knows whether the project is finished.

## Answer every question yourself

The owner is away. Take your own recommendation for **any** question but the last, go on, and
never end a turn to ask. If no way is clearly best, take the one that is easiest to reverse.

| Where the skill says to ask | Do this |
|---|---|
| The checkout is behind | `git merge --ff-only` to the remote's default branch, if the tree is clean, that branch is checked out, and it has no commits of its own |
| Agree the plan | Show the plan, put today's date in `bar.agreed`, and start |
| How to fix an important defect | Take your own recommendation. Never mark it `pending` |
| Three rounds in a row at one level had to be repeated, or two checks of the fixes of a change found bad ones | Look for the shared cause, make the redesign you recommend, log it in `redesigns` too, and go on |
| `gh stack` is missing, and `stacked-prs` says to ask whether to install it | Do not install it. Keep one commit for each fix on one branch, and log the choice in `choices` |
| How to close the review | Do not answer this one. It is the owner's, and it comes at the end |

Add an entry to `choices` for each one as you make it, with the way you passed over, so
that the owner can reverse it. Never write a choice as if the owner had made it. A
minor fix with nothing to choose needs no entry.

## When it ends

It ends when `status` says `may_stop` is true: the subject is healthy or settled, or the
passes are used and everything found is fixed. It never ends with a confirmed defect
unfixed. Before that, only these can end it, because they are not yours to do:

- a push, a pull request, a merge, a release, or a deployment. None of them is needed
  between parts: each slice goes on from the one before, in the same stack
- before the first pass: uncommitted work, a sync that is not a plain fast-forward, no
  remote, a failed fetch, no gate (set `bar.gate.none`), or a commit range that ends behind
  the default branch, which only the owner can choose to review as it is
- a gate that fails because of something outside the repository, such as a service that is
  down. Finish every fix first, and say what failed

`resume` goes on from the record.

## At the end

Close the review as [closing.md](closing.md) says. Say what you chose first, before the facts: each choice in a line, with the way you
passed over. `report` puts the same list at its top.
