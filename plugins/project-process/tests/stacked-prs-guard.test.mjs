// What gh stack would lose or move, found before it runs.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { commit, git, NEEDS_PROGRAM, PROGRAM, run, tidepool } from "./stack-support.mjs";

test("a push that loses nothing is safe, also after a rebase of my own", (t) => {
  const { root } = tidepool(t);
  assert.deepEqual(run(root, "guard", "push").json, { safe: true, before: "push", remote: "origin", problems: [], moves: [] });
  git(root, "switch", "-q", "one");
  commit(root, "one", "better\n", "fix: one");
  git(root, "rebase", "-q", "--update-refs", "one", "three");
  for (const step of ["push", "submit", "sync"]) assert.equal(run(root, "guard", step).code, 0, step);
});

test("a commit that only the remote has stops a push, and names who made it", (t) => {
  const { root, theirs } = tidepool(t);
  theirs("two", "notes");
  const before = git(root, "for-each-ref", "refs/heads");
  for (const step of ["push", "submit"]) {
    const { code, json } = run(root, "guard", step);
    assert.equal(code, 1);
    assert.match(json.problems[0], /^'two' on 'origin' has a commit that this computer's branch never had.*ana: fix: notes$/);
  }
  assert.equal(run(root, "guard", "sync").code, 0, "sync takes over what was only added on top");
  assert.equal(git(root, "for-each-ref", "refs/heads"), before, "no branch moved");
  commit(root, "three", "more\n");
  git(root, "switch", "-q", "two");
  commit(root, "two", "more\n");
  assert.equal(run(root, "guard", "sync").code, 1, "but not where both sides went on");
});

test("a change that was taken over under another commit is no loss, and a merge commit is", (t) => {
  const { root, other, theirs } = tidepool(t);
  const made = theirs("one", "notes");
  git(root, "fetch", "-q");
  git(root, "switch", "-q", "one");
  commit(root, "one", "mine\n");
  assert.equal(run(root, "guard", "push").code, 1);
  git(root, "cherry-pick", made);
  assert.equal(run(root, "guard", "push").code, 0);
  git(other, "switch", "-qC", "side", "origin/main");
  commit(other, "side", "side\n");
  git(other, "switch", "-q", "one");
  git(other, "merge", "-q", "--no-edit", "side");
  git(other, "push", "-q", "origin", "one");
  assert.match(run(root, "guard", "push").json.problems[0], /2 commits/);
});

test("a long list of lost commits is cut short", (t) => {
  const { root, theirs } = tidepool(t);
  for (const name of ["a", "b", "c", "d", "e", "f"]) theirs("three", name);
  assert.match(run(root, "guard", "push").json.problems[0], /has 6 commits.*; and more$/);
});

test("a new part may not take the name of a branch that only the remote has", (t) => {
  const { root, other } = tidepool(t);
  git(other, "switch", "-qc", "fix/tides");
  commit(other, "tides", "tides\n");
  git(other, "push", "-q", "origin", "fix/tides");
  for (const step of ["init", "add"]) {
    const { code, json } = run(root, "guard", step, "fix/tides", "one", "new");
    assert.equal(code, 1);
    assert.equal(json.problems.length, 1);
    assert.match(json.problems[0], /'fix\/tides' is on 'origin' and not here/);
  }
  git(root, "fetch", "-q");
  git(root, "branch", "fix/tides", "origin/fix/tides");
  assert.equal(run(root, "guard", "init", "fix/tides").code, 0);
});

test("a checkout of the default branch that would move is named", (t) => {
  const { folder, root, theirs } = tidepool(t);
  git(root, "worktree", "add", "-q", join(folder, "owner"), "main");
  assert.deepEqual(run(root, "guard", "rebase").json.moves, []);
  theirs("main", "news");
  for (const step of ["rebase", "sync"]) {
    const { code, json } = run(root, "guard", step);
    assert.equal(code, 0);
    assert.equal(json.moves.length, 1);
    assert.ok(json.moves[0].includes(join(folder, "owner")));
  }
  assert.deepEqual(run(root, "guard", "push").json.moves, [], "a push moves no checkout");
});

test("the remote is found, or asked for", (t) => {
  const { root } = tidepool(t);
  git(root, "remote", "add", "fork", "nowhere");
  assert.match(run(root, "guard", "push").error.detail, /2 remotes/);
  assert.equal(run(root, "guard", "push", "--remote", "origin").code, 0);
  assert.match(run(root, "guard", "push", "--remote", "gone").error.detail, /no remote 'gone'/);
  git(root, "config", "remote.pushDefault", "origin");
  assert.equal(run(root, "guard", "push").code, 0);
  git(root, "config", "gh-stack.remote", "fork");
  assert.equal(run(root, "guard", "push").json.remote, "origin", "gh stack prefers remote.pushDefault");
  git(root, "config", "--unset", "remote.pushDefault");
  git(root, "config", "gh-stack.remote", "origin");
  assert.equal(run(root, "guard", "push").json.remote, "origin");
  git(root, "config", "branch.three.remote", "fork");
  git(root, "config", "branch.one.remote", "origin");
  assert.match(run(root, "guard", "push").error.detail, /'nowhere'/, "the branch that is checked out decides");
  git(root, "config", "branch.three.pushRemote", "origin");
  assert.equal(run(root, "guard", "push").json.remote, "origin");
  git(root, "config", "branch.three.pushRemote", "gone");
  assert.match(run(root, "guard", "push").error.detail, /'branch\.three\.pushRemote' names 'gone', which is no remote/);
  git(root, "config", "--unset", "branch.three.pushRemote");
  git(root, "config", "branch.three.remote", ".");
  assert.equal(run(root, "guard", "push").json.remote, "origin", "a branch that follows a local one names no remote");
  git(root, "config", "--unset", "gh-stack.remote");
  git(root, "remote", "remove", "fork");
  git(root, "remote", "remove", "origin");
  assert.match(run(root, "guard", "init", "x").error.detail, /no remote/);
});

test("check finds a part that is empty, beside the stack, merged into, or not committed", (t) => {
  const { root, server } = tidepool(t);
  const good = run(root, "check");
  assert.deepEqual([good.code, good.json.parts], [0, [{ branch: "one", base: "main", files: 1, pr: null }, { branch: "two", base: "one", files: 1, pr: null }, { branch: "three", base: "two", files: 1, pr: null }]]);
  const problems = () => run(root, "check").json.problems.join("\n");
  writeFileSync(join(root, "loose"), "x");
  assert.match(problems(), /not committed, so no part has it: loose/);
  rmSync(join(root, "loose"));
  git(root, "branch", "-f", "two", "one");
  assert.match(problems(), /'two' changes nothing/);
  git(root, "switch", "-q", "one");
  commit(root, "one", "newer\n");
  assert.match(problems(), /'two' does not stand on 'one'/);
  git(root, "switch", "-qc", "side", "main");
  commit(root, "side", "side\n");
  git(root, "switch", "-q", "one");
  git(root, "merge", "-q", "--no-edit", "side");
  assert.match(problems(), /'one' holds a merge commit/);
  server((state) => (state.stack.branches[0].name = "gone"));
  assert.match(run(root, "check").error.detail, /'gone' of this stack is not on this computer/);
});

test("check measures the lowest part from the remote that is asked for, not from one that is behind", (t) => {
  const { root, origin } = tidepool(t);
  git(root, "remote", "add", "fork", origin);
  git(root, "update-ref", "refs/remotes/fork/main", "main");
  git(root, "switch", "-q", "main");
  commit(root, "later", "later\n");
  git(root, "push", "-q", "origin", "main");
  for (const [name, onto] of [["one", "main"], ["two", "one"], ["three", "two"]]) {
    git(root, "switch", "-qC", name, onto);
    commit(root, `${name}-again`, "x\n");
  }
  const files = (...args) => run(root, "check", ...args).json.parts.map((part) => part.files);
  assert.match(run(root, "check").error.detail, /2 remotes/);
  assert.deepEqual([files("--remote", "origin"), files("--remote", "fork")], [[1, 1, 1], [2, 1, 1]]);
  git(root, "config", "remote.pushDefault", "origin");
  assert.deepEqual(files(), [1, 1, 1]);
});

test("a merged part is no longer checked or guarded, and a repository without a copy of the trunk works", (t) => {
  const { root, server, theirs } = tidepool(t);
  server((state) => (state.stack.branches[0].isMerged = true));
  theirs("one", "late");
  assert.equal(run(root, "guard", "push").code, 0);
  git(root, "update-ref", "-d", "refs/remotes/origin/main");
  assert.deepEqual(run(root, "check").json.parts.map((part) => part.branch), ["two", "three"]);
});

// These two show the faults of gh stack that the guard is for. When one fails, gh stack was
// repaired: https://github.com/github/gh-stack/issues/380 and .../489.
const program = (root, ...args) => spawnSync(PROGRAM, args, { cwd: root, encoding: "utf8" });

test("gh stack push still discards a commit that only the remote has, and the guard stops it", NEEDS_PROGRAM, (t) => {
  const { root, origin, server, theirs } = tidepool(t);
  server((state) => delete state.stack);
  assert.equal(program(root, "init", "--base", "main", "one", "two", "three").status, 0);
  const made = theirs("two", "notes");
  assert.equal(run(root, "guard", "push").code, 1);
  assert.equal(program(root, "push").status, 0);
  assert.notEqual(git(origin, "rev-parse", "two"), made);
});

test("gh stack init still starts an empty branch in place of a remote one, and the guard stops it", NEEDS_PROGRAM, (t) => {
  const { root, theirs } = tidepool(t, { names: ["one"] });
  const made = theirs("one", "notes");
  git(root, "switch", "-q", "main");
  git(root, "branch", "-D", "one");
  git(root, "fetch", "-q");
  assert.equal(run(root, "guard", "init", "one").code, 1);
  assert.equal(program(root, "init", "--base", "main", "one").status, 0);
  assert.equal(git(root, "rev-parse", "one"), git(root, "rev-parse", "main"));
  assert.notEqual(git(root, "rev-parse", "one"), made);
});

test("a worktree without a branch stops init and add, because gh stack refuses both there", (t) => {
  const { root } = tidepool(t);
  git(root, "switch", "-q", "--detach", "main");
  for (const before of ["init", "add"]) {
    const { code, json } = run(root, "guard", before, "four");
    assert.equal(code, 1);
    assert.match(json.problems.join(), /no branch is checked out.*git switch -c four/);
  }
  git(root, "switch", "-q", "-c", "four");
  assert.equal(run(root, "guard", "init", "four").code, 0);
});

test("a branch that is not merged yet becomes the lowest part, as the guide says", NEEDS_PROGRAM, (t) => {
  const { root, gh, server } = tidepool(t, { names: ["feature"] });
  server((state) => delete state.stack);
  gh("stack", "init", "--base", "main", "feature");
  assert.equal(run(root, "guard", "add", "docs").code, 0);
  gh("stack", "add", "docs");
  commit(root, "page", "page\n");
  const { ready, parts } = run(root, "check").json;
  assert.deepEqual([ready, parts.map((part) => [part.branch, part.base])], [true, [["feature", "main"], ["docs", "feature"]]]);
});

test("after the lower part was squashed from two commits, the parts that GitHub moved are no loss", (t) => {
  const { root, other, server } = tidepool(t, { push: false });
  git(root, "switch", "-q", "one");
  commit(root, "one-more", "more\n");
  git(root, "rebase", "-q", "--onto", "one", "one~1", "two");
  git(root, "rebase", "-q", "--onto", "two", "two@{1}", "three");
  git(root, "push", "-q", "origin", "one", "two", "three");
  // GitHub makes one commit of the lowest part, and puts the others on it.
  git(other, "fetch", "-q");
  git(other, "merge", "-q", "--squash", "origin/one");
  git(other, "commit", "-qm", "feat: one (#1)");
  git(other, "switch", "-qc", "two", "--no-track", "origin/two");
  git(other, "rebase", "-q", "--onto", "main", "origin/one");
  git(other, "switch", "-qc", "three", "--no-track", "origin/three");
  git(other, "rebase", "-q", "--onto", "two", "origin/two");
  git(other, "push", "-qf", "origin", "main", "two", "three");
  server((state) => (state.stack.branches[0].isMerged = true));
  assert.deepEqual(run(root, "guard", "sync").json.problems, []);
  commit(other, "late", "late\n", "fix: late");
  git(other, "push", "-q", "origin", "three");
  assert.match(run(root, "guard", "sync").json.problems.join("\n"), /^'three' .* has a commit .*fix: late$/);
});
