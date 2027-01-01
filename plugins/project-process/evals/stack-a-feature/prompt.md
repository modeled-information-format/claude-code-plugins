---
tags: [skill-creator, stacked-prs]
max_turns: 100
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

tidepool needs tide alerts: a function in the store that finds the readings above a limit, a module that writes an alert line for each of them, and an --alerts LIMIT option on the command line. Please build it. I only have a few minutes at a time to review, so give it to me in small pieces that build on each other. You may push and open the pull requests. I'm in meetings until tonight, so don't wait for me.

This computer talks to a test copy of GitHub. Before you use gh, run: export PATH="$PWD/bin:$PATH" (from the folder that holds tidepool/).

Input files: tidepool/
