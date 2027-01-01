# The review of a change

A review with `--base` is of a change: new code, a feature, a fix, or one phase of either.
It takes a counted number of steps, because a reviewer that is asked again nearly always
finds something more, and most late findings are in the review's own fixes. So the steps
end the review at the latest, and **the first pass with no important defect ends it sooner**. This file replaces step 2 of the skill, and
`status` keeps to it.

## The steps

| Step | Kind | Reads | Passes for each slice |
|---|---|---|---|
| 1. Review the change | `review` | Every changed line, and what calls the changed code | 1 or 2 |
| 2. Check the fixes | `fixes` | The lines that fixes of important defects changed | 0 to 2 |
| 3. Read it all once more | `full` | Every changed line, with all fixes in it | 0 or 1 |
| 4. Check the last fixes | `fixes` | As step 2, for what step 3 found | 0 or 1 |
| 5. Close | | The owner has the facts and decides | |

- **After a pass with no important defect, no other pass follows.** Fix the minor ones, run
  `gate` and the tests of what changed once, and close. So a change with only minor defects takes one pass.
- **The findings still decide the effort.** It starts at `medium`. After three or more
  important defects the next pass has the same level, and after one or two it is one level
  up.
- **An important fix is always read.** Where it changed a file of another slice, `status` names that file
  for the next pass too.
- **A bad fix keeps the level.** Where a check of the fixes finds an important defect, the
  next pass has the same level. After two such checks in a row, stop patching: find the
  shared cause, and take a redesign to the owner (with `--auto`, choose it).
- **Only an important defect that came with the change or with a fix leads to a check.**
  The number of minor defects never decides anything.
- **No result sends the review back a step.** When the last step finds an important defect,
  fix it, test the fix, and tell the owner at the close that no pass has read it.

## Phases

Where the work is built in phases, **each phase is one part of a stack**, as the `stacked-prs` skill builds it.
Give each phase its own record, and read everything once at the end:

```bash
node "$H" init <repo> --out <record> --base <branch below> --steps phase            # each phase: steps 1 and 2, at most 4 passes
node "$H" init <repo> --out <record> --base <default branch> --steps full           # after the last: steps 3 and 4, 1 or 2 passes
```

List in `unfinished` what later phases will add, and name it in the text of each pass. A
finding about it is `rejected`, with that entry as the evidence. A phase that has settled
goes to the owner to close. Go ahead then means: start the next phase.

Name the branch below, and not its commit: a branch moves with the stack. A defect that belongs to an earlier
phase is fixed in that phase's part, as [pull-requests.md](pull-requests.md) says. The files of such a fix join
the scope, so add them to a slice.

The branch below then holds the fix, so the diff from there does not show it. In the next `review` or `full` pass,
name those files in a second range, with the commit that the last pass read: "and `<that commit>..HEAD` in
`<those files>`". Then run `coverage` twice, the second time with `--since <that commit>`. A file goes into
`passes[].read` only if one run names it under `read` and neither names it under `not_read`: each run compares
other lines of it.

## The plan

- Ask nothing about `--stage`: it is for a whole project.
- The budget is set to the steps for one slice. With more slices, multiply it, and say so in
  the plan. There are no seams, because each pass follows the callers of what it reads.
- Say in the plan that rare defects may get through, which is the price of an end.

## The passes

`status` names the kind, the level, and the files. Put the kind in `passes[].kind`.

For `review` and `full`:

```text
/code-review <level> --include-pre-existing --include-nits --max-findings all <base>...HEAD in <files> (read every changed line in the diff, in parts small enough that no output is cut off, and as much around it as it takes to judge it; look for what this change breaks, also in the code that calls it; change nothing)
```

Leave out `--include-pre-existing` where `bar.older` is `list`.

For `fixes`, with the commit that the last pass read:

```text
/code-review <level> --include-nits --max-findings all <that commit>..HEAD in <files> (read every changed line in the diff, in parts small enough that no output is cut off, and as much around it as it takes to judge it; look only for what these fixes break, also in the code that calls it; change nothing)
```

Run `coverage` after each pass, on each slice that holds those files. It compares only the
changed lines, so an older file with a small change stays in its slice: never exclude one to
save reading. After a `fixes` pass, add `--since` with the commit that the last pass read.
After another kind, use it only in the second run for a fix in an earlier phase, as above: alone, it would
leave out most of the change. The limit on the
size of a slice counts changed lines.

## Where each defect came from

Set `origin` when you confirm a finding. `git blame` at the commit that the pass read shows
who wrote the line:

| `origin` | When | What is done |
|---|---|---|
| `change` | The change brought it, or made an older defect easier to run into | Fixed before the next pass |
| `fix` | A fix of this review brought it | Fixed before the next pass |
| `older` | It was there before, and the change does not affect it | As `bar.older` says |

`bar.older` is the owner's choice, given to `init` as `--older`:

| `--older` | Important older defects | Minor older defects |
|---|---|---|
| `important`, unless they say otherwise | Fixed | Listed |
| `all` | Fixed | Fixed |
| `list` | Listed | Listed |

Give a listed one the decision `list`. The report keeps it for separate work. If one that is
listed could lose data or open a security hole, tell the owner at once, not at the close.

**Commit minor fixes apart from important ones.** A check reads what the important fixes
changed, so a mixed commit makes it read more. The full read covers the minor ones.

The severity decides what is checked, so a wrong one hides a risk. The report gives each
rating with its reason. Never call a defect minor, or older, to save a pass.
