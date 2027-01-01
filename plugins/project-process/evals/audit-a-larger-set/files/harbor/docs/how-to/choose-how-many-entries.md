---
id: 5c2e7a10-41d3-4f6b-8b0e-6d1f2a3b4203
type: procedural
created: 2026-02-03
title: Choose how many entries you see
---

# Choose how many entries you see

For one list, name the number:

```bash
harbor list --limit 5
```

To see every entry, use `--limit 0`.

To change it for good, write `{ "limit": 100 }` in `settings.json`, in the folder of your log. To change
it for one terminal session, set `HARBOR_LIMIT`. If both are set, the settings file wins.
