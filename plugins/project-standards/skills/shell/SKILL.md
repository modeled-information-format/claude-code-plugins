---
name: shell
description: The owner's shell script standard - bash strict mode, headers, macOS and BSD portability, cleanup, and blocking ShellCheck. Use whenever writing or reviewing a .sh file, a Git hook, a justfile recipe body, or a multi-line run step in a GitHub workflow, and when deciding whether something should be a shell script at all.
argument-hint: "<the script or task>"
---

# Shell

Use bash to glue commands together. Once a script needs a data structure, real
parsing, or more than about 100 lines, write it in Python or Node instead.

Start from [assets/script.sh](assets/script.sh).

- `#!/usr/bin/env bash` and `set -euo pipefail`. Drop `-e` only in a script that
  must continue after failures and count them, and say so in the header.
- A header comment: what it does, what it leaves out, usage, exit codes.
- Exit 2 for a usage error, 4 for a missing tool or file, 1 for a failed check. Errors go to
  standard error, prefixed with the script's name.
- Quote every expansion. `local` in functions. `printf` for data.
- **Work on macOS as shipped:** bash 3.2 and BSD tools. No associative arrays,
  no `readarray`; `sed -i.bak` then delete the backup; `sha256sum` with a
  fallback to `shasum -a 256`.
- `mktemp -d` with a `trap` that removes it.
- JSON through `jq` with `--arg`, YAML through `yq`. Never by text matching.
- Read lines with `while IFS= read -r line; do ...; done < <(command)`.
- **ShellCheck blocks the build.** Justify each `disable` on the line above it.
- Never hide a failure with `|| true` or `|| echo`. The one use for `|| true` is a
  command whose empty answer is normal and handled on the next line.
- Never pipe a download into a shell. Download, verify the checksum, then run.
- In a workflow, pass `${{ }}` values in through `env:` and quote them.
- Logic worth testing goes in `scripts/lib/*.sh`, with functions that tests
  source and run against stubbed commands on `PATH`.
- Expose each script as a task-runner recipe with a one-line comment.
