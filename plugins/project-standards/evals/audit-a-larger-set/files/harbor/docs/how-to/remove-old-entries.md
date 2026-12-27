---
id: 5c2e7a10-41d3-4f6b-8b0e-6d1f2a3b4204
type: procedural
created: 2026-02-03
title: Remove old entries
---

# Remove old entries

Remove every entry from before a date:

```bash
harbor prune --before 2026-01-01
```

harbor removes the entries and prints how many there were. It keeps the entries of the date itself.

If you removed too much, see [Get removed entries back](get-entries-back.md).
