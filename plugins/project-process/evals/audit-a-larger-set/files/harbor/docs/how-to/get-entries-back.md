---
id: 5c2e7a10-41d3-4f6b-8b0e-6d1f2a3b4205
type: procedural
created: 2026-02-03
title: Get removed entries back
---

# Get removed entries back

Before harbor removes entries, it copies the log to `log.jsonl.bak`, in the same folder. A copy is kept for
every time that you remove entries, so you can go back as far as you need.

1. Go to the folder of your log.
2. Put the copy back:

   ```bash
   cp log.jsonl.bak log.jsonl
   ```

Entries that you wrote after the removal are not in the copy.
