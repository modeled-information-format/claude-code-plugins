#!/usr/bin/env node
// Advises, never blocks. At session start, says so when the mif-mcp binary
// this plugin starts is missing, or is a release from before it served
// skills. Says nothing when the binary is fine. Every failure of the check
// itself exits 0 with no output, so a broken check never delays a session.

import { spawnSync } from "node:child_process";

const INSTALL =
  "Install it with `cargo install mif-mcp`, or take an attested release binary from " +
  "https://github.com/modeled-information-format/mif-rs/releases and put it on PATH, " +
  "then restart the session.";

/** What `mif-mcp --help` printed, or `null` when the binary cannot be run. */
export function probe(command) {
  const result = spawnSync(command, ["--help"], { encoding: "utf8", timeout: 5000 });
  if (result.error || result.status !== 0) return null;
  return result.stdout;
}

/**
 * The advice for a session, or `null` when there is nothing to say.
 * `help` is what `probe` returned. A server that serves skills has the
 * `--no-skills` flag, which holds for every release that does, whatever its
 * number.
 */
export function advice(help) {
  if (help === null) {
    return `mif-mcp plugin: the \`mif-mcp\` binary is not on PATH, so its server did not start and none of its tools or skills are available. ${INSTALL}`;
  }
  if (!help.includes("--no-skills")) {
    return `mif-mcp plugin: the installed \`mif-mcp\` is a release from before it served skills. Its validation and search tools work; the document-genre skills and the whole-directory tools do not. ${INSTALL}`;
  }
  return null;
}

/** The hook's output for `message`: empty when there is nothing to say. */
export function render(message) {
  if (message === null) return "";
  return `${JSON.stringify({
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: message },
  })}\n`;
}

/** The hook's whole output for `command`; empty if the check itself fails. */
export function output(command) {
  try {
    return render(advice(probe(command)));
  } catch {
    return "";
  }
}

// `import.meta.main` needs Node 24.2 or later; on an older Node the hook
// prints nothing, which is its answer for any failure of the check.
if (import.meta.main) {
  process.stdout.write(output(process.env.MIF_MCP_COMMAND || "mif-mcp"));
  process.exit(0);
}
