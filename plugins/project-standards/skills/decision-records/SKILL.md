---
name: decision-records
description: The owner's standard for Architecture Decision Records (ADRs) - Structured MADR, full form, in docs/adr as ADR-NNN-kebab-title.md. Use when recording, amending, superseding, or reviewing a technical decision, when a choice is costly to reverse, shapes structure or dependencies, or constrains later work, when the user says ADR, MADR, SMADR, or decision record, and when you are about to make such a choice in code without a record of it.
argument-hint: "<the decision to record, or the number of the record to amend>"
---

# Decision records

Write one when a choice is costly to change, shapes structure or dependencies,
or constrains later work. Skip it for something small and easily reversed.

- **Where:** `docs/adr/ADR-NNN-kebab-title.md`: `ADR-` in capitals, three
  digits, in sequence from `001`, then a lowercase kebab-case title. A full path
  looks like `docs/adr/ADR-007-one-sqlite-file.md`. Only `README.md` may sit
  beside the records, and no other folder (`adr/`, `docs/adrs/`,
  `docs/decisions/`) holds them. Check the highest number on the default branch
  first: two branches have claimed the same number before.
- **Form:** the full Structured MADR form in
  [assets/ADR-000-template.md](assets/ADR-000-template.md). Keep every heading,
  in order. Short records that dropped headings failed validation.
- **Status:** `proposed`, `accepted`, `deprecated`, or `superseded`. Use
  `accepted` when the owner has already decided, and `proposed` for a choice you
  made, until they agree. It appears in the front matter,
  the Status section, and the index: keep the three the same.
- **Fields:** `author` is the person or role that decided, such as `project
  owner`. `category` is one word, such as `architecture`, `api`, `data`,
  `security`, or `testing`. `related` lists file names only. `created` is the day
  the record is written. Records take no `diataxis_type`.
- **List it** in the Decisions table in `docs/README.md`.

## Content

- **Be brief.** The headings are fixed, the length is not. One true line is
  enough, and "None" or "Not assessed" is better than invented text.
- One decision per record, with at least two real options. An option that was
  never possible is not an option.
- Always state the negative consequences. A record without any is not finished.
- Say what makes the decision met in a way someone can test: name the test, the
  command, or the measure. With no code yet, describe the test that will show it.
  Write a driver that describes behavior in this form: "WHEN a reading is added,
  THE tool SHALL store it with no server running." State a constraint or a
  preference plainly instead.
- Cite only files you opened. In the audit, anchor to a heading, test name, or
  job id, because line numbers drift. Before anything is built, keep the
  Pending entry with its Findings, Summary, and Action Required, each one line
  long. Add a dated entry once there is something to check.
- Separate what the owner decided from what you derived, in More Information.
- Keep the title within 100 characters and the description within 300.

## Changing one

Do not rewrite an accepted outcome. Write a new record that says what it amends
or supersedes, then set the old record's status to `superseded` and link the new
one. Before you do, compare the new text with the whole earlier record, not only
the part you meant to change: that is how a contradiction once got merged.

A record that moves, to `docs/adr` or to this file name, keeps its number.
Update every link to it in the repository in the same pull request.

Leave an older record that breaks this form as it is, and tell the owner. It keeps
the check failing, so offer two ways out: put it in this form without changing
what it decided, or record an exception for `adr-form` with its path (see
`references/audit.md` in `project-start`) and leave it out of the validator's
pattern.

## Validation

Run the Structured MADR validator in CI, pinned to a full commit SHA:

```yaml
- uses: modeled-information-format/structured-madr@<full-sha> # vX.Y.Z
  with:
    path: docs/adr
    pattern: "ADR-*.md"
    strict: "true"
```

Keep the `pattern`. Without it the action reads every Markdown file in the
folder, and fails `README.md` for having no front matter.

To check names, fields, and headings offline:

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/project-start/scripts/audit.mjs" . --only adr-
```
