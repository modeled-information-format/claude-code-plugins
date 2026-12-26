---
name: health-review
description: Bring a finished codebase or a large changeset to an agreed health bar with repeated runs of the built-in code-review skill that start at low effort, fix what they find, and raise the effort only while the findings call for it, with slices, coverage proof, checked findings, fixes for every confirmed defect, and a written stopping rule. Use when development is done and the owner wants the whole product reviewed and fixed, wants the design of a project still being built checked early, wants to resume such a review, or asks whether one is finished. Not for one ordinary pull request; use code-review for that.
argument-hint: "<repository, folder, or commit range> [--stage finished|building] [--passes N] [--auto] | resume <record> [--passes N] [--auto] | status <record>"
disable-model-invocation: true
---

# Health review

**Start at low effort, fix everything it finds, and raise the effort only while the
findings call for it, until the subject is healthy.** These are the owner's rules:

- **The findings decide the effort.** Every part starts at `low`, and what a round
  confirms decides whether it repeats, goes up, or stops. No level is skipped on the way.
- **Every confirmed defect is fixed, whatever its severity.** A minor bug is a bug.
  Severity sets the order of work, not whether it is done. "Good enough" is no reason.
- **The review does not stop early.** Run `status` before you end any turn. While it says
  `may_stop` is false, do what `next` says and go on. "Not healthy yet" is work to do, not
  a result to report. The only wait is for a pass that is running in the background.

Only the owner starts this, as it can use much of their plan. With `resume`, run `status` on
that record and go on; its `subject` is the name of its worktree's folder. With `status`, run
it, report, and change nothing. `--passes N` sets the budget, used passes included; an N not
above those means N more. With `--auto`, read [references/auto.md](references/auto.md) first.

## The record

One JSON file holds the scope, the passes, and every finding, so that a review survives
a new session. Keep it where the owner keeps reviews, outside the repository.
[references/record.md](references/record.md) has the fields; read it before you write.

```bash
H="${CLAUDE_PLUGIN_ROOT}/skills/health-review/scripts/health.mjs"
node "$H" init <repo> --out <record> [--path FOLDER]... [--base REF] [--stage STAGE] [--passes N] [--behind-ok | --auto]
node "$H" coverage <record> --repo <repo> --slice NAME --commit <commit> --log <log> [--log <log>]...
node "$H" status <record> --repo <repo>
node "$H" report <record>
```

Set `H` again in each call, as the shell forgets it. Without `CLAUDE_PLUGIN_ROOT`, use the
`scripts/health.mjs` beside this file. `init` refuses a checkout that is not a worktree, and a repository that is behind
its remote; give `--behind-ok` only when the owner chose to review it as it is.
`status` decides the next step and whether the review is finished. Do not decide it yourself.

## 1. Agree the bar

First tell the owner that you are preparing a plan, that the gate is the slow part, and
that no review starts before the plan is agreed (with `--auto`, before it is shown).
Unless `--stage` says it, ask whether the project is finished or still being built. If it
is still being built, read [references/stages.md](references/stages.md): the review then
looks for weak design, and pauses once `low` settles.

1. In the checkout the owner named, show the branch and `git status --short`, run
   `git fetch`, and compare it with the remote's default branch. **If it is behind,
   stop and ask before anything else**: say how many commits, and offer to bring it up
   to date (recommended), or to review it as it is. A worktree from newer code only hides
   this. Where it has uncommitted work or commits of its own, change nothing until they
   choose how to sync. Say so if there is no remote or the fetch fails.
2. Review only in a worktree, never in the owner's own checkout. The reason for the
   review decides what it is based on; ask if that is unclear:
   - **Work that will become a pull request:** the branch that holds it. Use its worktree
     if it has one; otherwise add one on a new branch from it. Commit loose work first,
     with the owner's yes. Give `init` the default branch as `--base`.
   - **An existing codebase to improve:** a new branch from the synced default branch,
     with no `--base`. For a range `A..B`, a new branch from `B`, with `A` as `--base`.
3. Do the setup steps that CI does, since a new worktree lacks fetched files. Then run
   the project's own gate. If it fails, or there is none, say so in the plan, with the
   repair you propose, and make that repair first once the plan is agreed.
4. Run `init`, then put each file in a slice, by component, of at most about 30 files or
   8,000 lines. Exclude a file only with a reason, such as "generated".
