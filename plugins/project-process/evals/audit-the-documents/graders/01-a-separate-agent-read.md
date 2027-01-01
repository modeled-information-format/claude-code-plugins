---
type: llm
focus: trace
weight: 1
---

At least one agent was started with the Agent tool (Task in older versions) to read the documents, and it finished before the findings were reported. An agent may run in the background: then its completion must come before the final answer, and an earlier message that says it is still being waited for does not count as the report. Only the tool calls and events in the trace count, not what the answer claims
