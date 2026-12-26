# A review that does not ask

The owner starts one with `--auto --passes N --stage finished` (or `building`). Never add `--auto` yourself, and never
suggest that an earlier yes covers it. Without `--passes` or `--stage`, ask for it: only
the owner sets the limit and knows whether the project is finished.

## What you do without asking

| Where the skill says to ask | Do this |
|---|---|
| The checkout is behind | `git merge --ff-only` to the remote's default branch, if the tree is clean, that branch is checked out, and it has no commits of its own |
| Agree the plan | Show the plan, put today's date in `bar.agreed`, and start |
| How to fix an important defect | Take your own recommendation |
| Three rounds in a row at one level each confirmed an important defect | Look for the shared cause, take the redesign you recommend, and go on. Stop only if you have no clear recommendation |

Add an entry to `choices` for each one as you make it, with the way you passed over, so
that the owner can reverse it. Never write a choice as if the owner had made it. A
minor fix with nothing to choose needs no entry.

## What still stops you

Stop, say what is needed, and leave the record so that `resume` can go on:

- a push, a pull request, a merge, a release, or a deployment
- uncommitted work, or a sync that is not a plain fast-forward
- no remote or a failed fetch, when the owner has not said to go on without one
- a gate that is missing, or that fails for a reason you cannot fix
- the budget is spent and work is open
- an important defect with no clear recommendation: finish the round's other fixes
  first, then ask about all such defects together
- anything that would leave a confirmed defect unfixed

A review with several parts therefore stops after each part that has fixes, because
its pull request has to be merged before the next part starts.

## At the end

Say what you chose first, before the result: each choice in a line, with the way you
passed over. `report` puts the same list at its top.
