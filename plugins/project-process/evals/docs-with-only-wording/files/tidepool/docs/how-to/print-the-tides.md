---
id: 3f0a6c52-8f0e-4b57-9a51-0c7d5a1be101
type: procedural
created: 2026-01-10
title: Print the tides
---

# Print the tides

Run the program in the project folder, with the number of hours that you want:

```bash
node src/tidepool.mjs --reach 3
```

It prints one line for for each hour: the hour, and the height in metres. Without `--reach`, it prints 24.
The first hour is 0. To print your own heights, change `tides.json`, as
[Command line](../reference/command-line.md) describes. After the last height in the file, it starts again at the first one.
