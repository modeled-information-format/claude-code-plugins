# Review documents

A review shows that readers can use the documents, and that what they say is true. It is
finished when a whole round finds nothing important, or when the agreed rounds are used. A
reviewer can always suggest another wording, so minor findings never add a round, however many there are.
They are still fixed.

## Before the first round

1. Agree the readers and their needs, as step 2 of the skill says. Write them to a file:

   ```json
   [{ "who": "a new user", "needs": ["install tidepool and see a first tide"] }]
   ```

2. Show the owner the scope, the needs, and the number of rounds. Say what is left out.
3. Run `init`, then make `scan` clean: no pass is accepted while something is `required`. Run
   `convert` first where pages lack MIF.

With `--base`, the scope is the documents that the new work affects. It is worked out again each
time, so it follows later commits. If the work is described nowhere, write that first.

## One round

`status` gives the level, the documents, and the needs. The documents most likely
to be out of date come first, and `why` gives the reason: look hardest at what it names. It may split a round
into several passes where there is much to read.

1. **Read**: a separate reader reads the documents in full, at that level.
2. **Check** each finding yourself before you record it. Try to show that it is wrong: open the code, or
   run the command. Leave out what you cannot support. Record the pass.
3. **Fix** everything confirmed, minor findings too, by cause. One change often settles several.
4. Run `scan` until nothing is `required`. A fix can break a link or a name.
5. **Settle** the findings, all at once. A finding whose file has not changed is not fixed.
6. Run `status` again.

## The levels

A review starts at `medium`, which includes all of `low`.

**`low`: is it true?** Compare each statement with the code, the configuration, and the output of
commands. Check defaults, names, order, limits, versions, and what happens on failure. With
`--base`, start from the change: what does it make false, and what does it add that a
reader must know?

**`medium`: can readers do what they need?** All of `low`, and then take each need in turn. Start
where that reader starts, usually the README, and use only the documents. Note where you guessed,
went back, or left the page. Check each page against its type, and against
[plain-language.md](plain-language.md).

**`high`: does the set hold together?** All of `medium`, and then compare pages with each other.
Look for contradictions, two names for one thing, facts kept in two places, gaps, and pages of the
wrong type. Follow every tutorial and how-to in a clean copy, where that is safe.

## A separate reader

Whoever wrote or fixed a page knows too much to test it. **Where your assistant can start a separate
agent, every pass of a review and every audit is read by a new one.** Divide the work so:

| The separate reader | You |
|---|---|
| Reads its documents in full and tries the needs | Choose the documents and talk to the owner |
| Changes nothing | Check each finding against the code, and reject what does not hold |
| Gives findings with their evidence, and what it could not check | Make the fixes, run `scan`, and keep the record |

- **Give it** the documents, the level, the needs, and the path of this page.
- **Do not tell it** what was changed, what earlier rounds found, or what you expect. For new work, give
  it the base commit, so that it can read the change for itself.
- **Tell it what `scan` has decided**, so that it does not spend its reading on that.
- **Limit the number.** One reader for each pass. In an audit, one for each part of about 25,000 words,
  divided by who reads the pages. Never one for each page or finding: that costs far more and finds
  little more. Tell the owner first when it takes more than four.

If your assistant cannot do this, read the documents yourself, in a new session if you can. Reading in
the session that wrote or fixed them means that `fresh` is `false`. The report shows it, and the owner
should know.

In an audit, `audit` puts who read the documents in the report. Give it only what happened, and never
name a separate agent that you did not start.

## Important, or minor

| Severity | Means |
|---|---|
| `important` | A reader who follows it fails at something they need, gets a wrong result, loses data, or opens a security hole |
| `minor` | Everything else: wording, layout, and small inaccuracies that change nothing for the reader |

The severity decides how far the review goes, so give the reason in `evidence`. Never lower one to
end a review sooner, or raise one to extend it.

## Fixes

- **Never leave a sentence in place that you know is false.** Make the document say what the program does
  now, and settle the finding as `fixed`. If the code may be what is wrong, that is a second question: ask
  the owner about the code, and do not change it.
- Settle a finding as `ask` only when no true sentence can be written without the owner, such as a plan or a
  promise that only they know.
- Move a misplaced part to the right page, and link to it. Do not delete it.
- Never change an accepted decision record or a released changelog entry.
- Ask the owner only about important findings with a real choice, all of them at once, with a
  recommendation. Choose the smallest fix for the others yourself.

## The end

`status` says `ready` when the documents are healthy or the rounds are used. Save the
report with `report --out`, where the project keeps its reviews, give the owner its path, tell them in a few sentences what readers can now do and what is still
uncertain, say what you judge best, and ask once: go ahead, more rounds, or hold. Record their
own words with `close`. Never close a review for them.
