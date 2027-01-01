// A review whose fixes go into the parts of a stack: what a rebase does to its record.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { main } from "../skills/health-review/scripts/lib/cli.mjs";
import { namesFrom, pair, printOf } from "../skills/health-review/scripts/lib/moves.mjs";
import { validate } from "../skills/health-review/scripts/lib/record.mjs";
import { commit as save, git as gitIn, NEEDS_PROGRAM, tidepool } from "../../project-process/tests/stack-support.mjs";

for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_PREFIX"]) delete process.env[name];
Object.assign(process.env, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });

function run(...args) {
  const said = { out: "", err: "" };
  const stream = (name) => ({ isTTY: false, write: (text) => (said[name] += text) });
  const code = main(args, { stdout: stream("out"), stderr: stream("err") });
  return { code, ...said, json: said.out.startsWith("{") ? JSON.parse(said.out) : null, error: said.err.startsWith("{") ? JSON.parse(said.err) : null };
}

const lines = (...changed) => `${Array.from({ length: 20 }, (_, at) => changed.find(([line]) => line === at)?.[1] ?? `line ${at}`).join("\n")}\n`;

/**
 * Parts `one` (one.js), `two` (two.js), and `three` (three.js) on main, and a record whose
 * slice `core` holds the three files. `read(...)` records a pass at the present commit.
 */
