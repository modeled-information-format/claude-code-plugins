# The health review record

`init` writes the file. Edit it as the review goes on; `status` reads it and never
writes. An unknown value is an error, so a typing mistake cannot pass for health.

```json
{
  "version": 1,
  "subject": "tidepool",
  "paths": ["src"],
  "base": null,
  "bar": {
    "agreed": "2026-01-15",
    "stage": "finished",
    "by": "owner",
    "max_passes": 5,
    "check": { "command": "npm run check", "passed_at": "<full commit>" },
    "gate": { "command": "npm run gate && npm test", "passed_at": "<full commit>" }
  },
  "excluded": [{ "path": "src/generated/", "reason": "generated from the schema" }],
  "slices": [{ "name": "storage", "files": ["src/store.ts"] }],
  "seams": [],
  "unfinished": [],
  "choices": [],
  "redesigns": [],
  "closings": [],
  "passes": [
    {
      "id": "P1", "slice": "storage", "level": "medium",
      "commit": "<full commit>", "read": ["src/store.ts"]
    }
  ],
  "findings": [
    {
      "id": "F1", "pass": "P1", "file": "src/store.ts", "line": 42,
      "severity": "important",
      "summary": "A failed write leaves half a file.",
      "failure": "The disk fills during a save, and the next start cannot read it.",
      "check": "confirmed", "evidence": "Reproduced with a full disk image.",
      "decision": "fix", "reason": null, "fixed_in": "<full commit>"
    }
  ]
}
```

