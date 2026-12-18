# mif-mcp

The [`mif-mcp`](https://github.com/modeled-information-format/mif-rs/tree/main/crates/mif-mcp)
server as a Claude Code plugin, and nothing else. It registers the server; the
server brings the tools and the skills.

- **Tools:** validate a MIF document or a whole directory, prove a lossless
  round trip, convert to and from JSON-LD, ingest and search a corpus, and check
  that a document set links only to its own members.
- **Skills:** the mif-docs document-genre skills (ADR, Diátaxis, PRD, runbook,
  and the rest), delivered by the server over the MCP skills extension.

It is meant to replace the [`mif-docs`](https://github.com/modeled-information-format/mif-docs-plugin)
plugin, which ships the same skills as files. Until it does, install one or the
other: `mif-docs` registers the same server, so both together start it twice.

## What it does not do

`mif-docs` has parts with no equivalent here yet:

- its guard hook, which blocks a write of a non-conformant document. With this
  plugin nothing checks a document unless `validate_mif_document` is called;
- its provenance and taxonomy hooks;
- four skills that run node scripts: `audit-docs`, `mif-provenance`,
  `mif-to-pdf`, and `svg-charts`.

## Install

The plugin starts a `mif-mcp` binary from your PATH. It downloads nothing.

```bash
cargo install mif-mcp
claude plugin marketplace add modeled-information-format/claude-code-plugins
claude plugin install mif-mcp@modeled-information-format
```

An attested release binary from the
[mif-rs releases](https://github.com/modeled-information-format/mif-rs/releases)
works as well; verify it with `gh attestation verify` before putting it on PATH.

The skills and the whole-directory tools need `mif-mcp` 0.17.0 or later, the
first release that serves skills. Run `mif-mcp --help`: one that does lists
`--no-skills`.

Release 0.18.0 adds two interactive views, of a document set's links and of
search results, in clients that show MCP Apps. It also marks a problem as an
error, refuses an argument a tool does not have, and serves the skills of
mif-docs v0.12.0, each with its own copies of the pages it links to.

Release 0.18.1 reads a document saved with Windows line endings or a byte
order mark. Release 0.18.0 reports every such document as having no
frontmatter, so on Windows use 0.18.1 or later.

## The project folder

The server works on one project folder: relative paths resolve against it, its
store is the default, and a tool that writes a file refuses a path outside it.
Claude Code starts the server in the session's folder, so that folder is the
project and nothing needs setting. To fix the server to another folder, set
`MIF_PROJECT_DIR` in your environment before starting the session. The server's
instructions name the folder it is using.

## The session-start check

One hook runs when a session starts. It says so when `mif-mcp` is not on PATH, or
is a release from before it served skills, and is silent otherwise. It advises
and never blocks. When `mif-mcp` is there but `--help` fails or takes more than
five seconds, it says that instead of calling it missing.

The check needs `node` on PATH, any maintained release. It runs in Claude Code.
Codex registers the server from this plugin but does not run the check.

Version 0.1.3.
