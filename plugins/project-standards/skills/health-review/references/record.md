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
    "gate": { "command": "npm run check", "passed_at": "<full commit>" }
  },
  "excluded": [{ "path": "src/generated/", "reason": "generated from the schema" }],
  "slices": [{ "name": "storage", "risk": "high", "files": ["src/store.ts"] }],
  "seams": [],
  "unfinished": [],
  "choices": [],
  "redesigns": [],
  "merges": [],
  "passes": [
    {
      "id": "P1", "slice": "storage", "kind": "review", "level": "low",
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
| `base` | Set for a changeset: only files changed since it left this branch or commit are in scope. `init` keeps a branch by name, so merging that branch in later adds nothing to the scope. Where it is a commit, update it after such a merge. A file that a later fix changes for the first time joins the scope then; add it to a slice, and only later passes have to read it |
| `bar.agreed` | The date the owner agreed the plan, or that an `auto` review showed it and started; else `null` |
| `bar.stage` | `finished`, or `building` for a project that is not; see [stages.md](stages.md) |
| `bar.by` | `owner` where the owner agrees the plan and answers questions, `auto` where they started it with `--auto` |
| `bar.max_passes` | How many passes the owner agreed to. Only the owner raises it |
| `bar.gate.passed_at` | The commit at which the gate last passed |
| `commit`, `fixed_in`, `head` | Always the full hash. `status` names a short one, a branch, `HEAD`, or a commit that no longer exists |
| `excluded[].path` | A file, or a folder ending in `/` |
| `slices[].files` | Files in scope, each in one slice. Links, submodules, and binary files are never in scope. `status` names an entry that is not in scope, such as a deleted file; remove it |
| `slices[].risk` | `normal` climbs to `high`; `high` climbs to `xhigh` |
| `seams` | The files where slices meet; needed when there is more than one slice |
| `unfinished[]` | Only with `building`: each part that is known to be missing or incomplete, in a few words |
| `choices[]` | Each choice made in the owner's place, as `about` (a finding's id, or a few words), `chosen`, and `passed_over`, the other way it could have gone. Whole sentences. They stay if the owner later wants to be asked again |
| `redesigns[]` | One entry for each redesign that `status` asked for after three poor rounds: `after`, the id of the last pass of those rounds, and `chosen`, what was decided. The count of three starts again after it |
| `merges[]` | One entry for each merge of a part's fixes, so a part that was fixed again after its merge has two, and a branch that held the fixes of two parts has one for each: its `slice`, the `head` of its branch, and the `commit` that the merge put on the default branch |
| `passes[].slice` | A slice's name, or `(seams)` for the pass where slices meet |
| `passes[].kind` | `review` for a round over the whole slice, `fixes` for a last look at the fixes made after the top level |
| `passes[].level` | `low`, `medium`, `high`, `xhigh`, `max`, `ultra` |
| `passes[].prior` | `true` for a pass run before the plan was agreed. It is kept for its findings only: it uses no budget and proves no level. Leave it out otherwise |
| `passes[].read` | The files that `coverage` proved were read. For `fixes`: the files changed in the range that the pass read |
| `findings[].severity` | `important` or `minor`. It sets the order of work and the climb, never whether a defect is fixed |
| `findings[].check` | `unchecked`, `confirmed`, `rejected`; the last two need `evidence` |
| `findings[].decision` | `fix` for every confirmed defect, with `fixed_in`. `pending` while the owner chooses how to fix an important one; never for a minor one, and never with `auto`. `accept` only when the owner said to leave it, with their words in `reason`; the finding then no longer counts towards the climb |

List passes in the order they ran. `status` checks the climb from that order: every part
starts at `low`, skips no level, is read in full at each, has everything a round
confirmed fixed before the next, and goes up only after a round that confirmed fewer
than three important findings. A `fixes` pass comes only after the top level, and the
points where slices meet after every slice. `status` reports any other step. Each rule
is held to what had run by then: a file missed at one level cannot be made up after the
part went up. A pass counts as part of the round before it when it only makes up for
files that one missed, or when it read the same commit. A repeat that did not read every
file adds to the round before it, and does not replace it. Once the top level has run,
each fix needs a later look at that level: a `fixes` pass that read every file the fix
changed, or a round that read the whole part, if the fix changed it.

After three rounds in a row at one level that each confirmed an important finding,
`status` asks for the design to be questioned: by the owner, or, where `bar.by` is `auto`,
by you, with the redesign you chose in `choices`. Either way, log it in `redesigns`, so
that `status` goes on to the next pass.

## How coverage is proved

`coverage` compares each file's lines, as they were at `--commit`, with the text that
the reviewer's tools returned, as recorded in the log. A file counts as read when at
least 95% of its distinct lines are there, and of the lines that no other file in the
slices holds. So a near-copy of a file that was read does not count, and an exact copy
does. It proves that the reviewer was shown the text, not that it thought about it. A
`fixes` pass usually reads only the changed parts, so use its list of changed files, not
this command.

The log is Claude Code's own and its format may change. If `coverage` finds no
tool output in it, it fails rather than report that nothing was read.

## Exit codes and errors

`status` exits 0 when healthy and 1 when not. `next` is the one thing to do now, and
`may_stop` says whether the turn may end here. It may where the owner has to answer
first, about the plan or how to fix an important defect. Otherwise it never does with a
finding unchecked or a confirmed defect unfixed, even when the passes are used. A defect
whose `fixed_in` names a wrong commit counts as unfixed, and so does one left without
the owner's words. Where a step was taken out of turn, no later pass makes up for it:
`next` finishes the climb, then says that the record cannot become healthy. A project
still being built is never healthy: `settled` says when to pause, and `later` marks what
waits until then. `coverage` exits 0 when each file of the slice was read and 1 when one
was not. The rest are errors.

### usage

Exit 2. The command line is not valid. Run it with `--help`.

### refused

Exit 3. `init` never overwrites a record: resume that one, or name another file. It
also refuses a checkout that is not a linked worktree: add one with `git worktree
add`. It refuses a record inside the worktree, unless Git ignores it. And it refuses a
repository that is behind its remote's default branch, as last fetched. Ask the owner to
sync it, or give `--behind-ok` if they chose not to. It only warns when a remote has no default branch to compare with; fetch it and look.

### input-unreadable

Exit 4. The record, the log, or the repository cannot be used. The message names
the field or file to correct.

### internal

Exit 70. A defect in the script. Report it with the command you ran.
