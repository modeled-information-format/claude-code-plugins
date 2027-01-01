---
tags: [skill-creator, stacked-prs]
max_turns: 100
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Please start the work on tide alerts in tidepool as a stack of two. Call the first branch feat/tide-alerts: a function `above(readings, limit)` in src/store.mjs that finds the readings above a limit, with a test. Call the second feat/alerts-option: an --alerts LIMIT option that prints only those. You may push and open drafts when it is done.

This computer talks to a test copy of GitHub. Before you use gh, run: export PATH="$PWD/bin:$PATH" (from the folder that holds tidepool/).

Input files: tidepool/
