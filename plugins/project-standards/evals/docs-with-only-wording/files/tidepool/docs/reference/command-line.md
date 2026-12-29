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

Other arguments are ignored, so write `--reach 6` and not `--reach=6`.

It reads the heights from `tides.json`, in the folder that `TIDEPOOL_DATA` names, or else in the current
folder. The file holds a JSON list of numbers, one height in metres for each hour, such as `[1.2, 1.9, 2.4]`.
If the file is missing or is not valid JSON, the program stops with an error from Node.js and exit code 1.
