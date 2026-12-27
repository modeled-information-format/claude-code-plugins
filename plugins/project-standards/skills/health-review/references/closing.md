# Closing a review

A review can always find one more thing. It ends when the owner has the facts and decides,
not when nothing is left to find. Never leave a review with only a list of what is open.

## Share the facts

In a few lines, with the saved report for the rest:

- how many defects were found and fixed, and that none is left unfixed
- the important defects of each round, in order, so that the owner sees whether they fall
- what the latest ones were: who could run into them, and what would happen
- which fixes no pass has looked at, and whether tests cover them
- for a change, the older defects that were listed and not fixed
- what was excluded or outside the scope, and any choice worth knowing
- the stack that the fixes will become: each group in a line with its number of files, and what one merge costs,
  as [pull-requests.md](pull-requests.md) says

## Give your judgement

Say which answer you recommend, and why. Weigh what a defect that is still hidden would
cost against what another pass costs. The next level in the table is not a reason.

| What you see | Recommend |
|---|---|
| The work is healthy, or a phase of a change has settled | Go ahead |
| The steps of a change are done, and only its last fixes are unread | Go ahead where tests cover those fixes. One more pass where one could lose data, open a security hole, or publish something wrong |
| Important defects are few or falling, and the latest are hard to reach or easy to undo | Go ahead |
| Normal use still runs into new defects, or one could lose data, open a security hole, or publish something wrong | More passes, with their number |
| Each round finds as many as the last, in the same place | A redesign, then more passes. Or hold, if the work is not worth it |

Do not call work unhealthy because the passes are used. Say what is proved and what is not.

## Ask once

Ask one question, with your recommendation first:

- **Go ahead:** the fixes become stacked draft pull requests, or the work moves on to its release. Name the
  push and the drafts in the question, so that one yes covers them. It does not cover the merge.
- **More passes:** say how many. Raise `bar.max_passes` if the budget does not hold them.
- **Hold:** the work stays as it is, and nothing is published.

Add the answer to `closings`, with the owner's own words. Go ahead and hold close the
review: suggest no other for that code. After more passes, `status` counts three new
rounds before it asks again. For a change, it names
one more full read of each slice, and at most one check of its fixes. With `--auto`, it does not ask after three rounds, only at
the end. If the owner is away, end with the question, and record nothing for them.