| Field | Values |
|---|---|
| `paths` | Folders or files in scope; empty means the whole repository |
| `base` | Set for a changeset: only files changed since it left this branch or commit are in scope. `init` keeps a branch by name, so bringing that branch in later, by a rebase and `moved`, adds nothing to the scope. Never merge it into a stack, which has to stay linear. Where `base` is a commit, or the fixes are on one branch without a stack and you did merge, update it afterwards. A file that a later fix changes for the first time joins the scope then; add it to a slice, and only later passes have to read it |
| `bar.agreed` | The date, as YYYY-MM-DD, on which the owner agreed the plan, or that an `auto` review showed it and started; else `null` |
| `bar.stage` | `finished`, or `building` for a project that is not; see [stages.md](stages.md) |
| `bar.steps` | Only for the review of a change: `all`, `phase`, or `full`; see [changes.md](changes.md). `init` sets it with `--base`. A record that has a base but no `bar.steps` was made before 0.5.0, and follows the rounds below |
| `bar.older` | Only with `bar.steps`: which defects from before the change are fixed here, `important`, `all`, or `list` for none |
| `bar.by` | `owner` where the owner agrees the plan and answers questions, `auto` where they started it with `--auto` |
| `bar.max_passes` | How many passes the owner agreed to. Only the owner raises it |
| `bar.check` | The quick level, which `status` asks for after each batch of fixes. Leave its `command` at `null` where the project has one command for everything: `status` then asks for the gate each time |
| `bar.gate.command` | The project's `gate` and all its tests, since `gate` alone runs none: `just gate test`, or `npm run gate && npm test` |
| `bar.gate.passed_at` | The commit at which the gate last passed. With a `bar.check`, `status` asks for it only when nothing else is open. After a failure, it has passed once the failed step, those that the fix touched, and those not yet run have passed |
| `bar.gate.none` | `true` where the project has no gate, which ends the review before its first pass. Leave it out otherwise |
| `moved[]` | Only `moved` writes it, after a rebase: which commits took the place of others, as `same`, with the same change, or `changed`, and which are `lost`. A pass keeps the commit that it read; `fixed_in` changes to the new name |
| `commit`, `fixed_in` | Always the full hash. `status` names a short one, a branch, `HEAD`, or a commit that no longer exists |
| `fixed_in` | The one commit that holds the whole fix. If more turns out to be needed later, the fix had a defect: record that as a finding of its own, under the last pass in the list, so that no pass before it is judged by a defect nobody knew of |
| `excluded[].path` | A file, or a folder ending in `/` |
| `slices[].files` | Files in scope, each in one slice. Do not move files between slices, or take in an excluded one, once a pass over the slice has run: the passes would count as not having read them. A file that a fix created, or changed for the first time in a changeset, does go into an existing slice. Any other file that is taken in later goes into a slice of its own, and the points where slices meet are then reviewed again. Links, submodules, and files that are binary or saved as UTF-16 (any file with a NUL byte) are never in scope, and neither are files that a changeset deletes. `init` names the last three kinds: save a source file as UTF-8, and look for what still needs a deleted one. `status` names an entry that is not in scope, such as a deleted file; remove it |
| `seams` | The files where slices meet; needed when there is more than one slice |
| `unfinished[]` | Only with `building`, or for a phase of a change: each part that is known to be missing or incomplete, in a few words |
| `choices[]` | Each choice made in the owner's place, as `about` (a finding's id, or a few words), `chosen`, and `passed_over`, the other way it could have gone. Whole sentences. They stay if the owner later wants to be asked again |
| `redesigns[]` | One entry for each redesign that `status` asked for after three repeats: `after`, the id of the last pass of those rounds, and `chosen`, what was decided. The count of three starts again after it |
| `closings[]` | One entry for each time the owner answered the closing question: `after`, the id of the last pass, `commit`, the code they were asked about, `on`, the date, `decision`, which is `go ahead`, `more passes`, or `hold`, and `words`, what they said. Never write one for them |
| `passes[].slice` | A slice's name, or `(seams)` for the pass where slices meet |
| `passes[].level` | `low`, `medium`, `high`, `xhigh`, `max`, `ultra` |
| `passes[].kind` | Only with `bar.steps`: `review`, `fixes`, or `full`, as `status` names it. Otherwise `review`, or left out |
| `passes[].prior` | `true` for a pass run before the plan was agreed. It is kept for its findings only: it uses no budget and proves no level. Leave it out otherwise |
| `passes[].read` | The files that `coverage` proved were read |
| `findings[].severity` | `important` where it loses or damages data, opens a security hole, publishes something wrong, or makes a main task fail or give a wrong result with no easy way around it; otherwise `minor`, also where normal use meets it. Set it when you check the finding, with the reason in `evidence`. Only important ones lead to another round. It decides what follows a round, never whether a defect is fixed |
| `findings[].origin` | Needed with `bar.steps` once a finding is `confirmed`: `change`, `fix`, or `older`. An older one never decides what comes next |
| `findings[].check` | `unchecked`, `confirmed`, `rejected`; the last two need `evidence` |
| `findings[].decision` | Needed once a finding is `confirmed`; otherwise leave it out, or `null`. `fix` for every confirmed defect, with `fixed_in`. `pending` while the owner chooses how to fix an important one; never for a minor one, and never with `auto`. `accept` only when the owner said to leave it, with their words in `reason` and the date they said so in `accepted_on`; the finding then no longer counts towards what follows, and `status` lists it under `accepted` each time. `list` only with `bar.steps`, for an older defect that `bar.older` leaves for separate work |

List passes in the order they ran. `status` works out from them what has been proved, and
so what comes next.

The next three paragraphs are for a review of a codebase. For a change, `status` counts the
steps in [changes.md](changes.md).

**A round** is the passes at one level that together read the whole part. A pass adds to
the round before it when it read the same commit, or read only some files while that round
was incomplete. A file that a fix moved before the round had read it still has to be read. A pass that read the whole part after fixes is a new round. After a complete
round, a look at only some files is judged by what that look confirms.

**What follows a round** depends on the important defects it confirmed. Three or more: the
same level again. One or two: one level up, or `xhigh` again. None: the part is
done, and the minor fixes made after it need no further look. The first round is at `medium`, or
at `low` where the project is still being built. In a record from before 0.8.0 that began at
`low`, `medium` follows a clean `low`. A file
that changed in any commit other than a recorded fix does, and so does one whose reviewed
commit has left the branch, after a reset for example. It is enough to read that file at
the same level. Where such a commit deleted a file, read what used it, at that level.
Its `read` list
holds the files that were read for it, also where the slice itself has no file left: run
`coverage` on each slice that holds such files, and take those that it lists as read. A
pass that read nothing is no such look. A commit that undoes a recorded fix counts as such
a commit too, and so does a merge that changed a file in scope. After a rebase and `moved`, a commit with the same
change is the same commit; one whose change became another, or that is gone, counts as such a commit.

