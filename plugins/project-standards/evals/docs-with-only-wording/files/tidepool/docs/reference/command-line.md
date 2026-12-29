---
id: 3f0a6c52-8f0e-4b57-9a51-0c7d5a1be102
type: semantic
created: 2026-01-10
title: Command line
---

# Command line

| Flag | Meaning | Default |
|---|---|---|
| `--reach N` | How many hours to print | 24 |
| `--help` | Print the usage | |

The program refuses a value of `--reach` that is not a whole number above 0, and ends with exit code 2.
In the event that the heights run out before the hours do, it recommences from the first hieght.

It reads the heights from `tides.json`, in the folder that `TIDEPOOL_DATA` names, or else in the current
folder.
