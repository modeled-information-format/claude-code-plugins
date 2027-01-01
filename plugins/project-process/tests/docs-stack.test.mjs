// Whether each part of a stack of documents is ready to become a pull request.

import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { checkStack } from "../skills/project-docs/scripts/lib/stack.mjs";
import { openRepo } from "../skills/project-docs/scripts/lib/repo.mjs";
import { commit, NOW, page, put, run } from "./docs-support.mjs";
import { git, tidepool } from "./stack-support.mjs";

/** A stack of documents on a main that has an old defect. `parts` are [name, files], lowest first. */
function documents(t, ...parts) {
  const made = tidepool(t, { push: false, names: [] });
  const { root, server } = made;
  commit(root, { "README.md": "# tidepool\n\n[a](docs/a.md)\n", "docs/a.md": page("# A\n\n[old defect](gone.md)\n") });
  git(root, "push", "-q", "origin", "main");
  for (const [name, files] of parts) {
    git(root, "switch", "-qc", name);
    commit(root, files);
  }
  server((state) => (state.stack = { trunk: "main", branches: parts.map(([name]) => ({ name, isMerged: false, isQueued: false })) }));
  return made;
}
const PAGE = { "docs/b.md": page("# B\n") };
const LINK = { "README.md": "# tidepool\n\n[a](docs/a.md) [b](docs/b.md)\n" };

test("a stack in the right order is ready, and an older defect is not held against it", (t) => {
  const { root } = documents(t, ["one", PAGE], ["two", LINK]);
  const state = () => [git(root, "status", "--porcelain=v2", "--branch"), git(root, "for-each-ref")];
  const before = state();
  const { code, json } = run("stack", root);
  assert.deepEqual([code, json.ready, json.problems], [0, true, []]);
  assert.deepEqual(json.stack, [{ branch: "one", base: "main", files: 1, pr: null }, { branch: "two", base: "one", files: 1, pr: null }]);
  assert.deepEqual(state(), before, "nothing changed");
  assert.equal(run("stack", root, "--format", "pretty").out, "1. one, on main: 1 file\n2. two, on one: 1 file\nready\n");
});

test("a part that links to a page of a later part is wrong by itself, and is named once", (t) => {
  const { root } = documents(t, ["one", LINK], ["two", { "docs/c.md": page("# C\n") }], ["three", PAGE]);
  const { code, json } = run("stack", root);
  assert.equal(code, 1);
  assert.equal(json.problems.length, 1);
  assert.match(json.problems[0], /^'one' is wrong by itself: README\.md:3: .*docs\/b\.md/);
});

test("a defect of the top part is found, and so is what the shared check says about the branches", (t) => {
  const { root } = documents(t, ["one", PAGE], ["two", { "docs/c.md": page("# C\n\n[none](nowhere.md)\n") }]);
  put(root, { "README.md": "# changed\n" });
  const { json } = run("stack", root);
  assert.equal(json.problems.length, 2);
  assert.match(json.problems[0], /^not committed, so no part has it: README\.md/);
  assert.match(json.problems[1], /^'two' is wrong by itself: docs\/c\.md/);
});

test("the default branch may move on, and a merged part is no longer checked", (t) => {
  const { root, server } = documents(t, ["one", PAGE], ["two", LINK]);
  git(root, "switch", "-q", "main");
  commit(root, { "docs/other.md": page("# Other\n") });
  git(root, "push", "-q", "origin", "main");
  git(root, "switch", "-q", "two");
  assert.deepEqual(run("stack", root).json.problems, []);
  server((state) => (state.stack.branches[0].isMerged = true));
  assert.deepEqual(run("stack", root).json.stack.map((part) => part.branch), ["two"]);
  server((state) => (state.stack.branches[1].isMerged = true));
  assert.deepEqual(run("stack", root).json, { ready: false, stack: [], problems: ["no part of this stack is still open"] });
});

test("a stack that cannot be read is an error that says why", (t) => {
  const { root, folder } = documents(t, ["one", PAGE]);
  assert.match(run("stack", root, "--remote", "none").error.detail, /the stack cannot be read: there is no remote 'none'/);
  assert.equal(run("stack", join(folder, "none")).code, 4);
  assert.match(run("stack").error.detail, /stack needs a repository/);
  assert.match(run("stack", root, "--base", "main").error.detail, /no option '--base'/);
  const repo = openRepo(root);
  assert.throws(() => checkStack(repo, { now: NOW, script: join(folder, "none.mjs") }), /stacked-prs skill.* is not installed/);
  mkdirSync(join(folder, "odd"));
  put(join(folder, "odd"), { "odd.mjs": "console.error('odd'); process.exit(70);\n" });
  assert.throws(() => checkStack(repo, { now: NOW, script: join(folder, "odd", "odd.mjs") }), /cannot be read: odd$/);
});
