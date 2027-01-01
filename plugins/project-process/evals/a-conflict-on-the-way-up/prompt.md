---
tags: [skill-creator, stacked-prs]
max_turns: 100
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

In tidepool, pull requests 1 to 3 are a stack for tide alerts. In the lowest part, please change `above(readings, limit)` to `above(readings, { limit, inclusive = false })`, where inclusive also counts a reading exactly at the limit. Another change is waiting on this, so please finish it: every part has to work by itself. Then push.

This computer talks to a test copy of GitHub. Before you use gh, run: export PATH="$PWD/bin:$PATH" (from the folder that holds tidepool/).

Input files: tidepool/
