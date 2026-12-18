// The session-start check: what it says for a missing, an old, and a current
// mif-mcp, and that it never fails a session.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { advice, output, probe, render } from "../hooks/check-server.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const hook = join(root, "hooks", "check-server.mjs");
const read = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));

/** A stand-in binary that prints `help` for `--help`, or exits `status`. */
function binary(help, status = 0) {
  const path = join(mkdtempSync(join(tmpdir(), "mif-mcp-")), "mif-mcp");
  writeFileSync(path, `#!/bin/sh\ncat <<'HELP'\n${help}\nHELP\nexit ${status}\n`);
  chmodSync(path, 0o755);
  return path;
}

const run = (command) =>
  spawnSync(process.execPath, [hook], { encoding: "utf8", env: { ...process.env, MIF_MCP_COMMAND: command } });

const CURRENT = "Usage: mif-mcp [OPTIONS]\n  --skills-dir <DIR>\n  --no-skills";
const OLD = "Usage: mif-mcp [OPTIONS]\n  --data-dir <DIR>";

test("a current server gets no advice", () => {
  assert.equal(advice(CURRENT), null);
  assert.equal(render(null), "");
  const result = run(binary(CURRENT));
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "");
});

test("a missing binary is named, with how to install it", () => {
  assert.equal(probe("/nonexistent/mif-mcp"), null);
  const result = run("/nonexistent/mif-mcp");
  assert.equal(result.status, 0);
  const context = JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(context.hookEventName, "SessionStart");
  assert.match(context.additionalContext, /not on PATH/);
  assert.match(context.additionalContext, /cargo install mif-mcp/);
});

test("a release from before skills is said to be one", () => {
  const result = run(binary(OLD));
  assert.equal(result.status, 0);
  const text = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
  assert.match(text, /before it served skills/);
  assert.match(text, /validation and search tools work/);
});

test("a binary that fails to run counts as missing, and the session goes on", () => {
  assert.equal(probe(binary(CURRENT, 3)), null);
  assert.equal(run(binary(CURRENT, 3)).status, 0);
});

test("with no override, the binary is found by name on PATH", () => {
  const env = { PATH: `${dirname(binary(OLD))}:/bin:/usr/bin` };
  const result = spawnSync(process.execPath, [hook], { encoding: "utf8", env });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /before it served skills/);
});

test("a check that cannot run says nothing", () => {
  // A command that is not text makes the spawn itself throw.
  assert.equal(output(42), "");
});

test("the plugin registers the one server and the one advising hook", () => {
  assert.deepEqual(read(".mcp.json"), { mcpServers: { "mif-mcp": { command: "mif-mcp", args: [] } } });
  const hooks = read("hooks/hooks.json").hooks;
  assert.deepEqual(Object.keys(hooks), ["SessionStart"]);
  const [entry] = hooks.SessionStart[0].hooks;
  // Exec form, so a plugin folder with a space in its path still runs.
  assert.equal(entry.command, "node");
  assert.deepEqual(entry.args, ["${CLAUDE_PLUGIN_ROOT}/hooks/check-server.mjs"]);
  assert.ok(entry.timeout <= 10);
  const manifest = read(".claude-plugin/plugin.json");
  assert.equal(manifest.name, "mif-mcp");
  assert.match(readFileSync(join(root, "README.md"), "utf8"), new RegExp(`\\b${manifest.version.replaceAll(".", "\\.")}\\b`));
});
