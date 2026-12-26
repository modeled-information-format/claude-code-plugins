---
name: health-review
description: Bring a finished codebase or a large changeset to an agreed health bar with repeated runs of the built-in code-review skill that start at low effort, fix what they find, and raise the effort as findings diminish, with slices, coverage proof, checked findings, fixes for every confirmed defect, and a written stopping rule. Use when development is done and the owner wants the whole product reviewed and fixed, wants the design of a project still being built checked early, wants to resume such a review, or asks whether one is finished. Not for one ordinary pull request; use code-review for that.
argument-hint: "<repository, folder, or commit range> [--stage finished|building] [--passes N] [--auto] | resume <record> [--passes N] | status <record>"
disable-model-invocation: true
---

# Health review

**Start at low effort, fix everything it finds, and raise the effort only as the
findings diminish, until the subject is healthy.** These are the owner's rules:

- **No level is ever skipped.** Every part climbs `low`, `medium`, `high`, and, where
  the risk is high, `xhigh`. Nothing starts higher because it looks more efficient.
- **Every confirmed defect is fixed, whatever its severity.** A minor bug is a bug.
  Severity sets the order of work, not whether it is done. "Good enough" is no reason.
- **The review does not stop early.** Run `status` before you end any turn. While it says
  `may_stop` is false, do what `next` says and go on. "Not healthy yet" is work to do, not
  a result to report. The only wait is for a pass that is running in the background.

Only the owner starts this, as it can use much of their plan. With `resume`, run `status` on
that record and go on; the record's `subject` is the name of its worktree's folder. With `status`, run it, report, and change nothing. `--passes N` sets
the budget. With `--auto`, read [references/auto.md](references/auto.md) first: you answer
every question yourself.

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

Where `CLAUDE_PLUGIN_ROOT` is not set, use the `scripts/health.mjs` beside this
file. `init` refuses a checkout that is not a worktree, and a repository that is behind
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
     with no `--base`.
3. Do the setup steps that CI does, since a new worktree lacks fetched files. Then run
   the project's own gate, and fix it first if it fails. If there is none, propose one.
4. Run `init`, then put each file in a slice, by component. Keep a slice to about
   30 files or 8,000 lines, the most that one pass has been seen to read whole.
   Exclude a file only with a reason, such as "generated".
5. Mark a slice `high` risk where failure is costly: security, untrusted input,
   data loss, public interfaces, releases.
6. With more than one slice, list in `seams` the files where they meet: shared types,
   commands, messages, and the callers of each.
7. Set `max_passes`, unless the owner gave it: one pass for each level of each part (three
   for a normal slice and the seams, four for a high-risk slice), plus half as many for
   repeats. For fewer passes, take fewer slices, never fewer levels.
8. **Stop.** Show the owner the slices, exclusions, risks, gate, climb, and budget, and
   say what will count as finished: the conditions in step 5, in plain words. If any
   of it departs from what they asked for, say so in the first line. Start no review
   until they agree.

## 2. Climb, part by part

Each round is one pass over the part, then steps 3 and 4. What the round confirmed
decides the next one:

| The round confirmed | Next round, once all of it is fixed |
|---|---|
| Three or more important findings, below the top level | the same level again |
| Fewer than three, below the top level | one level up |
| Anything at all, at the top level, however many | review the fixes, at the top level |
| Nothing, at the top level | the part is done |

A `normal` slice tops out at `high`, a `high` risk one at `xhigh`. When the slices are
done, the seams climb the same way, as slice `(seams)`, up to `high`. `max` and
`ultra` are the owner's to start. **Pull requests are never stacked**: finish one part,
and have its fixes merged, before the next begins.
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
   with their words as the reason.
3. Add a test that fails without the fix. For a kind of defect that recurs, add a lint
   rule, or a line in the repository's `REVIEW.md`, which `/code-review` reads.
4. Run the gate. Commit, and put the commit in `fixed_in`.
5. Go back to step 2. After the top level, review the range of the last fixes at that
   level, as a pass of kind `fixes`.

After three rounds in a row at one level with an important finding, look for the shared
cause and redesign. The owner chooses it; with `--auto`, you do. Log it in `redesigns`.

## 5. Finish

Run `status`. It exits 0 only when the plan was agreed and the budget kept, the gate
passed at this commit, each part climbed every level in order and was read in full at
each, everything a round confirmed was fixed before the next, nothing has changed since
the last pass, and that pass confirmed nothing. Until then the review is not finished.

Then tell the owner in a few lines: healthy or not, how many defects were fixed, any choice
worth knowing, and what was excluded. Save `report`, with every finding in full, as a file.