function review(t, { base = null, bar = {} } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "health-moved-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const root = join(folder, "tidepool");
  mkdirSync(root);
  const git = (...args) => execFileSync("git", ["-C", root, "-c", "user.name=ana", "-c", "user.email=ana@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_EDITOR: "true" } }).trim();
  let hour = 10;
  const commit = (path, text, message = `change ${path}`) => {
    writeFileSync(join(root, path), text);
    git("add", "-A");
    git("commit", "-qm", message, "--date", `2026-01-02T${(hour += 1)}:00:00Z`);
    return git("rev-parse", "HEAD");
  };
  git("init", "-qb", "main");
  commit("shared.js", lines());
  for (const name of ["one", "two", "three"]) {
    git("switch", "-qc", name);
    commit(`${name}.js`, `// ${name}\n`);
  }
  const files = ["one.js", "two.js", "three.js"];
  const path = join(folder, "tidepool.review.json");
  const load = () => JSON.parse(readFileSync(path, "utf8"));
  const save = (change) => {
    const record = existsSync(path) ? load() : { version: 1, subject: "tidepool", paths: files, base, bar: { agreed: "2026-01-15", max_passes: 20, gate: { command: "true", passed_at: null }, ...bar }, excluded: [], slices: [{ name: "core", files }], seams: [], passes: [], findings: [] };
    change?.(record);
    record.bar.gate.passed_at = git("rev-parse", "HEAD");
    writeFileSync(path, JSON.stringify(record));
  };
  save();
  /** Commit a fix on a lower part, and move the parts above it, as gh stack does. */
  const below = (part, file, text, message) => {
    const names = ["one", "two", "three"];
    const old = names.map((name) => git("rev-parse", name));
    git("switch", "-q", part);
    const made = commit(file, text, message);
    for (let at = names.indexOf(part) + 1; at < names.length; at += 1) git("rebase", "-q", "--onto", names[at - 1], old[at - 1], names[at]);
    git("switch", "-q", "three");
    return made;
  };
  return {
    root, folder, git, commit, load, save, below, path,
    read: (id, level, read = files, more = {}) => save((record) => record.passes.push({ id, slice: "core", level, commit: git("rev-parse", "three"), read, ...more })),
    found: (id, pass, file, fixed_in, more = {}) => save((record) => record.findings.push({ id, pass, file, severity: "important", summary: "Wrong.", check: "confirmed", evidence: "Ran it.", decision: "fix", fixed_in, ...more })),
    moved: (...more) => run("moved", path, "--repo", root, ...more),
    status: () => {
      save();
      const { json, error } = run("status", path, "--repo", root);
      assert.equal(error, null, JSON.stringify(error));
      return json;
    },
  };
}
const about = (json) => json.missing.map((gap) => `${gap.about}: ${gap.message}`).join("\n");

test("a fix in a lower part keeps the passes that ran before it", (t) => {
  const { below, read, found, moved, status, load, git, root } = review(t);
  read("P1", "low");
  const tip = git("rev-parse", "three");
  const fix = below("one", "one.js", "// one, fixed\n");
  found("F1", "P1", "one.js", fix);
  assert.match(about(status()), /holds code that no pass has read|goes up to medium/);
  const { code, json } = moved();
  assert.deepEqual([code, json], [0, { same: 2, changed: [], lost: [] }]);
  assert.match(about(status()), /^core: goes up to medium: low confirmed 1 important finding$/);
  read("P2", "medium");
  assert.equal(status().healthy, true);
  assert.match(git("for-each-ref", "refs/health-review", "--format=%(refname)"), new RegExp(`^refs/health-review/tidepool-review-[0-9a-f]{8}/${tip}$`), "Git keeps what the first pass read");

  // A second rebase: the fix that is now in the middle, and both passes, move on.
  const minor = below("one", "one.js", "// one, better\n", "a minor fix");
  found("F2", "P2", "one.js", minor, { severity: "minor" });
  assert.equal(moved().code, 0);
  assert.equal(status().healthy, true, about(status()));
  assert.equal(load().moved.length, 2);
  assert.equal(moved().json.same, 0, "nothing is left to follow");
  assert.equal(load().moved.length, 2);
  assert.equal(git("status", "--porcelain"), "");
  assert.deepEqual(readdirSync(join(root, "..")).sort(), ["tidepool", "tidepool.review.json"], "nothing else is left behind");
});

test("without moved, a rebase never makes a review look finished", (t) => {
  const { below, read, found, status } = review(t);
  read("P1", "low");
  read("P2", "medium");
  assert.equal(status().healthy, true);
  below("one", "one.js", "// one, changed by nobody's fix\n");
  assert.match(about(status()), /holds code that no pass has read and no fix explains: one\.js/);
  const later = below("two", "two.js", "// two, fixed\n");
  below("one", "one.js", "// one, and moved again\n");
  found("F1", "P2", "two.js", later, { severity: "minor" });
  assert.match(about(status()), /F1: is fixed in .* after a rebase, run moved/);
});

test("a change that no fix explains has to be read, also when it is in a lower part", (t) => {
  const { below, read, moved, status } = review(t);
  read("P1", "low");
  read("P2", "medium");
  below("one", "one.js", "// one, and more\n");
  assert.equal(moved().code, 0);
  assert.match(about(status()), /^core: holds code that no pass has read and no fix explains: one\.js$/);
});

test("a fix keeps its name through a rebase that moves the fix itself", (t) => {
  const { below, read, found, moved, status, load, git } = review(t);
  read("P1", "low");
  const second = below("two", "two.js", "// two, fixed\n");
  found("F1", "P1", "two.js", second);
  const first = below("one", "one.js", "// one, fixed\n");
  found("F2", "P1", "one.js", first);
  assert.equal(moved().code, 0);
  const now = load().findings[0].fixed_in;
  assert.notEqual(now, second);
  assert.equal(git("merge-base", "--is-ancestor", now, "three"), "", "the record names a commit of this branch");
  read("P2", "medium");
  assert.equal(status().healthy, true, about(status()));
  assert.deepEqual(status().uncounted, []);
});

test("a commit whose change became another one is read again, and still counts as the fix", (t) => {
  const { commit, git, read, found, moved, status, save, load } = review(t);
  save((record) => {
    record.slices[0].files.push("shared.js");
    record.paths.push("shared.js");
  });
  const all = ["one.js", "two.js", "three.js", "shared.js"];
  read("P1", "low", all);
  const fix = commit("shared.js", lines([10, "ten, fixed"]), "fix ten");
  found("F1", "P1", "shared.js", fix);
  read("P2", "medium", all);
  assert.equal(status().healthy, true, about(status()));
  // Someone changes the same line below it, and the conflict is resolved by hand.
  git("switch", "-q", "one");
  commit("shared.js", lines([10, "ten, by another"]), "another ten");
  git("rebase", "-q", "one", "two");
  assert.throws(() => git("rebase", "-q", "--onto", "two", "two@{1}", "three"));
  assert.match(moved().error.detail, /a rebase has stopped half way/);
  writeFileSync(join(git("rev-parse", "--show-toplevel"), "shared.js"), lines([10, "ten, by both"]));
  git("add", "-A");
  git("rebase", "--continue");
  const { code, json } = moved();
  assert.deepEqual([code, json.same, json.changed.length, json.lost], [1, 2, 1, []]);
  assert.match(json.changed[0].was, /fix ten/);
  const { missing, uncounted } = status();
  assert.deepEqual(uncounted, [], "the pass after the fix still counts");
  assert.deepEqual(missing.map((gap) => gap.message), ["holds code that no pass has read and no fix explains: shared.js"]);
  assert.deepEqual([moved().code, load().moved.length], [0, 1], "said once");
  read("P3", "medium", ["shared.js"]);
  assert.equal(status().healthy, true, about(status()));
});

test("a commit that a rebase left out is named, and what it changed is read again", (t) => {
  const { commit, git, read, moved, status } = review(t);
  commit("two.js", "// two, from the top\n", "more of two");
  commit("three.js", "// three, too\n", "more of three");
  read("P1", "low");
  read("P2", "medium");
  assert.equal(status().healthy, true);
  git("rebase", "-q", "--onto", "three~2", "three~1", "three");
  const { code, json } = moved();
  assert.deepEqual([code, json.same, json.lost.length], [1, 1, 1]);
  assert.match(json.lost[0], /more of two/);
  assert.match(about(status()), /^core: holds code that no pass has read and no fix explains: two\.js$/);
  assert.deepEqual([moved("--format", "pretty").out, moved().code], ["0 commits moved with the same change\n", 0], "said once");
});

test("in a change, a fix that went into a part below it is part of the review", (t) => {
  const { below, read, found, moved, status, save, git, folder, path, root } = review(t, { base: "refs/heads/two", bar: { steps: "phase", older: "all" } });
  save((record) => {
    record.paths = [];
    record.slices[0].files = ["three.js"];
  });
  read("P1", "low", ["three.js"], { kind: "review" });
  const seen = git("rev-parse", "three");
  found("F1", "P1", "one.js", below("one", "one.js", "// one, fixed\n"), { origin: "change" });
  assert.equal(moved().code, 0);
  assert.match(about(status()), /one\.js: is in no slice/);
  save((record) => record.slices[0].files.push("one.js"));
  assert.match(status().next, /kind fixes; it has to read one\.js$|kind review; it has to read three\.js, one\.js$/);
  read("P2", "medium", ["three.js", "one.js"], { kind: "review" });
  const log = join(folder, "log.jsonl");
  const say = (text) => writeFileSync(log, ["tool_use", "tool_result"].map((type) => JSON.stringify({ message: { content: [type === "tool_use" ? { type, id: "1", name: "Bash", input: {} } : { type, tool_use_id: "1", content: text }] } })).join("\n"));
  say(`+++ b/one.js\n+// one, fixed\n`);
  const covered = run("coverage", path, "--repo", root, "--slice", "core", "--log", log, "--commit", git("rev-parse", "three"), "--since", seen).json;
  assert.deepEqual([covered.read, covered.not_changed], [["one.js"], ["three.js"]]);
  assert.deepEqual([status().settled, status().uncounted], [true, []]);
});

test("moved refuses what is not finished, and a record that was changed by hand", (t) => {
  const { root, moved, load } = review(t);
  writeFileSync(join(root, "one.js"), "// not committed\n");
  assert.match(moved().error.detail, /uncommitted changes/);
  assert.throws(() => validate({ ...load(), moved: [{ same: { abc: "def" }, changed: {}, lost: [] }] }), /only the moved command writes them/);
  assert.throws(() => validate({ ...load(), moved: [{ same: {}, lost: [] }] }), /full hashes/);
  assert.throws(() => validate({ ...load(), moved: [{ same: {}, changed: {}, lost: ["abc"] }] }), /full hashes/);
});

test("commits are paired by their change, and then by who wrote them when", () => {
  const made = (id, print, origin) => ({ id, print, origin });
  assert.deepEqual(pair([made("a", "1", "x"), made("b", "1", "y"), made("c", "2", "z"), made("d", null, "w"), made("e", "9", "v")], [made("B", "1", "y"), made("A", "1", "x"), made("C", "3", "z"), made("D", null, "w")]), { same: { a: "A", b: "B" }, changed: { c: "C", d: "D" }, lost: ["e"] });
  assert.deepEqual(pair([made("a", "1", "x")], [made("A", "1", "reworded")]).same, { a: "A" });
  assert.equal(printOf("index 1..2\n@@ -1 +1 @@ f\n+a"), printOf("index 3..4\n@@ -9 +9 @@ g\n+a"));
  assert.notEqual(printOf("+a"), printOf("+ a"), "white space counts");
  const { aliases, successors } = namesFrom([{ same: { a: "b" }, changed: { x: "y" } }, { same: { a: "c", y: "z" }, changed: {} }]);
  assert.deepEqual(aliases("c").sort(), ["a", "b", "c"]);
  assert.deepEqual([successors("x").sort(), successors("y").sort()], [["x", "y", "z"], ["y", "z"]]);
});

test("the guide's commands put a later fix into the part of its cause, and the record follows", NEEDS_PROGRAM, (t) => {
  const { root, folder, gh, server } = tidepool(t, { push: false, names: ["work"] });
  server((state) => delete state.stack);
  const head = () => gitIn(root, "rev-parse", "HEAD");
  const pass = (id, level) => ({ id, slice: "core", level, commit: head(), read: ["work", "lock", "path"] });
  const finding = (id, from, severity, fixed_in) => ({ id, pass: from, file: "lock", severity, summary: "Wrong.", check: "confirmed", evidence: "Ran it.", decision: "fix", fixed_in });
  save(root, "lock", "0\n");
  save(root, "path", "0\n");
  const record = { version: 1, subject: "tidepool", paths: [], base: null, bar: { agreed: "2026-01-15", max_passes: 9, gate: { command: "true", passed_at: null } }, excluded: [{ path: "base", reason: "not ours" }], slices: [{ name: "core", files: ["work", "lock", "path"] }], seams: [], passes: [pass("P1", "low")], findings: [] };
  gh("stack", "init", "--base", "main", "work");
  gh("stack", "add", "fix/lock");
  record.findings.push(finding("F1", "P1", "important", save(root, "lock", "1\n")));
  gh("stack", "add", "fix/path");
  record.findings.push(finding("F2", "P1", "minor", save(root, "path", "1\n")));
  record.passes.push(pass("P2", "medium"));

  gh("stack", "checkout", "fix/lock");
  record.findings.push(finding("F3", "P2", "minor", save(root, "lock", "2\n")));
  gh("stack", "rebase", "--upstack", "--no-trunk");
  gh("stack", "top");
  const path = join(folder, "review.json");
  record.bar.gate.passed_at = head();
  writeFileSync(path, JSON.stringify(record));
  assert.equal(run("status", path, "--repo", root).json.healthy, false);
  assert.deepEqual([run("moved", path, "--repo", root).json.same, gitIn(root, "branch", "--show-current")], [1, "fix/path"]);
  const { healthy, missing } = run("status", path, "--repo", root).json;
  assert.deepEqual([healthy, missing], [true, []]);
});

test("a part of a change that was dropped in a conflict has to be read again, behind a recorded fix too", (t) => {
  const { commit, git, root, read, found, moved, status } = review(t);
  const both = (one, two) => {
    writeFileSync(join(root, "one.js"), one);
    return commit("two.js", two, "both");
  };
  commit("two.js", lines(), "long");
  both("// one, by both\n", lines([2, "early"]));
  read("P1", "low");
  read("P2", "medium");
  found("F1", "P2", "two.js", commit("two.js", lines([2, "early"], [17, "late"]), "late"), { severity: "minor" });
  assert.equal(status().healthy, true, about(status()));
  const [tip, fix] = [git("rev-parse", "three~2"), git("rev-parse", "three")];
  // The first of the two commits comes back without its change to two.js; the second as it was.
  git("reset", "-q", "--hard", tip);
  writeFileSync(join(root, "one.js"), "// one, by both\n");
  git("add", "-A");
  git("commit", "-qm", "both", "--date", git("log", "-1", "--format=%aI", `${fix}~1`));
  writeFileSync(join(root, "two.js"), lines([17, "late"]));
  git("add", "-A");
  git("commit", "-qm", "late", "--date", git("log", "-1", "--format=%aI", fix));
  assert.equal(moved().code, 1);
  read("P3", "medium", ["one.js"]);
  assert.match(about(status()), /no fix explains: two\.js/);
});

test("a setting that shows signatures does not hide that a commit was dropped", (t) => {
  const { folder, commit, git, read, found, moved, status } = review(t);
  read("P1", "low");
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(folder, "key")]);
  git("config", "gpg.format", "ssh");
  git("config", "user.signingkey", join(folder, "key"));
  git("config", "log.showSignature", "true");
  const sign = () => git("commit", "-q", "--amend", "--no-edit", "-S") + git("rev-parse", "HEAD");
  commit("two.js", "// two, fixed\n", "the fix");
  found("F1", "P1", "two.js", sign());
  read("P2", "medium");
  assert.equal(status().healthy, true);
  git("reset", "-q", "--hard", "three~1");
  commit("three.js", "// three, by another\n", "not the fix");
  sign();
  const { json } = moved();
  assert.deepEqual([json.changed, json.lost.length], [[], 1]);
  assert.match(json.lost[0], /the fix$/);
  assert.match(about(status()), /F1: is fixed in .* does not contain/);
});

