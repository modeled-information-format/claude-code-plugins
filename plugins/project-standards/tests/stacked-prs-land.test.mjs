// Whether a stack may be merged, whether all of it arrived, and the command line.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";

import { HELP, main } from "../skills/stacked-prs/scripts/lib/cli.mjs";
import { commit, git, here, NEEDS_PROGRAM, published, run, tidepool } from "./stack-support.mjs";

test("a stack with every check good on every part may land", (t) => {
  const { root } = published(t);
  const { code, json } = run(root, "land", "1", "2", "3");
  assert.deepEqual([code, json.problems, json.notes, json.parts.map((part) => part.checks)], [0, [], [], [3, 3, 3]]);
});

test("a draft, a bad check, and a check that never ran stop the merge", (t) => {
  const { root, server, gh } = published(t);
  const says = (...numbers) => run(root, "land", ...numbers).json.problems.join("\n");
  gh("pr", "ready", "1", "--undo");
  assert.match(says("1", "2"), /^#1 is a draft$/);
  gh("pr", "ready", "1");
  server((state) => Object.assign(state.prs[0].checks, { build: "PENDING", test: "FAILURE" }));
  assert.match(says("1", "2"), /#1 has failed checks: CI \/ test\n#1 has checks that have not finished: CI \/ build/);
  server((state) => (state.prs[0].checks = { lint: "SUCCESS" }));
  assert.match(says("1", "2"), /^#1 never ran checks that another part ran: CI \/ build, CI \/ test$/);
  server((state) => state.prs.forEach((pr) => (pr.checks = {})));
  assert.match(run(root, "land", "1").json.notes[0], /no part has any check/);
  git(root, "switch", "-q", "three");
  commit(root, "three", "later\n");
  assert.match(says("1", "2", "3"), /#3 is not the same as 'three' on this computer/);
  assert.match(says("1", "3"), /#3 stands on 'two', not on 'one'/);
  gh("pr", "close", "1");
  assert.match(says("1"), /#1 is closed, not open/);
});

test("a review that is missing or asks for changes stops the merge, and only the last run of a check counts", (t) => {
  const { root, folder } = published(t);
  const bin = join(folder, "bin");
  mkdirSync(bin);
  const answer = (change) => writeFileSync(join(bin, "gh"), `#!/bin/sh\ncat <<'X'\n${JSON.stringify({ number: 1, title: "a", state: "OPEN", isDraft: false, headRefName: "zzz", headRefOid: "0", baseRefName: "main", reviewDecision: "", statusCheckRollup: [], ...change })}\nX\n`, { mode: 0o755 });
  const path = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${path}`;
  try {
    answer({ reviewDecision: "REVIEW_REQUIRED" });
    assert.match(run(root, "land", "1").json.problems[0], /still needs a review/);
    answer({ reviewDecision: "CHANGES_REQUESTED" });
    assert.match(run(root, "land", "1").json.problems[0], /asks for changes/);
    const again = (first, last) => ({ statusCheckRollup: [{ name: "t", status: "COMPLETED", conclusion: last, startedAt: "2026-01-02" }, { name: "t", status: "COMPLETED", conclusion: first, startedAt: "2026-01-01" }, { context: "old", state: "SUCCESS" }] });
    answer(again("FAILURE", "SUCCESS"));
    assert.equal(run(root, "land", "1").code, 0);
    answer(again("SUCCESS", "FAILURE"));
    assert.match(run(root, "land", "1").json.problems[0], /failed checks: t$/);
    writeFileSync(join(bin, "gh"), "#!/bin/sh\necho no\n", { mode: 0o755 });
    assert.match(run(root, "land", "1").error.detail, /gave no JSON/);
    assert.match(run(root, "check").error.detail, /gave no stack/);
    writeFileSync(join(bin, "gh"), "#!/bin/sh\necho 'unknown command \"stack\"' >&2\nexit 1\n", { mode: 0o755 });
    const missing = run(root, "check");
    assert.deepEqual([missing.code, missing.error.detail], [4, "the 'gh stack' extension is not installed"]);
    assert.match(run(root, "land", "1").error.detail, /'gh pr view 1' failed/);
    writeFileSync(join(bin, "gh"), "#!/bin/sh\necho broken >&2\nexit 4\n", { mode: 0o755 });
    assert.match(run(root, "check").error.detail, /'gh stack view' failed: broken/);
    writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 2\n", { mode: 0o755 });
    assert.match(run(root, "check").error.detail, /in no stack/);
  } finally {
    process.env.PATH = path;
  }
});

test("after a merge, every part has arrived as it was reviewed", (t) => {
  const { root, gh } = published(t);
  gh("stack", "merge", "2", "--yes", "--squash");
  const { code, json } = run(root, "landed", "1", "2");
  assert.deepEqual([code, json.problems, json.commits.map((one) => one.signed)], [0, [], [true, true]]);
  assert.equal(git(root, "log", "--format=%s", "origin/main"), "feat: two (#2)\nfeat: one (#1)\nfeat: base");
  assert.match(run(root, "landed", "1", "2", "3").json.problems.join("\n"), /#3 is open, not merged/);
});

test("a merge that lost or changed something is found", (t) => {
  const { root, origin, gh, server } = published(t);
  gh("stack", "merge", "2", "--yes", "--squash");
  const wrong = git(origin, "commit-tree", "-p", server().prs[0].mergeCommit.oid, "-m", "wrong", `${git(origin, "rev-parse", "main~1")}^{tree}`);
  const right = server().prs[1].mergeCommit.oid;
  git(origin, "update-ref", "refs/heads/main", wrong);
  server((state) => (state.prs[1].mergeCommit.oid = wrong));
  assert.match(run(root, "landed", "1", "2").json.problems.join("\n"), /#2 did not arrive as it was reviewed/);
  server((state) => (state.prs[1].mergeCommit.oid = right));
  assert.match(run(root, "landed", "1", "2").json.problems.join("\n"), /'main' does not hold #2/);
  server((state) => (state.prs[0].headRefOid = "0".repeat(40)));
  assert.match(run(root, "landed", "1").json.notes[0], /its own commits are gone/);
});

test("the command line says what is wrong with it", (t) => {
  const { root, folder } = tidepool(t);
  for (const [args, code, message] of [
    [["prune"], 2, /unknown command 'prune'/], [["guard"], 2, /needs the step/], [["guard", "merge"], 2, /needs the step/], [["guard", "init"], 2, /name of each branch/],
    [["guard", "push", "one"], 2, /takes no branch/], [["check", "one"], 2, /unexpected argument 'one'/], [["check", "--remote", "x"], 2, /no option '--remote'/], [["land"], 2, /number of each/],
    [["land", "x"], 2, /'x' is not the number/], [["land", "1", "1"], 2, /named twice/], [["check", "--format", "xml"], 2, /unknown format/], [["land", "99"], 4, /no pull requests found/],
  ]) {
    const done = run(root, ...args);
    assert.deepEqual([done.code, message.test(done.error.detail)], [code, true], `${args.join(" ")}: ${done.err}`);
  }
  assert.match(run(root, "check", "--repo", root).error.detail, /given twice/);
  assert.match(run(join(folder, "none"), "check").error.detail, /does not exist/);
  assert.match(run(folder, "check").error.detail, /Git failed at 'rev-parse'/);
  const said = { out: "", err: "" };
  const io = (isTTY) => ({ stdout: { isTTY, write: (text) => (said.out += text) }, stderr: { isTTY, write: (text) => (said.err += text) } });
  assert.equal(main(["--help"], io(true)), 0);
  assert.equal(said.out, HELP);
  assert.equal(main(["check", "--repo"], io(true)), 2);
  assert.match(said.err, /^Error: --repo needs a value\n {2}Fix: /);
  assert.equal(main(["--help"], { stdout: null, stderr: io(false).stderr }), 70, "a failure of the program itself");
});

test("the readable form says the same", (t) => {
  const { root, gh } = published(t);
  const pretty = (...args) => run(root, ...args, "--format", "pretty").out;
  assert.equal(pretty("guard", "push"), "safe\n");
  assert.equal(pretty("check"), "1. one, on main: 1 file\n2. two, on one: 1 file\n3. three, on two: 1 file\nready\n");
  assert.equal(pretty("land", "1"), "#1 feat: one: 3 checks\nready\n");
  gh("stack", "merge", "1", "--yes", "--squash");
  assert.match(pretty("landed", "1"), /^#1 is [0-9a-f]{9}, signed\ncomplete\n$/);
});

test("the program starts by itself", () => {
  const done = spawnSync(process.execPath, [here("../skills/stacked-prs/scripts/stack.mjs"), "--help"], { encoding: "utf8" });
  assert.deepEqual([done.status, done.stdout], [0, HELP]);
});

test("the stand-in never carries out a command that is only asked for its help", NEEDS_PROGRAM, (t) => {
  const { server, gh } = published(t);
  const before = server().prs;
  for (const command of [["stack", "merge"], ["stack", "submit", "--auto"], ["stack", "sync"], ["pr", "merge", "1"], ["pr", "ready", "1", "--undo"], ["pr", "create"]]) assert.match(gh(...command, "--help"), /Usage:/);
  assert.deepEqual(server().prs, before);
});

test("after the lower part has landed, the stand-in leaves a stack that can still be changed", NEEDS_PROGRAM, (t) => {
  const { root, gh, server } = published(t);
  server((state) => delete state.stack);
  gh("stack", "init", "--base", "main", "one", "two", "three");
  gh("stack", "merge", "1", "--yes", "--squash");
  gh("stack", "sync", "--prune");
  assert.equal(git(root, "branch", "--format=%(refname:short)"), "main\nthree\ntwo");
  git(root, "switch", "-q", "two");
  const changed = commit(root, "two", "changed\n");
  gh("stack", "rebase", "--upstack", "--no-trunk");
  assert.equal(git(root, "merge-base", "two", "three"), changed);
});
