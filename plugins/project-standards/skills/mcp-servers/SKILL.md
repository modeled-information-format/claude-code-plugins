---
name: mcp-servers
description: The owner's standard for Model Context Protocol (MCP) servers - transport, tool names, how many tools, arguments, annotations, result size and shape, write safety, and errors. Use whenever designing, adding to, or reviewing an MCP server or tool, bundling one in a plugin, or deciding whether a capability should be an MCP tool, in any language.
argument-hint: "<the server or tool to design or review>"
---

# MCP servers

## Shape

- Standard input/output for a local server. Use HTTP only when a client cannot
  start the process, such as a server inside another application, or when many
  people share it. Local HTTP binds to `127.0.0.1`; shared HTTP needs OAuth.
- Rust with `rmcp` when the engine is Rust. TypeScript bundled to one file when
  it ships in a plugin.
- The server is a thin layer. The engine is a library that the command-line
  tool also uses.
- Log to standard error only: standard output is the protocol.

## Tools

- Name them `<server>_<verb>_<noun>` in snake_case, because names share one
  space with every other server.
- **Few tools with options, not one per ability.** Each definition costs several
  kilobytes of context in every session.
- The description says when to use it, what it returns, and which tool comes
  next.
- **Refuse an argument the tool does not have, and name it.** One that was
  ignored once returned an entire data set instead of a filtered one.
- Set all four annotations: `readOnlyHint`, `destructiveHint`,
  `idempotentHint`, `openWorldHint`.
- List tools in a fixed order and keep no state between calls.

## Results

- Bound every answer, 25,000 characters by default. Say what was left out and
  how to get the rest. Return a compact list, and full detail on request.
- Mark text that came from documents as untrusted data.
- Report failure with `isError: true` and a problem the model can act on (see
  `error-reporting`). "Nothing found" is an answer, not an error.
- **Text or structured results: ask the owner for each server.** Text reaches
  every client, and some clients passed the model only the structured part when
  a tool sent both. Structured data suits callers that are programs. Sending
  both risks the two disagreeing. Recommend one, record why, and test it through
  the real client.

## Writing

Read-only by default. Writes sit behind a separate switch that starts off. When
on: limit the rate, confirm anything destructive, and append each write to an
audit log with the time, client, action, target, and outcome.

## Testing

Test through a real client, not only by calling handlers. Assert that no tool
name collides, that unknown arguments are refused, and that the limit holds.
