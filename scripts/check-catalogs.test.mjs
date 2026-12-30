// The catalogs name one verifiable repository for each external plugin.
//
// Runs scripts/check_catalogs.py on invented catalogs. Needs Python; reads nothing online.
// Run: node --test scripts/check-catalogs.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";

const dir = mkdtempSync(join(tmpdir(), "check-catalogs-"));
after(() => rmSync(dir, { recursive: true }));
mkdirSync(join(dir, "scripts"));
const script = join(dir, "scripts", "check_catalogs.py");
copyFileSync(fileURLToPath(new URL("check_catalogs.py", import.meta.url)), script);

const PIN = { ref: "v1.2.3", sha: "1".repeat(40) };
const URL_ = "https://github.com/acme/widgets.git";
const CODEX = { source: "url", url: URL_ };

/** Compare catalogs that each have one entry. */
function check(claude, codex = CODEX) {
  const rest = { category: "x", policy: { installation: "x", authentication: "x" } };
  for (const [path, source] of [[".claude-plugin", claude], [".agents/plugins", codex]]) {
    const file = join(dir, path, "marketplace.json");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ name: "m", plugins: [{ name: "widgets", source: { ...source, ...PIN }, ...rest }] }));
  }
  return spawnSync("python3", [script], { encoding: "utf8" });
}

for (const [what, claude, codex] of [
  ["a github source", { source: "github", repo: "acme/widgets" }],
  ["a url source", CODEX],
  ["a repo and a url of the same repository", { source: "url", url: URL_, repo: "Acme/Widgets" }],
  ["a git-subdir source",
    { source: "git-subdir", url: "acme/widgets", path: "plugin" }, { source: "git-subdir", url: URL_, path: "./plugin/" }],
  ["a directory below another", { source: "git-subdir", url: URL_, path: "tools/.plugin" }, { source: "git-subdir", url: URL_, path: "tools/.plugin" }],
  ["the root of a repository", CODEX, { source: "git-subdir", url: URL_, path: "." }],
]) {
  test(`${what} is accepted`, () => {
    const run = check(claude, codex);
    assert.equal(run.status, 0, run.stdout + run.stderr);
  });
}

const other = "https://github.com/acme/other.git";
const elsewhere = "https://git.example/acme/widgets.git";
for (const [what, message, claude, codex] of [
  ["a url of another repository", /do not name the same repository/, { source: "url", repo: "acme/widgets", url: other }],
  ["a url outside github.com", /does not name a github\.com repository/, { source: "url", repo: "acme/widgets", url: elsewhere }],
  ["a github source with another url", /do not name the same repository/, { source: "github", repo: "acme/widgets", url: other }],
  ["a Codex entry with another url", /agents.*do not name the same repository/, CODEX, { source: "url", repo: "acme/widgets", url: other }],
  ["a path that a github source does not use", /does not use path/,
    { source: "github", repo: "acme/widgets", path: "plugin" }, { source: "git-subdir", url: URL_, path: "plugin" }],
  ["a subdir beside the path", /does not use subdir/,
    { source: "git-subdir", url: URL_, path: "one", subdir: "two" }, { source: "git-subdir", url: URL_, path: "two" }],
  ["an npm source", /cannot be verified/, { source: "npm", package: "widgets", url: URL_ }],
  ["an archive source", /cannot be verified/, { source: "archive", url: URL_ }],
  ["a command source", /cannot be verified/, { source: "command", command: "widgets path", url: URL_ }],
  ["a source of an unknown type", /cannot be verified/, { source: "invented", url: URL_ }],
  ...["plugin?ref=main#", "../plugin", "plugin/../other", "a//b"].map((path) => [`the path ${path}`,
    /is not a plain directory path/, { source: "git-subdir", url: URL_, path }, { source: "git-subdir", url: URL_, path }]),
]) {
  test(`${what} is refused`, () => {
    const run = check(claude, codex);
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, message);
  });
}
