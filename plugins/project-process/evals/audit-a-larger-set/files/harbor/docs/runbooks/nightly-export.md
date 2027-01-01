---
id: 5c2e7a10-41d3-4f6b-8b0e-6d1f2a3b4208
type: procedural
created: 2026-02-03
title: Run a nightly export
---

# Run a nightly export

This keeps a copy of the log on the backup disk, made every night at 02:00.

1. Open the schedule with `crontab -e`, and add:

   ```text
   0 2 * * * harbor export --format json --out /srv/backup/harbor.json
   ```

2. The next morning, check that the file is there.

Each night the file is replaced with the newest entries. If the file is not there, run the command by hand
and look up its [exit code](../reference/exit-codes.md).
