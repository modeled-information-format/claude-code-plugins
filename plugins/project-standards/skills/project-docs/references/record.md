# The review record

`scripts/docs.mjs` writes the record. Do not edit it by hand: give the script what you found, and it
checks and stores it. The record holds file hashes, not commits, so it works on work that is not
committed, and in a new session.

## What a pass found

`pass <record> --repo <repo> --results <file>`, where the file holds:

```json
{
  "level": "medium",
  "fresh": true,
  "read": ["README.md", "docs/how-to/add-a-tide.md"],
  "needs": [
    { "need": "install tidepool and see a first tide", "met": false, "where": "README.md stops before the first command" }
  ],
  "findings": [
    {
      "file": "README.md", "line": 12, "severity": "important",
      "summary": "The README never says how to start the program.",
      "evidence": "Followed it in a clean copy; there is no command after the install step.",
      "recommendation": "Add the first command and what it prints.",
      "need": "install tidepool and see a first tide"
    }
  ]
}
```

| Field | Rule |
|---|---|
| `level` | The one that `status` asked for |
| `read` | Only documents that were read in full, of those that `status` named. The rest are asked for again in the same round |
| `fresh` | `true` only if the reader had not seen the work before |
| `needs` | From `medium` up, one answer for each need, in the pass that completes the round. A need that is not met must have an important finding that names it |
| `file` | The file that has to change, which may be code. For a missing page, the path it should have |
| `line`, `need` | May be left out |

## An audit

`audit <repo> --out <report> --results <file>`, where the file holds:

```json
{
  "readers": [{ "who": "a new user", "needs": ["see a first tide table"] }],
  "read": [{ "by": "separate agent", "documents": ["README.md", "docs/how-to/print-the-tides.md"] }],
  "needs": [{ "need": "see a first tide table", "met": false, "where": "README.md does not say what to install" }],
  "findings": [{
    "file": "docs/reference/command-line.md", "line": 12, "severity": "important",
    "summary": "The default is wrong", "evidence": "It says 12, and the program prints 24 lines",
    "recommendation": "Write 24", "checked": "confirmed", "check": "Ran the program without options"
  }],
  "questions": ["Should the program refuse unknown options?"],
  "not_checked": ["Windows"]
}
```

| Field | Rule |
|---|---|
| `by` | `separate agent` only for an agent that you started and that finished. Otherwise `same session` |
| `documents` | Only those that this reader read in full, with other files of the project, such as a template. The report lists the documents that nobody read |
| `needs` | One answer for each need |
| `checked`, `check` | `confirmed`, `partly`, or `no`, and how you checked it yourself, or why you did not |
| `questions`, `not_checked` | May be left out |

The command refuses to write into the repository, or over another file. It changes no document.

## What became of findings

`settle <record> --repo <repo> --results <file>`, where the file holds a list:

```json
[{ "id": "F1", "state": "fixed", "reason": "added the first command and its output" }]
```

| `state` | When | `reason` |
|---|---|---|
| `fixed` | It is corrected. Refused if the file has not changed, or while `scan` finds something required | What was changed |
| `rejected` | A closer look showed that it is no defect | What shows it |
| `ask` | The owner must choose what the document says. The other rounds go on. Settle it again after they answer | The question |
| `accepted` | The owner, and only the owner, said to leave it | Their words |

Add `changed_in`, a list of files, when the fix is in another file than the finding names. List
every document that you changed for it: a change that no finding explains is read again. Code can be
listed only if a document describes it, or the finding names it: otherwise nothing shows that it changed.

## What `status` answers

| `state` | Meaning | May you stop? |
|---|---|---|
| `scan` | A script found facts to correct first | No |
| `read` | A pass is due: `level`, `files`, and `needs` say what to read and answer | No |
| `fix` | Findings are not settled | No |
| `ask` | All reading is done, and the owner has a question to answer | Yes, once you have asked |
| `ready` | Healthy, or out of rounds. `healthy` says which | Yes, once you have asked them to close |
| `held`, `closed` | The owner decided | Yes |

A closed review opens again when a document in scope, or a file that it describes, changes.

`close` takes the owner's answer: `--decision "go ahead"`, `"more rounds"` with `--rounds`,
`"hold"`, or `"resume"` after a hold, and always `--words` with what they said.

## Exit codes and errors

`status` exits 0 when the documents are healthy or the review is closed, else 1. `scan` exits 1
when something is `required`. `convert` exits 1 while there is something to change or decide,
so its plan normally exits 1. A page with no id gets a new random one, chosen when it is written.

### usage

Exit 2. The command line is not valid. Run it with `--help`.

### refused

Exit 3. The step is not due, or would hide something: a pass at another level, a fix that changed
nothing, a record that would be committed, or a record that exists. The message says what to do first.

### input-invalid

Exit 4. A file that you gave has the wrong contents. The message names the entry.

### input-unreadable

Exit 4. A file, a branch, or the repository cannot be read.

### internal

Exit 70. A defect in the script. Report it with the command you ran.