test("what a pass had to read is judged by where its branch below stood then", (t) => {
  const { below, commit, git, read, moved, status, save } = review(t, { base: "refs/heads/two", bar: { steps: "phase", older: "all" } });
  // Part two changes shared.js, and part three changes it back.
  below("two", "shared.js", lines([5, "five, by two"]), "two changes it");
  commit("shared.js", lines(), "three changes it back");
  save((record) => {
    record.paths = [];
    record.slices[0].files = ["three.js", "shared.js"];
  });
  read("P1", "low", ["three.js"], { kind: "review" });
  assert.match(about(status()), /core: was not read in full at low: shared\.js/);
  // A commit in the middle of part two gets another change on the way up.
  const old = git("rev-parse", "two");
  git("switch", "-q", "two");
  git("reset", "-q", "--hard", "two~2");
  commit("two.js", "// two, otherwise\n", "change two.js");
  git("cherry-pick", old);
  git("rebase", "-q", "--onto", "two", old, "three");
  assert.equal(moved().json.lost.length, 1);
  assert.match(about(status()), /core: was not read in full at low: shared\.js/);
});

test("a fix below the change stays out of a review that is only of other folders", (t) => {
  const { below, read, found, moved, status, save } = review(t, { base: "refs/heads/two", bar: { steps: "phase", older: "all" } });
  save((record) => {
    record.paths = ["three.js"];
    record.slices[0].files = ["three.js"];
  });
  read("P1", "low", ["three.js"], { kind: "review" });
  found("F1", "P1", "one.js", below("one", "one.js", "// one, fixed\n"), { origin: "change", severity: "minor" });
  moved();
  assert.doesNotMatch(about(status()), /one\.js/);
});

