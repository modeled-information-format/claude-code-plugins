// Whether a stack of branches is ready to become pull requests.

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { commit, git, page, put, repository, run } from "./docs-support.mjs";

/** Finished work on `work`: a new page, and a link to it from the README. */
function finished(t) {
  const made = repository(t, { "README.md": "# tidepool\n\n[a](docs/a.md)\n", "docs/a.md": page("# A\n\n[old defect](gone.md)\n") });
  git(made.root, "switch", "-qc", "work");
  commit(made.root, { "docs/b.md": page("# B\n") });
  commit(made.root, { "README.md": "# tidepool\n\n[a](docs/a.md) [b](docs/b.md)\n" });
  return made;
}
const stack = (root, ...branches) => run("stack", root, "--base", "main", "--finished", "work", ...branches.flatMap((name) => ["--branch", name]));
const from = (root, name, start, ...files) => {
  git(root, "switch", "-qc", name, start);
  git(root, "checkout", "work", "--", ...files);
  git(root, "commit", "-qam", name);
};

test("a stack in the right order is ready, and an older defect is not held against it", (t) => {
  const { root } = finished(t);
  from(root, "one", "main", "docs/b.md");
  from(root, "two", "one", "README.md");
  const before = [git(root, "status", "--porcelain=v2", "--branch"), git(root, "for-each-ref")];
  const { code, json } = stack(root, "one", "two");
  assert.deepEqual([code, json.ready, json.problems], [0, true, []]);
  assert.deepEqual(json.stack, [{ branch: "one", base: "main", files: ["docs/b.md"] }, { branch: "two", base: "one", files: ["README.md"] }]);
  assert.deepEqual([git(root, "status", "--porcelain=v2", "--branch"), git(root, "for-each-ref")], before, "nothing changed");
  assert.match(run("stack", root, "--base", "main", "--finished", "work", "--branch", "one", "--branch", "two", "--format", "pretty").out, /1\. one, on main: 1 file\n2\. two, on one: 1 file\nready\n/);
});

test("a step that links to a page of a later step is wrong by itself", (t) => {
  const { root } = finished(t);
  from(root, "one", "main", "README.md");
  from(root, "two", "one", "docs/b.md");
  const { code, json } = stack(root, "one", "two");
  assert.equal(code, 1);
  assert.equal(json.problems.length, 1);
  assert.match(json.problems[0], /'one' is wrong by itself: README\.md:3: .*docs\/b\.md/);
});

test("lost work, an empty step, a branch beside the stack, and uncommitted work are found", (t) => {
  const { root } = finished(t);
  from(root, "one", "main", "docs/b.md");
  git(root, "branch", "empty", "one");
  from(root, "beside", "main", "README.md");
  assert.match(stack(root, "one").json.problems.join("\n"), /top branch, 'one', is not the same as the finished work: README\.md/);
  assert.match(stack(root, "one", "empty").json.problems.join("\n"), /'empty' changes nothing/);
  assert.match(stack(root, "one", "beside").json.problems.join("\n"), /'beside' does not build on 'one'/);
  put(root, { "README.md": "# changed\n", "docs/late.md": "# Late\n" });
  const { json } = stack(root, "one");
  assert.match(json.problems.join("\n"), /not committed, so no branch has them: README\.md/);
  assert.deepEqual(json.not_committed, ["docs/late.md"], "the owner's own work is only named");
});

test("the default branch may have moved on since the work began", (t) => {
  const { root } = finished(t);
  git(root, "switch", "-q", "main");
  commit(root, { "docs/other.md": page("# Other\n") });
  assert.deepEqual(stack(root, "work").json.problems, []);
  from(root, "newer", "main", "README.md", "docs/b.md");
  assert.match(stack(root, "newer").json.problems.join("\n"), /'newer' starts from a newer 'main'/);
  git(root, "switch", "-q", "work");
  git(root, "merge", "-q", "--no-edit", "main");
  from(root, "older", "main~1", "README.md", "docs/b.md", "docs/other.md");
  assert.match(stack(root, "older").json.problems.join("\n"), /'older' starts from an older 'main'/);
});

test("a wrong name or a missing option is refused", (t) => {
  const { root, folder } = finished(t);
  assert.match(stack(root, "none").error.detail, /'none' is no branch or commit/);
  assert.match(stack(root).error.detail, /needs --branch, once for each/);
  assert.match(run("stack", root, "--branch", "work").error.detail, /needs --base/);
  assert.equal(run("stack", join(folder, "none"), "--base", "a", "--finished", "b", "--branch", "c").code, 4);
});

test("a defect that the finished work adds is not excused", (t) => {
  const { root } = finished(t);
  commit(root, { "docs/b.md": page("# B\n\n[none](nowhere.md)\n") });
  const { json } = stack(root, "work");
  assert.equal(json.problems.length, 1);
  assert.match(json.problems[0], /the finished work is wrong: docs\/b\.md/);
});

test("the commands in the guide move a whole stack, after a change below and after a squash merge", (t) => {
  const { root } = finished(t);
  commit(root, { "docs/c.md": page("# C\n") });
  from(root, "one", "main", "docs/b.md");
  from(root, "two", "one", "README.md");
  git(root, "switch", "-qc", "three");
  git(root, "checkout", "work", "--", "docs/c.md");
  git(root, "commit", "-qam", "three");
  git(root, "switch", "-q", "one");
  commit(root, { "docs/b.md": page("# B, better\n") });
  git(root, "rebase", "-q", "--update-refs", "one", "three");
  assert.deepEqual(run("stack", root, "--base", "main", "--finished", "three", "--branch", "one", "--branch", "two", "--branch", "three").json.problems, []);
  git(root, "switch", "-q", "main");
  git(root, "merge", "-q", "--squash", "one");
  git(root, "commit", "-qm", "squashed");
  git(root, "rebase", "-q", "--update-refs", "--onto", "main", "one", "three");
  const after = run("stack", root, "--base", "main", "--finished", "three", "--branch", "two", "--branch", "three").json;
  assert.deepEqual([after.problems, after.stack.map((step) => step.files)], [[], [["README.md"], ["docs/c.md"]]]);
});

test("the commands in the guide bring a whole stack up to date for one merge, with one commit for each group", (t) => {
  const { root } = finished(t);
  from(root, "one", "main", "docs/b.md");
  from(root, "two", "one", "README.md");
  git(root, "switch", "-q", "main");
  commit(root, { "docs/other.md": page("# Other\n") });
  git(root, "rebase", "-q", "--update-refs", "main", "two");
  assert.equal(git(root, "merge-base", "main", "one").trim(), git(root, "rev-parse", "main").trim(), "the lower branch moved too");
  assert.equal(git(root, "rev-list", "--count", "main..two").trim(), "2");
  assert.equal(git(root, "merge-base", "main", "two").trim(), git(root, "rev-parse", "main").trim());
  assert.equal(git(root, "diff", "--name-only", "work", "two").trim(), "docs/other.md", "only what the base gained is new");
});
