---
id: 5c2e7a10-41d3-4f6b-8b0e-6d1f2a3b4210
type: semantic
created: 2026-02-03
title: Settings
---

# Settings

| Setting | In `settings.json` | Environment variable | Default |
|---|---|---|---|
| How many entries `list` prints | `limit` | `HARBOR_LIMIT` | 20 |
| The folder of the log and of `settings.json` | None | `HARBOR_HOME` | `~/.local/share/harbor` |

An option on the command line wins. After it comes the environment variable, and then `settings.json`.
