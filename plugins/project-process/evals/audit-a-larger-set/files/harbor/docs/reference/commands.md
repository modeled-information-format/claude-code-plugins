---
id: 5c2e7a10-41d3-4f6b-8b0e-6d1f2a3b4209
type: semantic
created: 2026-02-03
title: Commands
---

# Commands

## `harbor add TEXT`

| Option | Meaning |
|---|---|
| `--tag TAG` | A tag, stored in lower case. May be repeated |
| `--at DATE` | When it happened (default: now) |

## `harbor list`

Prints the newest entries first.

| Option | Meaning | Default |
|---|---|---|
| `--tag TAG` | Only entries with this tag | All |
| `--since DATE` | Only entries from this date on | All |
| `--limit N` | How many entries to print; 0 prints all | 50 |

## `harbor export`

| Option | Meaning | Default |
|---|---|---|
| `--format csv` or `json` | The form of the output | None: it is required |
| `--out FILE` | The file to write. A file that exists is not replaced | The terminal |
| `--force` | Replace a file that exists | Off |

## `harbor prune`

| Option | Meaning |
|---|---|
| `--before DATE` | Remove entries from before this date. Required |
| `--yes` | Remove them. Without it, harbor prints how many it would remove, and ends with exit code 3 |
