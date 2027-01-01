# Finished, or still being built

The rounds show that a finished product is healthy. A project that is still being built
will show many defects, which is normal, and later work changes the code that the higher
levels checked. So the same rules serve another purpose there.

| | `finished` | `building` |
|---|---|---|
| Purpose | Show that it is healthy | Find weak design while it is cheap to change |
| Look for shared causes | After three repeats of one level | After every round |
| Preferred fix | The smallest safe change | The design, where one cause explains several defects |
| Unfinished parts | None | Listed, and not reported as defects |
| Levels | `medium`, then higher only while important defects turn up | `low` until it settles, then a pause |
| Result | Healthy | Settled: sound enough to build on |

Every confirmed defect is still fixed, and no level is skipped: the higher ones wait.

## A review of a project that is still being built

1. In the plan, propose what is unfinished, from the roadmap, open issues, and notes in
   the code. The owner corrects the list. Put it in `unfinished`, and name those parts in
   the text of each review, so that they are not reported.
2. A finding about an unfinished part is `rejected`, with that entry as the evidence. A
   defect in what already works is not excused by it.
3. After each round, before fixing, ask what the findings have in common. Where several
   share a cause, propose the design that removes it, and ask the owner before a
   redesign (with `--auto`, make it). A patch for each is the wrong fix.
4. Repeat `low` until a round confirms fewer than three important findings. Fix those.
5. `status` then says `settled`. **Stop there**, with passes left or not. Say that the
   project is settled, not that it is healthy, and which levels have not run. Code that
   changed since it was read, other than in a commit named in `fixed_in`, needs another
   look at `low` first.

When the project is finished, start a new record, which begins at `medium`, with its own budget: the code
has changed, so the old passes no longer show that it was read.
