# The checks

`scan` runs these without judgment. A `required` finding is a fact to correct, and makes `scan`
exit 1. `advice` names a place to look at, and may be right as it is.

| Check | Level | Finds |
|---|---|---|
| `link-target` | required | A relative link that opens nothing |
| `link-anchor` | required | A link to a heading that the page does not have |
| `path-removed` | required | A path in code marks that Git shows was deleted or renamed |
| `command-missing` | required | `npm run`, `just`, or `make` with a task that no task file defines |
| `name-removed` | required | With `--base`: a command to copy uses a flag, setting, or definition that the change removed and no code has now |
| `name-noted` | advice | With `--base`: the same name in a sentence, a table, or an example that is no shell command. Read every line that it lists: correct it, unless it tells readers about the change. `change` lists them under `noted`. So are commands that the script cannot recognize: those after a `#` prompt and, in a block with `$` prompts, later lines of a loop, an open quote, or a here-document |
| `placeholder` | required | Unfinished text, such as a to-do mark |
| `mif-fields` | required | A page without a valid `id`, `type`, or `created` |
| `mif-schema` | required | A page that `mif-cli` refuses. Runs only where `mif-cli` is installed |
| `mif-duplicate-id` | required | Two documents with one id |
| `mif-relationship` | required | A relationship that leads to no document |
| `name-undocumented` | advice | With `--base`: a new flag or setting that no document names |
| `changelog-unchanged` | advice | With `--base`: code changed, and the changelog did not |
| `path-unknown` | advice | A path in code marks that is not in the repository, and never was |
| `orphan-page` | advice | A page that no other document links to |
| `duplicate-text` | advice | The same paragraph of 25 words or more in two places |
| `review-overdue` | advice | A page whose own MIF review period has ended |
| `heading-order` | advice | A heading that skips a level |
| `mode-mismatch` | advice | A `diataxis_type` that differs from the page's folder |
| `long-sentence` | advice | More than 30 words |
| `long-paragraph` | advice | More than 120 words |
| `long-section` | advice | More than 450 words with no heading |
| `wordy-phrase` | advice | A phrase with a shorter equal, or a filler word |
| `vague-link` | advice | Link text such as "here" |
| `unexplained-acronym` | advice | A short form that the page does not spell out |

## Which documents

Markdown in any `docs` folder, Markdown in the root, and each folder's README. Samples, tests,
templates, and hidden folders are left out. Files that Git ignores are too.

Changelogs, decision records, specifications, and plans describe another time, so they are not held
to what the code is now. Their links and MIF fields are still checked, except that decision records
and changelogs need no MIF.

## How a change is followed

With `--base`, a document is affected when it changed, when it names or links to a changed file, or
when it names a flag, setting, or definition in a changed line. `change.unmentioned` lists changed files
that no document names. This follows names only. It cannot see that behavior changed while every
name stayed the same, so always read the change too.

## How pages are ranked

`focus` gives each page a score from the last 2,000 commits. It counts the commits that changed what
the page describes since the page was last edited: a file it names, or the file that defines a
function or flag it names. The first line of the commit message sets the weight.

| Commit | Weight |
|---|---|
| A breaking change, marked with `!` or `BREAKING` | 5 |
| `feat:` | 3 |
| `fix:`, `perf:`, `revert:`, `security:` | 2 |
| Any other message | 1 |
| `style:`, `chore:`, `build:`, `ci:`, `test:`, `docs:`, `deps:` | 0 |

A name that more than a quarter of the documents use is the project's vocabulary, and is not followed.

Each `required` or `name-noted` finding on the page adds 3, except the `mif-` ones: missing fields do not mean that the
text is out of date. An edit to the page in a `style`, `chore`, `build`, `ci`,
`test`, or `deps` commit does not count as care for it, because such commits often change every page at
once. A page whose text has changes that are not committed counts as edited now; new front
matter alone does not. A review reads the pages in
this order.

Changelogs, decision records, specifications, and plans are not ranked by what changed since, because
they tell of their own time.

A rank says where to look first, and never that a page is right. It is weaker where commit messages are
vague, and in a shallow copy, which `focus.shallow` reports. A review still reads every page in
scope.

## Exceptions

When a `required` finding is right as it is, such as a path in an example, record it in
`.config/project-docs/exceptions.json`, with the owner's agreement:

```json
[
  { "check": "path-removed", "path": "docs/how-to/move-a-file.md", "text": "src/old.mjs", "reason": "the example is about a removed file" }
]
```

`text` is part of the finding's message. Do not use an exception to get past a defect.

## What no check covers

Whether a statement is true, whether a reader can follow a page, links to other sites, and links
from a site's root such as `/docs/`. `scan` counts the last two under `not_checked`: the site's
own build or a link checker must test them.
