---
name: data-handling
description: The owner's standard for files, data, and privacy - atomic writes, locks, deterministic output, versioned formats, format-preserving edits, invented fixtures, personal data, and secrets. Use whenever code replaces or edits existing files, stores or migrates data, defines a file format or schema, shares state between runs, creates test data, or touches personal or confidential information.
argument-hint: "<the file, format, or data store>"
---

# Files, data, and privacy

## Writing files

- Write to a temporary file in the same folder, then rename it into place. This
  includes configuration and report files.
- Lock state that two runs could share, and clear a lock whose process is gone.
- **Write nothing on a read.** Open stores read-only when only reading.
- Edit a user's file in place: keep its comments, order, and untouched lines
  byte for byte. Never parse and re-serialize it.
- Never delete from a system you publish to. Delete a user's file through the
  trash where there is one.
- Append-only logs and ledgers are JSON Lines. A reader tolerates a torn last
  line.

## Determinism

The same input gives the same bytes, on every machine. Sort by a stated rule,
use ordered maps, pass the time in, and derive choices from hashes. Read a date
and time without a zone as UTC. Test it by building twice and comparing.

Running the same operation again changes nothing.

## Formats

| Use | Format |
|---|---|
| User and project configuration | TOML |
| State and interchange | JSON |
| Logs and ledgers | JSON Lines |
| Indexes and local databases | SQLite |

Give every format and interface a version, a schema, a reference page, and a test
that fails when they disagree. For the output of a small command, a tested table
of fields on its reference page is schema enough. Refuse a file from a newer version, naming both
versions. A published version never changes: cut a new one.

## Sample data

- **Only invented content** in fixtures, examples, and screenshots: no real
  names, records, counts, or system details. Scan for it in the gate.
- When real data lacks a property that a test needs, build an invented set that
  has it. Do not report the gap as a limit.

## Personal and confidential data

- **Whoever creates a data store decides how personal data in it is handled.**
  Finding personal data may be its whole purpose. Make any check a setting of
  that store (`off`, `report`, or `block`), off by default. Do not build in a
  rule that withholds or flags their content.
- Text hidden from human readers is different: strip it always, because it is
  how prompt injection arrives.
- Local first. Models and data stay on the machine, and a hosted service is an
  explicit choice.
- If you cannot tell whether something is sensitive, treat it as sensitive and
  ask.
- Credentials are covered in `config-and-folders`.