test("a record that cannot be written stays as it is", (t) => {
  const { below, read, moved, path } = review(t);
  read("P1", "low");
  below("one", "one.js", "// one, fixed\n");
  const before = readFileSync(path, "utf8");
  mkdirSync(`${path}.${process.pid}.new`);
  const { code, error } = moved();
  assert.equal(code, 4);
  assert.match(error.detail, /cannot write .*; it is as it was/);
  assert.equal(readFileSync(path, "utf8"), before);
});

test("a pass over a part still had to read its other commits, after the top one went into the part below", (t) => {
  const { commit, git, read, moved, status, save } = review(t, { base: "refs/heads/two", bar: { steps: "phase", older: "all" } });
  save((record) => {
    record.paths = [];
    record.slices[0].files = ["three.js", "extra.js"];
  });
  commit("extra.js", "extra\n");
  const low = commit("low.js", "belongs below\n");
  read("P1", "low", ["extra.js"], { kind: "review" });
  assert.match(about(status()), /was not read in full at low: three\.js/);
  git("switch", "-q", "two");
  git("cherry-pick", low);
  git("rebase", "-q", "--onto", "two", "two~1", "three");
  assert.equal(moved().code, 0);
  assert.match(about(status()), /was not read in full at low: three\.js/);
});

test("a commit that undoes a fix is found, although another commit changed on the way", (t) => {
  const { commit, git, root, read, found, moved, status } = review(t);
  commit("two.js", lines(), "long");
  writeFileSync(join(root, "one.js"), "// one, by both\n");
  commit("two.js", lines([2, "early"]), "both");
  read("P1", "low");
  read("P2", "medium");
  const [old, date] = [git("rev-parse", "three"), git("log", "-1", "--format=%aI")];
  git("reset", "-q", "--hard", `${old}~1`);
  writeFileSync(join(root, "one.js"), "// one, settled otherwise\n");
  writeFileSync(join(root, "two.js"), lines([2, "early"]));
  git("add", "-A");
  git("commit", "-qm", "both", "--date", date);
  assert.equal(moved().json.changed.length, 1);
  found("F1", "P2", "two.js", commit("two.js", lines([2, "early"], [17, "fixed"]), "fix"), { severity: "minor" });
  commit("two.js", lines([2, "early"]), "undo it");
  assert.match(about(status()), /no fix explains: .*two\.js/);
});

test("the code that the owner closed the review on is kept too", (t) => {
  const { below, commit, git, read, found, moved, status, save } = review(t);
  read("P1", "low");
  read("P2", "medium");
  found("F1", "P2", "two.js", commit("two.js", "// two, fixed\n"), { severity: "minor" });
  commit("notes.md", "not in scope\n");
  const asked = git("rev-parse", "three");
  save((record) => (record.closings = [{ after: "P2", commit: asked, on: "2026-01-16", decision: "go ahead", words: "Yes, close it." }]));
  const before = status().closed;
  assert.notEqual(before ?? null, null);
  below("one", "other.md", "nor is this\n");
  assert.equal(moved().code, 0);
  assert.match(git("for-each-ref", "refs/health-review", "--format=%(objectname)"), new RegExp(asked));
  assert.deepEqual(status().closed, before);
});
