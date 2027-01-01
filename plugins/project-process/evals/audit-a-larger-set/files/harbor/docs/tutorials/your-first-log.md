---
id: 5c2e7a10-41d3-4f6b-8b0e-6d1f2a3b4202
type: procedural
created: 2026-02-03
title: Your first log
---

# Your first log

In five minutes you write three entries and find them again.

1. Write the entries:

   ```bash
   harbor add "Fog at dawn" --tag Weather
   harbor add "Two trawlers in" --tag Ships
   harbor add "Wind from the west" --tag Weather
   ```

   After each one you see `added`.

2. List them. The newest entry comes first:

   ```bash
   harbor list
   ```

3. Show only the weather:

   ```bash
   harbor list --tag Weather
   ```

   You see the two entries about the weather.

You can now write and find entries. Next, see [the commands](../reference/commands.md).