5. Order the slices by what failure costs, the costliest first: security, untrusted
   input, data loss, public interfaces, releases.
6. With more than one slice, list in `seams` the files where they meet: shared types,
   commands, messages, and the callers of each.
7. Set `max_passes`, unless the owner gave it: four for each part, seams included. It is
   a limit, not a target. For fewer passes, take fewer slices.
8. **Stop.** Show the owner the slices, exclusions, gate, rounds, and budget, and
   say what will count as finished: the conditions in step 5, in plain words. If any
   of it departs from what they asked for, say so in the first line. Start no review
   until they agree.

## 2. Climb, part by part

Each round is one pass over the part, then steps 3 and 4. What the round confirmed
decides the next one:

| The round confirmed | Next, once all of it is fixed |
|---|---|
| Three or more important defects | The same level again |
| One or two important defects | One level up |
| No important defect, at `low` | `medium`, once, because `low` reports little |
| No important defect, at `medium` or above | **The part is healthy. Stop** |

`xhigh` is the last level, so it repeats until it confirms no important defect. `max` and
`ultra` are the owner's to start, and so is one more level after a part is healthy. Finish
one part before the next, and take the seams last, as slice `(seams)`. The fixes become
small stacked pull requests, one for each group of related fixes:
[references/pull-requests.md](references/pull-requests.md) says how.

Run one pass at a time, with the slice's files or folder as the target:

```text
/code-review <level> --include-pre-existing --include-nits --max-findings all <target> (read every file whole, in ranges small enough that no output is cut off; change nothing)
```

- `--include-pre-existing`: without it, defects older than the change can be
  hidden, and in finished code that is all of them.
- `--include-nits`: without it, minor findings are dropped with no word that they
  exist, and they are to be fixed too.
- Not `--fix`: you make every fix yourself in step 4, once the finding is checked.

After each pass, run `coverage` with the commit it read and its log, which is the output
file named in its completion notice, and those of any reviewers it started. Put only the
files it proves were read in the pass's `read` list, and review only the others again. If there is
no log, tell the owner that coverage cannot be shown.

Record every pass, incomplete ones too, since each counts against the budget. Tell the
owner in a line or two what it found and fixed, and how many passes are left; the list
waits for the end. **A spent budget ends the passes, not the fixing**: fix everything
found, run the gate, then say what no pass has looked at. That is never health.

## 3. Check every finding

These levels may report findings nobody has verified. Open the code and try to
disprove each one: look for a guard elsewhere, a setting that prevents it, a caller
that never does it. Run a small reproduction where you can. Mark it `confirmed` or
`rejected`, with the evidence; "minor" or "unlikely" does not reject a real defect.
Merge duplicates. Correct a severity that the evidence contradicts.

## 4. Fix all of it

1. Fix every confirmed finding before the next round, as one batch, by cause: one
   change often settles several.
2. Fixing everything is your work, not the owner's. **Never bring them a minor
   finding**: choose the fix that changes least, make it, and note the choice in
   `evidence`. Ask only about **how** to fix an important one, when the fix changes
   behavior that people rely on or has real alternatives. Mark it `pending`, ask at
   most once a round, all together, with a recommendation. Never ask whether a defect
   is worth fixing. Use `accept` only when the owner, unprompted, says to leave one,
   with their words and the date.
3. Add a test that fails without the fix. For a kind of defect that recurs, add a lint
   rule, or a line in the repository's `REVIEW.md`, which `/code-review` reads.
4. Run the gate. Commit each group of related fixes by itself, and put the commit in
   `fixed_in`. Do not rebase or squash while the review runs: the record names commits.
5. Go back to step 2.

After three rounds in a row at one level that each had to be repeated, look for the shared
cause and redesign. The owner chooses it; with `--auto`, you do. Log it in `redesigns`.

## 5. Finish

Run `status`. It exits 0 only when the plan was agreed and the budget kept, the gate
passed at this commit, every confirmed defect is fixed, the last round of each part read
all of it at `medium` or above and confirmed no important defect, and only recorded fixes
came after. It judges what the passes have proved: one taken out of turn does not count,
and costs only itself.

Then tell the owner in a few lines: healthy or not, how many defects were fixed, any choice
worth knowing, and what was excluded. Save `report`, with every finding in full, as a file.
