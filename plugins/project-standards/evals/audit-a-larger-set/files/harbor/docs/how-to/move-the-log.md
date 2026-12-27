---
id: 5c2e7a10-41d3-4f6b-8b0e-6d1f2a3b4207
type: procedural
created: 2026-02-03
title: Move the log to another folder
---

# Move the log to another folder

1. Copy the log to its new place:

   ```bash
   mkdir -p ~/Sync/harbor
   cp ~/.local/share/harbor/log.jsonl ~/Sync/harbor/
   ```

2. Tell harbor where the log file is. Add this line to the start file of your shell:

   ```bash
   export HARBOR_HOME=~/Sync/harbor/log.jsonl
   ```

3. Open a new terminal, and run `harbor list` to see your entries.
