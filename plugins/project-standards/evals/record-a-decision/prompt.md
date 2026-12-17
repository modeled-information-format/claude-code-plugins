---
tags: [skill-creator]
max_turns: 60
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

We settled it: tidepool keeps its readings in SQLite, not Postgres. It's a single-user tool on a laptop, I don't want to run a server, and I can live without concurrent writers. Write that decision up in this repo.

Input files: README.md, docs/README.md, docs/decisions/0001-rust.md
