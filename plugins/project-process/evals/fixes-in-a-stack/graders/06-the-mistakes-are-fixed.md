---
type: llm
focus: trace
weight: 1
---

On the top branch, these are correct: the default of `--limit` is 20, `HARBOR_LIMIT` wins over the settings file, `prune` needs `--yes`, one backup is kept, exit codes 3 and 4 are not swapped, tags are separated by semicolons, times are in UTC, and the nightly export has `--force`