**A pass that was not the next step does not count**, and `status` lists it with the reason.
The reasons are a skipped level, an earlier defect that was still unfixed, a round that had
not read everything, a level other than the last or the one above it once the climb had
ended, the points where slices meet before every slice was done or where there is only one
slice, or a commit that Git no longer has. It costs a pass and spoils nothing: run the pass that `next` names.
What it found still has to be fixed. A round at `max` or `ultra` is the owner's, and
changes nothing about what comes next.

After three rounds in a row at one level that each had to be repeated, `status` asks for
the design to be questioned: by the owner, or, where `bar.by` is `auto`, by you, with the
redesign you chose in `choices`. Either way, log it in `redesigns`, so that `status` goes
on to the next pass.

## How coverage is proved

`coverage` compares each file's lines, as they were at `--commit`, with the text that
the reviewer's tools returned, as recorded in the log. A file counts as read when at
least 95% of its distinct lines are there, and of the lines that no other file in the
slices holds. So a near-copy of a file that was read does not count, and an exact copy
does. A file with no line of its own, such as a copy with one line removed, counts only
when the Read tool opened it, or an exact copy of it. If it is reported as not read,
review it again and say to open it with that tool. The answer marks such a file with
`needs_read_tool`. Coverage proves that the
reviewer was shown the text, not that it thought about it.

For a change, only the lines that the change added count, or, with `--since`, those added
after that commit. A diff that shows them is enough. Where a change only took lines out, or
added none that is found in that file alone, the file's own diff or the Read tool has to
have shown it. A file that is as it was at `--since` is listed under `not_changed` until a pass
opens it; that matters only where `status` names it.

The logs are Claude Code's own and their format may change. If `coverage` finds no
tool output in any of them, it fails rather than report that nothing was read. One log
without any gets a warning.

## Exit codes and errors

`status` exits 0 when healthy and 1 when not. `next` is the one thing to do now, and
`may_stop` says whether the turn may end here. It may where the owner has to answer
first, about the plan or how to fix an important defect. Otherwise it never does with a
finding unchecked or a confirmed defect unfixed, even when the passes are used. `ready`
is true once everything found is fixed and the owner is to be asked how to close: the work
is healthy, the passes are used, or, without `auto`, three rounds of a part at `medium` or
above found important defects since they were last asked. `closed` holds the answer that
closed it, and `status` exits 0 after `go ahead` too. Another pass, or a change to a file
in the slices, opens it again. A defect whose `fixed_in` names a wrong commit counts as unfixed, and so does one left without
the owner's words. A project still being built is never healthy: `settled` says when to
pause, and `later` marks what waits until then. A phase of a change is `settled` too, but there the owner is asked to close it. `coverage` exits 0 when each file of the slice that was in scope at that commit was read,
and 1 when one was not. With `--since`, it leaves the files under `not_changed` out of that,
and exits 1 when nothing is left: none of those files was read. It lists the others under `not_there`: check those for typing
mistakes. The rest are errors.
`moved` exits 0 when each commit has the same change as before, and 1 when it names one that `changed` or was `lost`.
Nothing is wrong with the record then: run `status`, which says what has to be read again.

### usage

Exit 2. The command line is not valid. Run it with `--help`.

### refused

Exit 3. `moved` refuses while a rebase is not finished or work is not committed. `init` never overwrites a record: resume that one, or name another file. It
also refuses a checkout that is not a linked worktree: add one with `git worktree
add`. It refuses a record inside the worktree, unless Git ignores it. And it refuses a
repository that is behind its remote's default branch, as last fetched. Ask the owner to
sync it, or give `--behind-ok` if they chose not to. It only warns when a
remote has no default branch to compare with; fetch it and look. It also warns when it had
to guess the default branch. It compares with `origin`
where there is one, and warns when another remote, such as the source of a fork, is ahead.

### input-unreadable

Exit 4. The record, the log, or the repository cannot be used. The message names
the field or file to correct.

### internal

Exit 70. A defect in the script. Report it with the command you ran.
