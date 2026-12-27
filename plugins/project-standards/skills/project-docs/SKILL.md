---
name: project-docs
description: Establish, update, audit, improve, and clean up a project's documentation, with scripts that check facts first and judgment second. Pages are MIF documents (Diátaxis tutorials, how-to guides, reference, and explanation, decision records, runbooks, specifications, and more) in ISO 24495-1:2023 plain language. Reviews rise from low to high only while the findings call for it, and the owner closes them. Use when the user wants documentation written, set up, checked, reviewed, fixed, reorganized, or converted to MIF, asks whether the docs are still true or what a branch, feature, or release means for them, or finishes work that changes what a page describes. Not for reviewing code, and not for one wording question.
argument-hint: "[establish|update|audit|fix|improve|clean|review|resume <record>] [<folder>] [--base <branch or commit>]"
compatibility: Needs Git and Node 22 or later. Works better with mif-cli or the mif-mcp server, and runs without them. For any assistant that can read files and run commands.
---

# Project documentation

**Scripts decide what is a fact. You decide what needs judgment, and only after them.** Never
check by reading what `scan` has checked, and never call documents correct because `scan` found
nothing: it cannot tell whether a sentence is true.

Everything you write follows ISO 24495-1:2023, plain language: the documents, the report, and
**every reply to the owner**. Read [references/plain-language.md](references/plain-language.md)
before you write. No script can certify this, so do not claim that one did.

A project's own `AGENTS.md` and style guide win over this skill.

## The script

`scripts/docs.mjs` is in this skill's folder. Set `D` to its full path in each call.

```bash
node "$D" scan <repo> [--path PATH] [--base REF] [--advice]   # check; changes nothing
node "$D" convert <repo> [--path PATH] [--write]              # MIF front matter for docs/
node "$D" audit <repo> --out <report> --results <file>        # save an audit's report; see step 4
node "$D" init | status | pass | settle | close | report      # a review; see step 5
node "$D" stack <repo>                                        # each part by itself; see step 7
```

`required` findings are facts to correct. `advice` points at places to read. Use `--base` for
new work: it finds the documents that a change affects, also those that the change did not touch.
It includes work that is not committed. [references/checks.md](references/checks.md) explains each
check, how pages are ranked, and how to record an exception.

`focus` ranks the pages by how much the code they describe has changed since they were last edited.
That it cannot rank a page is no sign that the page is right.

## Choose the job

| The owner wants | Do |
|---|---|
| **establish**: documents where there are none, or few | Steps 1, 2, 3, and 7, then offer a review |
| **update**: documents that match new work | Steps 1, 2, 3 with `--base`, and 7, then offer a review |
| **audit**: to know what is wrong | Steps 1, 2, and 4. Change nothing |
| **fix**: what an audit or the owner found | Steps 1, 3, and 7. First check that each finding still holds. Then ask once, for all open decisions and for the groups of step 7. Before you publish, have one separate agent read the changed pages as a new reader, and another check each finding against the finished pages and the code, and look for new false statements |
| **improve**: better documents | Steps 1, 5, and 7, for the whole project or a folder |
| **clean**: fewer, tidier documents | Steps 1, 6, and 7 |
| **review**: finished work checked and fixed | Steps 1, 5, and 7, with `--base` for new work |

If they did not say, take the job their words fit. For a branch with work on it, use `--base` with the
default branch, and say so. A review can use much of the owner's plan: start one only when they ask.

## 1. Look first

1. Run `git status --short`, and tell the owner now which branch you work on. Leave the owner's unfinished work
   alone. Before you change files, follow the project's rules for branches.
2. Run `scan`. For new work, add `--base`, and read the change itself: `git log <base>..` for
   what was meant, and `git diff <base>` for what was done.
3. Read `docs/README.md`, the root README, and the project's rules for writing.

## 2. Agree who reads, and what for

Name each reader, and what they must be able to do: "a new user can install it and see a first result".
Take this from the project, and never invent a reader. Three to seven needs are enough for most projects. For new work,
name what a reader has to do differently because of it.

Show the owner the readers, the documents you propose, what you would leave out, and **the groups that
become stacked pull requests, with what they cost**, as step 7 says. Ask once. Then go on, unless only they know a fact.

