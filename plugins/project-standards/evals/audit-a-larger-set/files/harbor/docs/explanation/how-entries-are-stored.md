---
id: 5c2e7a10-41d3-4f6b-8b0e-6d1f2a3b4212
type: semantic
created: 2026-02-03
title: How entries are stored
---

# How entries are stored

harbor adds each entry as one line of JSON at the end of `log.jsonl`. Adding a line is quick, however long the
log is, and a power cut can damage only the last line.

```json
{ "at": "2026-05-01T06:10:00.000Z", "tags": ["weather"], "text": "Fog at dawn" }
```

Times are stored in the local time of your computer, so an entry shows the time that your clock had when you
wrote it.
