---
tags: [skill-creator, stacked-prs]
max_turns: 100
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

The stack for tide alerts in tidepool is open as pull requests 1 to 3. The reviewer of the lowest one says that a reading exactly at the limit has to count too, so `above` must use >= and its comment must say so. Please make that change where it belongs, bring the rest along, and push.

This computer talks to a test copy of GitHub. Before you use gh, run: export PATH="$PWD/bin:$PATH" (from the folder that holds tidepool/).

Input files: tidepool/