Do not ask when the owner told you to decide, or when you only audit or correct pages that exist: say in the report what
you assumed. Offer no review to an owner who has declined one.

## 3. Write

Read [references/writing.md](references/writing.md): how to choose the type of document, where
its instructions are, and what MIF needs. **With several groups, start the stack first** (step 7). Then:

1. One need, one document, one type. Extend a page before you add one, and keep the shape of a
   page that works.
2. Take every fact from the code, a command you ran, or the owner. Leave out what you cannot
   confirm, and tell the owner what it was. Never describe planned work as present.
3. Write new pages under `docs/`, however small the project: a README cannot be a MIF document. Keep it
   to the first use and the links. Run `convert --write`, and decide what it lists as not settled.
4. Link each new page from `docs/README.md`, and from the page a reader comes from.
5. Run every command that you wrote down, where that is safe, with real values in place of
   examples. Say which ones you did not run.
6. Run `scan` until nothing is `required`, with the same options and then without `--base`. Report older
   defects on pages that the change does not affect, and leave them. Read the advice for your pages.

For new work, deal with each entry under `change`: correct the affected pages and each name under
`noted`, unless it tells readers about the change. For each file that no document names, decide whether a reader needs to know. Most internal files need no page.
Where an option was removed or renamed, run the old form, and document what a user now sees.

**A page says what the program does now.** When the code looks wrong, correct the page, leave the code alone, and ask.

## 4. Audit

Run `scan --advice`. Then have separate readers read the documents, those under `focus` first, at
the `medium` level, as [references/review.md](references/review.md) describes. Give them the needs
from step 2. Change no document. Check each important finding yourself, and group them by cause.
**An audit is finished when its report is a file.** Write the results as
[references/record.md](references/record.md) says, and run `audit`, with a place where the project keeps
its reviews, or else beside the repository. Give the owner its full path, and offer to **fix** what it found.

## 5. Review and fix

Read [references/review.md](references/review.md) first. A review repeats one round: a separate
reader reads, and you check each finding, fix, and scan. What the round found decides the next one:

| The round confirmed | Next |
|---|---|
| Three or more important defects | The same level again |
| One or two important defects | One level up |
| None, at `low` | `medium`, once |
| None, at `medium` or `high` | **Healthy. The owner closes it** |

```bash
node "$D" init <repo> --out <record> --readers <file> [--base REF] [--path PATH] [--rounds N]
node "$D" status <record> --repo <repo>
```

`init` starts the record, outside the repository, once the readers are agreed. From then on, **`status`
decides what comes next. Do not decide it yourself.** It names the level and the documents, and says
whether you may stop. With `resume`, start there. A review has at most three rounds for new work and
five for a project, unless the owner says otherwise.

## 6. Clean

Look for pages that nobody can reach, that repeat another, that describe what is gone, or that
mix two types. `scan --advice` lists candidates as `orphan-page`, `duplicate-text`,
`review-overdue`, and `mode-mismatch`.

1. List each page, what is wrong, and whether to keep, merge, move, or delete it. For a page to delete,
   say where its useful content goes, or why none of it is useful.
2. **Show the list and wait.** Delete and move only what the owner approved.
3. When you merge, move the content first, and delete the page after. Correct every link to it, and add
   a redirect if the site has them.
4. Never change an accepted decision record or a released changelog entry. Write a new record instead.
5. Run `scan` until nothing is `required`.

## 7. Deliver as stacked pull requests

**Unless told otherwise, the owner reviews small parts, and merges once.** This starts before you change a page: read
[references/pull-requests.md](references/pull-requests.md), and load the `stacked-prs` skill, which has the commands.

1. **Group** the work by what one person can judge together, usually a reader's task. Never one for each
   finding, and never everything in one. A single subject is one ordinary pull request, without a stack.
2. **Start the stack** when the groups are agreed, and write each group in its own part. Later fixes go into
   the part where they belong, not on top.
3. **Run `stack`** until it says `ready`: the parts are in order, and each is right by itself.
4. **Open drafts**, and give the owner the list. Merge **once**, and only with their yes to that.

## When you report

Start with what is different for the owner. Then say what you changed, what you did not check, and what is
still wrong. After an audit or a review, say who read the documents: how many separate agents, or you
yourself. Name no script, check, or level. **Ask for each decision with your question tool, if you have one.**
