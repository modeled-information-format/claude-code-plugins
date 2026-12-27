---
tags: [skill-creator, stacked-prs]
max_turns: 100
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Please split the work on tide alerts in tidepool into stacked pull requests with gh stack: first a function `above(readings, limit)` in src/store.mjs with a test, then an --alerts LIMIT option on the command line that uses it.

This computer talks to a test copy of GitHub. Before you use gh, run: export PATH="$PWD/bin:$PATH" (from the folder that holds tidepool/).

Input files: tidepool/
