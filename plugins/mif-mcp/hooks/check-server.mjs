#!/usr/bin/env node
// Advises, never blocks. At session start, says so when the mif-mcp binary
// this plugin starts is missing, or is a release from before it served
// skills. Says nothing when the binary is fine. Every failure of the check
// itself exits 0 with no output, so a broken check never delays a session.

import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const INSTALL =
  "Install it with `cargo install mif-mcp`, or take an attested release binary from " +
  "https://github.com/modeled-information-format/mif-rs/releases and put it on PATH, " +
  "then restart the session.";

/**
 * What running `mif-mcp --help` showed: `{ state: "missing" }` when there is
 * no such binary, `{ state: "failed" }` when it is there but did not answer
 * (a non-zero exit, a signal, or no answer in five seconds), and
 * `{ state: "ran", help }` otherwise.
 */
export function probe(command) {
  const result = spawnSync(command, ["--help"], { encoding: "utf8", timeout: 5000 });
  if (result.error?.code === "ENOENT") return { state: "missing" };
  if (result.error || result.status !== 0) return { state: "failed" };
  return { state: "ran", help: result.stdout };
}

/**
 * The advice for a session, or `null` when there is nothing to say.
 * `found` is what `probe` returned. A server that serves skills has the
 * `--no-skills` flag, which holds for every release that does, whatever its
 * number.
 */
export function advice(found) {
  if (found.state === "missing") {
    return `mif-mcp plugin: the \`mif-mcp\` binary is not on PATH, so its server did not start and none of its tools or skills are available. ${INSTALL}`;
  }
  if (found.state === "failed") {
    return "mif-mcp plugin: `mif-mcp` is on PATH, but `mif-mcp --help` failed or took longer than five seconds, so this check could not tell whether it serves skills. If its tools are missing from this session, run `mif-mcp --help` in a terminal to see why.";
  }
  if (!found.help.includes("--no-skills")) {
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

// Run only when started as a script, not when a test imports it. Comparing
// paths works on every supported Node; `import.meta.main` needs 24.2.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(output(process.env.MIF_MCP_COMMAND || "mif-mcp"));
  process.exit(0);
}
