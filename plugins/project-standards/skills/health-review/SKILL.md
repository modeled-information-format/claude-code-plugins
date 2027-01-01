---
name: health-review
description: Bring a codebase or a change to an agreed health bar with runs of the built-in code-review skill that fix all they find and repeat only while important defects turn up, with slices, coverage proof, checked findings, and a written stopping rule. A review of a change, such as a feature or one phase of it, takes a counted number of steps, so that it always ends. Use when the owner wants a change, a phase, or the whole product reviewed and fixed, wants the design of a project still being built checked early, wants to resume such a review, or asks whether one is finished. Start it only when the owner has asked for it or told you to continue; otherwise suggest it once. Not for one ordinary pull request; use code-review for that.
argument-hint: "<repository, folder, or commit range> [--stage finished|building] [--steps all|phase|full] [--older important|all|list] [--passes N] [--auto] | resume <record> [--passes N] [--auto] | status <record>"
---

# Health review

**Review once at medium effort and fix everything it finds. Review again only if it found
an important defect. Work with only minor findings is healthy.** For a
change, such as a feature or a phase of one, read [references/changes.md](references/changes.md)
first: it takes at most six passes for each slice, and replaces step 2. The owner's rules:

- **Only important defects lead to another review.** Every part starts at `medium`. A round
  that confirms none is the last one, however many minor ones it found.
- **Every confirmed defect is fixed, whatever its severity**, which sets only the order of
  work. "Good enough" is no reason. In a change, `--older` says which older ones may wait.
- **Every review is closed by the owner.** Run `status` before you end any turn. While
  `may_stop` is false, do what `next` says; the only wait is for a running pass. When it
  says `ready`, share the facts and ask. The review serves the work, not itself.

Start it when the owner has asked for it or told you to continue. Otherwise, suggest it
once, as it can use much of their plan. With `resume`, run `status` and
go on; the record's `subject` names its worktree's folder. With `status`, run it, report all
that is open and each file that changed since a pass read it, and change nothing. `--passes N` sets the budget, used passes included; an N not above those means N more. With `--auto`, read [references/auto.md](references/auto.md) first.

## The record

One JSON file holds the scope, the passes, and every finding, so that a review survives
a new session. Keep it where the owner keeps reviews, outside the repository.
[references/record.md](references/record.md) has the fields; read it before you write.

```bash
H="${CLAUDE_PLUGIN_ROOT}/skills/health-review/scripts/health.mjs"
node "$H" init <repo> --out <record> [--path FOLDER]... [--base REF] [--stage STAGE] [--steps STEPS] [--older OLDER] [--passes N] [--behind-ok | --auto]
node "$H" coverage <record> --repo <repo> --slice NAME --commit <commit> --log <log> [--log <log>]...
node "$H" status <record> --repo <repo>
node "$H" moved <record> --repo <repo>      # after each rebase; see step 4
node "$H" report <record>
```

Set `H` again in each call; without `CLAUDE_PLUGIN_ROOT`, use this folder's. `init` refuses a checkout that is not a worktree, and a repository that is behind
its remote; give `--behind-ok` only when the owner chose to review it as it is.
`status` decides the next step and whether the review is finished. Do not decide it yourself.

## 1. Agree the bar

First tell the owner that you are preparing a plan, and that no review starts before it
is agreed (with `--auto`, shown).
Unless `--stage` says it, or the review is of a change, ask whether the project is finished or still being built. If it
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
3. Do the setup steps that CI does, then run the project's `gate` **and all its tests**, once (`testing`): `gate` alone runs none. Put both in `bar.gate.command`. If it fails, or there
   is none, put the repair you propose in the plan, and make it first once that is agreed.
4. Run `init`, then put each file in a slice, by component, of at most about 30 files or
   8,000 lines. Exclude a file only with a reason, such as "generated".
