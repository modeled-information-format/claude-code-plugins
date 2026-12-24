---
name: error-reporting
description: The owner's standard for errors that people and agents can act on - RFC 9457 problem details, stable type URIs, suggested fixes, exit codes, and message wording. Use whenever defining an error type, writing or reviewing an error message, returning a failure from a command, API, or MCP tool, mapping exceptions to output, or documenting errors, in any language.
argument-hint: "<the error, file, or tool>"
---

# Error reporting

Every failure that leaves a program is an RFC 9457 problem. On a terminal a
person sees the message and what to do next; anywhere else a machine gets the
JSON. Both come from the same value, so they cannot disagree.

```json
{
  "type": "https://<project-site>/reference/errors/config-invalid/v1",
  "title": "Configuration is not valid",
  "status": 400,
  "detail": "unknown key 'formt' in /home/ana/.config/tool/config.toml",
  "exit_code": 4,
  "retry_after": null,
  "suggested_fix": {
    "description": "rename 'formt' to 'format', or remove the line",
    "applicability": "maybe_incorrect"
  },
  "code_actions": []
}
```

```text
Error: unknown key 'formt' in /home/ana/.config/tool/config.toml
  Fix: rename 'formt' to 'format', or remove the line
```

**A single script** with no documentation of its own needs only the second form,
`Error:` and `Fix:`, on standard error, and the right exit code. Leave the
argument parser's own usage messages alone. Use the JSON form
for anything that other programs call or that has reference pages.

| Field | Rule |
|---|---|
| `type` | `<base>/<slug>/<version>`, or a page address with `#<slug>`. Stable: callers branch on it. A changed meaning is a new version |
| `title` | The same for every occurrence of the type |
| `status` | The closest HTTP status, even in a command-line tool |
| `detail` | This occurrence. Exactly the error's own message |
| `instance` | Only when this occurrence has an id that can be looked up, such as a request id in the log: `urn:<tool>:<slug>:<id>`. RFC 9457 defines it as one occurrence, so never the same value for a whole type |
| `exit_code` | From the table in `cli-design` |
| `retry_after` | Always present: seconds, or null when retrying will not help |
| `suggested_fix` | What to do, with `applicability`: `machine_applicable`, `maybe_incorrect`, `has_placeholders`, or `unspecified` |
| `code_actions` | Edits a tool could apply, each with `title`, `kind`, `applicability` |

Add fields for what the caller needs, such as `path` or `key`. Mark a fix
`machine_applicable` only when it is certain.

## A page for each type

Each type URI opens a page, or a section of one page while there are few, in the
project's own reference documentation: URI, status, exit code, what raises it,
message, cause, fix. With no site, use the file's address in the repository. The
address is permanent, so confirm the owner and repository name before the first
release. Test that every slug in
the code has a page and every page has a slug. Without that test the pages go
missing: it has happened.

## Wording

- Say what was wrong, name the thing, then say what to do next.
- Quote the offending value or path. For a bad choice, list the valid ones.
- Lower case, no final period, no blame, no "please", no "an error occurred".
- Never include a secret, or private content the caller did not supply.

## Structure in code

- One error type per module or crate, not a shared one for everything. Callers
  match on it. Share the envelope, not the errors.
- Map each variant to its problem in one exhaustive place.
- Keep the cause. Do not flatten it to a string early.

## Findings are not errors

A check that finds problems worked. Collect all its findings, report them
together, and exit 1. Stop early only when the check itself cannot go on. "No
results" is an answer, not an error.
