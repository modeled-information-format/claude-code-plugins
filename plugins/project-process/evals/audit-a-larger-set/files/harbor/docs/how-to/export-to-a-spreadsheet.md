---
id: 5c2e7a10-41d3-4f6b-8b0e-6d1f2a3b4206
type: procedural
created: 2026-02-03
title: Export to a spreadsheet
---

# Export to a spreadsheet

1. Write the entries to a CSV file:

   ```bash
   harbor export --format csv --out entries.csv
   ```

2. Open the file in your spreadsheet program. It has three columns: the time, the tags, and the text.
3. To split the tags of an entry, use the comma as the separator.