5. Put the slices where failure costs most first: security, data loss, releases.
6. With more than one slice, list in `seams` the files where they meet: shared types,
   commands, messages, and the callers of each.
7. Set `max_passes`, unless the owner gave it: four for each part, seams included. It is
   a limit, not a target. For fewer passes, take fewer slices.
8. **Stop.** Show the owner the slices, exclusions, gate, budget, and cost to merge. Say how the rounds go, as in
   step 2: the first level, what repeats or raises it, and that a round with only minor defects ends the review. Say when
   they will be asked to close it. Say in the first line where it departs from what they asked. Start no review until they agree.

## 2. Climb, part by part

Each round is one pass over the part, then steps 3 and 4. What the round confirmed
decides the next one:

| The round confirmed | Next, once all of it is fixed |
|---|---|
| Three or more important defects | The same level again |
| One or two important defects | One level up |
| No important defect, however many minor ones | **The part is healthy. Fix them, and stop** |

`xhigh` is the last level, so it repeats until it confirms no important defect. `max` and
`ultra` are the owner's to start, and so is one more level after a part is healthy. Finish
one part before the next, and take the seams last, as slice `(seams)`. Each cause that is fixed becomes one small
pull request in a stack: read [references/pull-requests.md](references/pull-requests.md) before the plan.

Run one pass at a time, with the slice's files or folder as the target:

```text
/code-review <level> --include-pre-existing --include-nits --max-findings all <target> (read every file whole, in ranges small enough that no output is cut off; change nothing)
```

- `--include-pre-existing` and `--include-nits`: without them, older defects and minor
  ones are left out, and they are to be fixed too.
- Not `--fix`: you make every fix yourself in step 4, once the finding is checked.

After each pass, run `coverage` with the commit it read and its log, which is the output
file named in its completion notice, and those of any reviewers it started. Put only the
files it proves were read in the pass's `read` list, and review only the others again. If
there is no log, say so.

Record every pass, incomplete ones too, since each counts against the budget. Tell the owner in a line or
two what it found and fixed, and how many passes are left; the list waits for the end. **A spent budget ends the passes, not the fixing**: fix everything
found, run `bar.gate.command`, then close.

## 3. Check every finding

These levels may report findings nobody has verified. Open the code and try to
disprove each one: look for a guard elsewhere, a setting that prevents it, a caller
that never does it. Run a small reproduction where you can. Mark it `confirmed` or
`rejected`, with the evidence; "minor" or "unlikely" does not reject a real defect.
Merge duplicates.

Then set the severity yourself, since it decides how far the review goes. It is `important` only if one
of these is true, and `evidence` says which: it loses or damages data, it opens a security hole, it
publishes something wrong, or it makes a main task fail or give a wrong result with no easy way around
it. Everything else is `minor`, also where normal use meets it: wording, display, a rare case, a missing
test, untidy code. Never lower one to end a review sooner, or raise one to extend it.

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
4. Commit each fix in the part of the stack that holds its cause, by itself, and put the commit in `fixed_in`. After
   a rebase, run `moved` before anything else. Never squash while the review runs. Then run `check` and the tests of what changed, not the gate: that waits for the close.
5. Go back to step 2.

After three rounds in a row at one level that each had to be repeated, look for the shared
cause and redesign. The owner chooses it; with `--auto`, you do. Log it in `redesigns`.

## 5. Close

`status` says `ready` when everything found is fixed and one of these is true: the work is
healthy, the passes are used, or three rounds at `medium` or above each found important
defects. A change is also ready when its steps are done. Healthy means that the last round of each part read all of it at `medium` or
above and confirmed no important defect, and that only recorded fixes came after.

Read [references/closing.md](references/closing.md). Save `report` as a file, share the
facts, say what you judge best, and ask the owner once: go ahead, more passes, or hold.
Record the answer in `closings`. Unless they chose more passes, the review is over. **If fixes go on to
pull requests, publish the stack that holds them, and check it first.**
