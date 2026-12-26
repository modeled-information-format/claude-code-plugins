// The health review record. Every repository, log, and finding here is invented.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";

import { HELP, main } from "../skills/health-review/scripts/lib/cli.mjs";
import { coverageOf, gaps, isSettled, linesShared, linesShown, nextStep, report, validate } from "../skills/health-review/scripts/lib/record.mjs";

// Git sets these for its hooks, and they would turn every command below on the real repository.
for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_NAMESPACE", "GIT_PREFIX"]) delete process.env[name];

const work = mkdtempSync(join(tmpdir(), "health-review-"));
after(() => rmSync(work, { recursive: true, force: true }));

function run(...args) {
  const out = { stdout: "", stderr: "" };
  const stream = (name) => ({ isTTY: false, write: (chunk) => (out[name] += chunk) });
  const code = main(args, { stdout: stream("stdout"), stderr: stream("stderr") });
  return { code, ...out };
}

let count = 0;
function repository(files) {
  const root = join(work, `repo-${(count += 1)}`);
  const own = `${root}-own`;
  mkdirSync(own);
  const at = (folder, ...args) =>
    execFileSync("git", ["-C", folder, "-c", "user.name=ana", "-c", "user.email=ana@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  const git = (...args) => at(root, ...args);
  const commit = (changes) => {
    for (const [path, body] of Object.entries(changes)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), body);
    }
    git("add", "-A");
    git("commit", "-q", "-m", "change");
    return git("rev-parse", "HEAD");
  };
  at(own, "init", "-q", "-b", "main");
  at(own, "commit", "-q", "--allow-empty", "-m", "start");
  at(own, "worktree", "add", "-q", "-b", "review", root);
  return { root, own, git, commit, head: commit(files) };
}

function save(record) {
  const path = join(work, `record-${(count += 1)}.json`);
  writeFileSync(path, JSON.stringify(record));
  return path;
}

const finding = (more = {}) => ({
  id: "F1", pass: "low", file: "src/a.ts", line: 1, severity: "important", summary: "The tide is wrong.", failure: "At noon it reads zero.",
  check: "confirmed", evidence: "Ran it.", decision: "fix", reason: null, fixed_in: "c2", ...more,
});
const pass = (level, more = {}) => ({ id: level, slice: "core", kind: "review", level, commit: "c9", read: ["src/a.ts"], ...more });
/** Low found things at c1, and everything later ran at c9, after the fixes. */
const climbed = () => [pass("low", { commit: "c1" }), pass("medium"), pass("high")];
const healthy = (more = {}) => ({
  version: 1, subject: "tidepool", paths: [], base: null, bar: { agreed: "2026-01-15", max_passes: 20, gate: { command: "npm run check", passed_at: "c9" } },
  excluded: [], slices: [{ name: "core", risk: "normal", files: ["src/a.ts"] }], seams: [], passes: climbed(), findings: [], ...more,
});
/** Commits are c1 to c9 in a row, and every file differs in every commit. */
const repo = (more = {}) => ({ head: "c9", clean: true, files: ["src/a.ts"], known: (commit) => /^c\d$/.test(commit), commitsTo: () => ["c9"], changedIn: () => ["src/a.ts"], blob: (commit, path) => `${path}@${commit}`, wasInScope(commit, path) { return this.blob(commit, path) !== null; }, contains: (commit, older) => older <= commit, ...more });
const messages = (record, view = repo()) => gaps(validate(record), view).map((gap) => `${gap.about}: ${gap.message}`);
const only = (record, expected, view) => {
  const found = messages(record, view);
  assert.equal(found.length, 1, `${expected}: ${found.join(" | ")}`);
  assert.match(found[0], expected);
};

test("a record that meets every rule is healthy", () => {
  assert.deepEqual(messages(healthy()), []);
  assert.deepEqual(messages(healthy({ findings: [finding(), finding({ id: "F2", severity: "minor" }), finding({ id: "F3", check: "rejected", decision: "pending" })] })), []);
});

test("each missing thing is named", () => {
  const bar = (more) => ({ bar: { ...healthy().bar, ...more } });
  only(healthy(bar({ agreed: null })), /owner has not agreed/);
  only(healthy(bar({ gate: { command: null, passed_at: null } })), /no gate command/);
  only(healthy(bar({ gate: { command: "x", passed_at: "c0" } })), /has not passed at the current commit/);
  only(healthy(), /uncommitted changes/, repo({ clean: false }));
  only(healthy(), /no file is in scope/, repo({ files: [] }));
  only(healthy(), /^src\/b\.ts: is in no slice/, repo({ files: ["src/a.ts", "src/b.ts"] }));
  only(healthy({ findings: [finding({ check: "unchecked", severity: "minor" })] }), /F1: has not been checked/);
  only(healthy({ findings: [finding({ check: "rejected", evidence: "" })] }), /F1: is rejected with no evidence/);
  only(healthy({ findings: [finding({ decision: "accept" })] }), /F1: is left unfixed without the owner's own words/);
  only(healthy({ findings: [finding({ fixed_in: "c1" })] }), /F1: names c1 as its fix, but the pass that found it already had that commit/);
});

test("every confirmed defect must be fixed before the next round, minor ones too", () => {
  for (const severity of ["important", "minor"]) {
    assert.deepEqual(messages(healthy({ findings: [finding({ severity, fixed_in: null })] })), [
      "F1: is to be fixed and is not", "core: pass medium ran before these were fixed: F1", "core: pass high ran before these were fixed: F1",
    ]);
    const passes = climbed();
    passes[1].commit = "c3";
    only(healthy({ passes, findings: [finding({ severity, fixed_in: "c5" })] }), /pass medium ran before these were fixed: F1/);
    const asked = messages(healthy({ findings: [finding({ severity, decision: "pending", fixed_in: null })] }))[0];
    assert.match(asked, severity === "minor" ? /never put it to the owner/ : /waits for the owner/);
  }
});

test("no level is skipped, and every climb starts at low", () => {
  const without = (level) => messages(healthy({ passes: climbed().filter((entry) => entry.level !== level) }));
  assert.deepEqual(without("low"), ["core: pass medium is a review at medium, which was not the next step: every climb starts at low", "core: has had no pass at low"]);
  assert.deepEqual(without("medium"), ["core: pass high is a review at high, which was not the next step: medium comes after low, and no level is skipped", "core: has had no pass at medium"]);
  assert.deepEqual(without("high"), ["core: has had no pass at high"]);
  only(healthy({ slices: [{ name: "core", risk: "high", files: ["src/a.ts"] }] }), /no pass at xhigh/);
  const passes = climbed();
  passes[0].read = [];
  only(healthy({ passes }), /low did not read src\/a\.ts/);
});

test("a pass from before the plan proves no level", () => {
  const found = messages(healthy({ passes: [pass("high", { prior: true })] }));
  assert.deepEqual(found, ["low", "medium", "high"].map((level) => `core: has had no pass at ${level}`));
  assert.deepEqual(messages(healthy({ passes: [pass("high", { id: "old", prior: true }), ...climbed()] })), []);
});

test("the effort goes up only as the findings diminish", () => {
  const found = (count, more) => Array.from({ length: count }, (_, index) => finding({ id: `F${index}`, ...more }));
  assert.deepEqual(messages(healthy({ findings: found(2) })), []);
  only(healthy({ findings: found(3) }), /pass medium is a review at medium, which was not the next step: low confirmed 3 important findings; repeat low first/);
  assert.deepEqual(messages(healthy({ findings: found(3, { check: "rejected" }) })), []);
  const again = pass("low", { id: "low2", commit: "c3" });
  assert.deepEqual(messages(healthy({ passes: [climbed()[0], again, ...climbed().slice(1)], findings: found(3) })), []);
});

test("a round split in two is still one round", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const both = { read: files };
  const passes = [pass("low", { commit: "c1" }), pass("low", { id: "rest", commit: "c1", read: ["src/b.ts"] }), pass("medium", both), pass("high", both)];
  const findings = ["F1", "F2", "F3"].map((id) => finding({ id }));
  const slices = [{ name: "core", risk: "normal", files }];
  only(healthy({ slices, passes, findings }), /low confirmed 3 important findings/, repo({ files }));
  // The second pass read everything again, at the same commit: nothing was fixed yet.
  passes[1].read = files;
  only(healthy({ slices, passes, findings }), /low confirmed 3 important findings/, repo({ files }));
  assert.deepEqual(messages(healthy({ slices, passes, findings: findings.slice(0, 2) }), repo({ files })), []);
});

test("the last fixes need a pass at the top level", () => {
  const view = repo({ head: "c9" });
  const passes = climbed();
  passes[2].commit = "c5";
  const record = healthy({ passes, findings: [finding({ pass: "high", severity: "minor", fixed_in: "c9" })] });
  passes[1].commit = "c4";
  assert.deepEqual(messages(record, view), ["core: has changed since its last pass at high: src/a.ts", "core: no pass at high has looked at the fix of: F1"]);
  passes.push(pass("medium", { id: "P4", kind: "fixes" }));
  assert.deepEqual(messages(record, view), [
    "core: pass P4 is a look at the fixes at medium, which was not the next step: it comes only after high, and at that level",
    "core: has changed since its last pass at high: src/a.ts", "core: no pass at high has looked at the fix of: F1",
  ]);
  passes[3].level = "high";
  assert.deepEqual(messages(record, view), []);
});

test("a file that a fix created need not have been read at the lower levels", () => {
  const files = ["src/a.ts", "src/new.ts"];
  const passes = climbed();
  passes[2].read = files;
  const blob = (commit, path) => (path === "src/new.ts" && commit < "c9" ? null : `${path}@${commit}`);
  passes[1].commit = "c5";
  assert.deepEqual(messages(healthy({ slices: [{ name: "core", risk: "normal", files }], passes }), repo({ files, blob })), []);
});

test("three rounds in a row at one level that each need fixes go to the owner", () => {
  const passes = ["c1", "c3", "c5"].map((commit) => pass("low", { id: commit, commit }));
  const findings = passes.map((entry, index) => finding({ id: `F${index}`, pass: entry.id, fixed_in: `c${index * 2 + 2}` }));
  const design = (record) => messages(record).some((line) => /take the design to the owner/.test(line));
  assert.ok(design(healthy({ passes, findings })));
  assert.ok(!design(healthy({ passes, findings: findings.slice(0, 2) })));
});

test("the pass budget is required, and one that ran out stops an unfinished review", () => {
  const bar = (max_passes) => ({ ...healthy().bar, max_passes });
  assert.deepEqual(messages(healthy({ bar: bar(null) })), ["budget: no pass budget is agreed"]);
  assert.deepEqual(messages(healthy({ bar: bar(3) })), []);
  assert.deepEqual(messages(healthy({ bar: bar(2) })), ["budget: 3 passes were run and the owner agreed 2"]);
  const open = { findings: [finding({ check: "unchecked", severity: "minor" })] };
  assert.match(messages(healthy({ bar: bar(3), ...open })).at(-1), /all 3 passes are used; fix everything found/);
  assert.equal(messages(healthy({ bar: bar(4), ...open })).length, 1);
  for (const wrong of [0, 1.5, "10"]) assert.throws(() => validate(healthy({ bar: bar(wrong) })), /max_passes/);
});

test("the points where slices meet climb every level too, and a file has one slice", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const slices = [{ name: "core", risk: "normal", files: ["src/a.ts"] }, { name: "web", risk: "normal", files: ["src/b.ts"] }];
  const web = climbed().map((entry) => ({ ...entry, id: `w-${entry.id}`, slice: "web", read: ["src/b.ts"] }));
  const seams = climbed().map((entry) => ({ ...entry, id: `s-${entry.id}`, slice: "(seams)" }));
  const view = repo({ files });
  assert.deepEqual(messages(healthy({ slices, seams: ["src/a.ts"], passes: [...climbed(), ...web, ...seams] }), view), []);
  assert.match(messages(healthy({ slices, seams: [], passes: [...climbed(), ...web] }), view)[0], /no files are named/);
  assert.deepEqual(messages(healthy({ slices, seams: ["src/a.ts"], passes: [...climbed(), ...web, seams[2]] }), view), [
    "(seams): pass s-high is a review at high, which was not the next step: every climb starts at low", "(seams): has had no pass at low", "(seams): has had no pass at medium",
  ]);
  slices[1].files.push("src/a.ts");
  assert.match(messages(healthy({ slices, seams: ["src/a.ts"] }), view)[0], /is in 2 slices: core, web/);
});

test("a part begins only after the earlier part's fixes are merged", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const slices = [{ name: "core", risk: "normal", files: ["src/a.ts"] }, { name: "web", risk: "normal", files: ["src/b.ts"] }];
  const web = climbed().map((entry) => ({ ...entry, id: `w-${entry.id}`, slice: "web", commit: "c9", read: ["src/b.ts"] }));
  const seams = web.map((entry) => ({ ...entry, id: `s-${entry.id}`, slice: "(seams)" }));
  const all = { slices, seams: ["src/b.ts"], passes: [...climbed(), ...web, ...seams] };
  const view = repo({ files });
  const about = (more) => messages(healthy({ ...all, ...more }), view);
  assert.deepEqual(about({}), []);
  const findings = [finding()];
  const stack = ["web", "(seams)"].map((name) => `${name}: began before the fixes of 'core' were merged; each part has its own pull request, and none is stacked`);
  assert.deepEqual(about({ findings }), stack);
  assert.deepEqual(about({ findings, merges: [{ slice: "web", head: "c3", commit: "c4" }] }), stack);
  assert.deepEqual(about({ findings, merges: [{ slice: "core", head: "c3", commit: "c4" }] }), []);
  assert.deepEqual(about({ findings, base: "c0" }), []);
});

test("a fix still counts after a squash merge replaced its commit", () => {
  const { root, own, git, commit, head } = repository({ "a.ts": "one\n" });
  const fix = commit({ "a.ts": "two\n" });
  const at = (...args) => execFileSync("git", ["-C", own, "-c", "user.name=ana", "-c", "user.email=ana@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  at("merge", "-q", "--squash", "review");
  at("commit", "-q", "-m", "squashed");
  const commitOnMain = at("rev-parse", "HEAD");
  git("switch", "-q", "-c", "next", "main");
  const passes = [pass("low", { commit: head }), pass("medium", { commit: fix }), pass("high", { commit: fix })].map((entry) => ({ ...entry, read: ["a.ts"] }));
  const record = healthy({ slices: [{ name: "core", risk: "normal", files: ["a.ts"] }], passes, findings: [finding({ fixed_in: fix })] });
  record.bar.gate.passed_at = commitOnMain;
  const missing = () => JSON.parse(run("status", save(record), "--repo", root).stdout).missing.map((gap) => gap.message);
  assert.deepEqual(missing(), [`is fixed in ${fix}, which this branch does not contain`]);
  record.merges = [{ slice: "core", head: fix, commit: commitOnMain }];
  assert.deepEqual(missing(), []);
});

test("a review without questions needs the owner's limit, and lists what it chose first", () => {
  const { root } = repository({ "a.ts": "one\n" });
  const out = (name) => ["--out", join(work, `${name}.json`)];
  const auto = ["--auto", "--stage", "building"];
  assert.match(run("init", root, ...out("no"), ...auto).stderr, /--auto needs --passes/);
  assert.match(run("init", root, ...out("no"), "--auto", "--passes", "4").stderr, /--auto needs --stage/);
  assert.match(run("init", root, ...out("no"), "--stage", "new").stderr, /unknown stage/);
  assert.match(run("init", root, ...out("no"), ...auto, "--passes", "4", "--behind-ok").stderr, /owner's choice/);
  for (const wrong of ["0", "-1", "ten", "1.5"]) assert.equal(run("init", root, ...out("no"), "--passes", wrong).code, 2, wrong);
  const read = (name) => JSON.parse(readFileSync(join(work, `${name}.json`), "utf8")).bar;
  assert.equal(run("init", root, ...out("asked"), "--passes", "10").code, 0);
  assert.deepEqual([read("asked").by, read("asked").max_passes, read("asked").agreed], ["owner", 10, null]);
  assert.equal(run("init", root, ...out("auto"), ...auto, "--passes", "10").code, 0);
  assert.deepEqual([read("auto").by, read("auto").max_passes, read("auto").agreed, read("auto").stage], ["auto", 10, null, "building"]);
  assert.equal(read("asked").stage, "finished");

  const choice = { about: "F1", chosen: "Report the change.", passed_over: "Keep it silent." };
  const alone = (more) => healthy({ bar: { ...healthy().bar, by: "auto" }, ...more });
  assert.deepEqual(messages(alone({ choices: [choice] })), []);
  only(alone({ bar: { ...healthy().bar, by: "auto", agreed: null } }), /plan has not been shown/);
  assert.match(run("report", save(alone({ choices: [choice] }))).stdout, /^# Health review: tidepool\n\n## Chosen without asking the owner \(1\)[\s\S]*\*\*F1:\*\* Report the change\. Passed over: Keep it silent\./);
  assert.doesNotMatch(run("report", save(healthy())).stdout, /without asking/);
});

test("a project still being built settles at low, and is never healthy", () => {
  const building = (more) => healthy({ bar: { ...healthy().bar, stage: "building", max_passes: 1 }, passes: [pass("low")], ...more });
  const found = (record) => gaps(validate(record), repo());
  const few = [finding(), finding({ id: "F2" })].map((entry) => ({ ...entry, fixed_in: "c9" }));
  const passes = [pass("low", { commit: "c1" })];
  const settled = building({ passes, findings: few });
  assert.ok(isSettled(settled, found(settled)));
  assert.match(messages(settled)[0], /can be settled but not healthy/);
  assert.ok(!messages(settled).some((line) => /passes are used/.test(line)));

  const many = building({ passes, findings: [...few, finding({ id: "F3", fixed_in: "c9" })] });
  assert.ok(!isSettled(many, found(many)));
  assert.ok(messages(many).some((line) => /confirmed 3 important findings; look for a shared cause, then repeat low/.test(line)));
  for (const more of [{ findings: [finding({ severity: "minor", fixed_in: null })] }, { passes: [] }, { passes: [pass("low", { read: [] })] }]) {
    const open = building({ passes, ...more });
    assert.ok(!isSettled(open, found(open)), JSON.stringify(more));
  }
  const finished = healthy({ passes });
  assert.ok(!isSettled(finished, found(finished)));
  assert.ok(!isSettled(healthy(), found(healthy())));
  assert.match(run("report", save(building({ unfinished: ["The import of old records."] }))).stdout, /still being built[\s\S]*not counted as defects:\n\n- The import of old records\./);
});

test("an excluded folder covers its files, and an excluded file only itself", () => {
  const files = ["src/a.ts", "gen/x.ts", "gen.ts"];
  assert.deepEqual(messages(healthy({ excluded: [{ path: "gen/", reason: "generated" }] }), repo({ files })), ["gen.ts: is in no slice and is not excluded"]);
});

test("a record with a mistake is refused, not read as healthy", () => {
  const bad = [
    { version: 2 }, { subject: "" }, { findings: [finding({ summary: undefined })] }, { findings: [finding({ file: "" })] }, { bar: {} }, { paths: "src" }, { paths: [""] }, { excluded: [{ path: "x" }] }, { slices: [{ name: "(seams)", risk: "normal", files: [] }] },
    { slices: [{ name: "core", risk: "hihg", files: [] }] }, { slices: [{ name: "core", risk: "normal", files: [null] }] }, { passes: [pass("low", { read: [null] })] }, { seams: undefined }, { seams: [""] }, { passes: [pass("hi")] }, { passes: [pass("low", { slice: "cor" })] },
    { passes: [pass("low", { commit: "" })] }, { passes: [pass("low", { prior: "yes" })] }, { passes: [pass("low"), pass("low")] },
    { bar: { ...healthy().bar, by: "me" } }, { choices: [{ about: "F1", chosen: "x", passed_over: "" }] },
    { bar: { ...healthy().bar, by: "auto" }, choices: [{ about: "F1", chosen: "x" }] }, { merges: [{ slice: "cor", head: "a", commit: "b" }] }, { merges: [{ slice: "core", head: "a" }] },
    { bar: { ...healthy().bar, stage: "new" } }, { unfinished: [""] },
    { findings: [finding({ severity: "nit" })] }, { findings: [finding({ pass: "P9" })] }, { findings: [finding(), finding()] },
  ];
  // Not status: its own exit 4, for a repository it cannot use, would hide a record that was accepted.
  assert.equal(run("report", save(healthy())).code, 0);
  for (const more of bad) assert.equal(run("report", save(healthy(more))).code, 4, JSON.stringify(more));
  assert.equal(run("report", join(work, "missing.json")).code, 4);
  writeFileSync(join(work, "broken.json"), "{");
  assert.match(run("report", join(work, "broken.json")).stderr, /not valid JSON/);
});

const row = (content) => JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content }] } });

test("coverage counts numbered lines, and refuses a log with no tool output", () => {
  const source = "const tide = 1;\nconst pool = 2;\n}\n";
  assert.ok(coverageOf(source, linesShown(row("     1\tconst tide = 1;\n     2\tconst pool = 2;"))).read);
  assert.ok(coverageOf(source, linesShown(row([{ type: "text", text: "1\u2192const tide = 1;\n2:const pool = 2;" }]))).read);
  assert.equal(coverageOf(source, linesShown(row("const tide = 1;"))).share, 0.5);
  assert.ok(coverageOf("", new Set()).read);
  assert.throws(() => linesShown('{"message":{"content":"I read every file."}}\n{half'), /no tool output/);
});

test("init, coverage, status, and report work on a real repository", () => {
  const { root, commit, head } = repository({ "src/a.ts": "const tide = 1;\n", "src/b.ts": "const pool = 2;\n", "README.md": "Tides.\n" });
  const out = join(work, "real.json");
  assert.equal(run("init", root, "--out", out, "--path", "./src/").code, 0);
  assert.equal(run("init", root, "--out", out).code, 3);
  const record = JSON.parse(readFileSync(out, "utf8"));
  assert.deepEqual(record.slices[0].files, ["src/a.ts", "src/b.ts"]);

  const log = join(work, "pass.jsonl");
  writeFileSync(log, row("1\tconst tide = 1;"));
  const partial = run("coverage", out, "--repo", root, "--slice", "unsorted", "--log", log);
  assert.equal(partial.code, 1);
  assert.deepEqual(JSON.parse(partial.stdout), { read: ["src/a.ts"], not_read: [{ path: "src/b.ts", share: 0 }] });
  const second = join(work, "second.jsonl");
  writeFileSync(second, row("1\tconst pool = 2;"));
  assert.match(run("coverage", out, "--repo", root, "--slice", "unsorted", "--log", log, "--log", second, "--format", "pretty").stdout, /2 of 2 files read/);
  assert.equal(run("coverage", out, "--repo", root, "--slice", "nope", "--log", log).code, 4);

  record.seams = ["src/a.ts"];
  assert.equal(run("coverage", save(record), "--repo", root, "--slice", "(seams)", "--log", log).code, 0);

  record.bar = { agreed: "2026-01-15", max_passes: 9, gate: { command: "npm test", passed_at: head } };
  record.passes = ["low", "medium", "high"].map((level, index) => ({ id: `P${index + 1}`, slice: "unsorted", kind: "review", level, commit: head, read: ["src/a.ts", "src/b.ts"] }));
  record.findings = [finding({ pass: "P1", severity: "minor", decision: "accept", reason: "Leave it, said the owner." })];
  const path = save(record);
  assert.equal(run("status", path, "--repo", root).code, 0);
  assert.match(run("status", path, "--repo", root, "--format", "pretty").stdout, /^Passes: 3 of 9\nHealthy at /);
  assert.match(run("report", path).stdout, /## Minor \(1\)[\s\S]*At noon it reads zero\.[\s\S]*accept\. Leave it, said the owner\./);

  commit({ "src/a.ts": "const tide = 3;\n" });
  const later = run("status", path, "--repo", root);
  assert.equal(later.code, 1);
  assert.deepEqual(JSON.parse(later.stdout).missing.map((gap) => gap.about), ["gate", "unsorted"]);
});

test("init refuses a repository that is behind its remote, until the owner says so", () => {
  const { root, git, commit, head } = repository({ "a.ts": "one\n" });
  const newer = commit({ "a.ts": "two\n" });
  git("update-ref", "refs/remotes/origin/main", newer);
  git("update-ref", "refs/heads/main", newer);
  const out = join(work, "behind.json");
  assert.equal(run("init", root, "--out", join(work, "level.json")).code, 0);
  git("reset", "-q", "--hard", head);
  const refused = run("init", root, "--out", out);
  assert.equal(refused.code, 3);
  assert.match(refused.stderr, /is 1 commit behind origin\/main; ask the owner/);
  assert.equal(run("init", root, "--behind-ok", "--out", out).code, 0);
});

test("a worktree from newer code does not hide that the owner's copy is behind", () => {
  const { root, git, head } = repository({ "a.ts": "one\n" });
  git("update-ref", "refs/remotes/origin/main", head);
  const refused = run("init", root, "--out", join(work, "hidden.json"));
  assert.equal(refused.code, 3);
  assert.match(refused.stderr, /is 1 commit behind origin\/main/);
  git("update-ref", "refs/heads/main", head);
  assert.equal(run("init", root, "--out", join(work, "hidden.json")).code, 0);
});

test("a review needs a worktree, not the repository's own checkout", () => {
  const { own } = repository({ "a.ts": "one\n" });
  const refused = run("init", own, "--behind-ok", "--out", join(work, "own.json"));
  assert.equal(refused.code, 3);
  assert.match(refused.stderr, /own checkout; add a worktree/);
});

test("a changeset holds only what changed since its base", () => {
  const { root, commit, head } = repository({ "a.ts": "one\n", "b.ts": "two\n" });
  commit({ "b.ts": "three\n" });
  const out = join(work, "range.json");
  assert.equal(run("init", root, "--out", out, "--base", head).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")).slices[0].files, ["b.ts"]);
  assert.equal(run("init", root, "--out", join(work, "none.json"), "--base", "no-such-ref").code, 4);
});

test("a wrong command line exits 2, and help names each command", () => {
  for (const args of [[], ["fix"], ["status"], ["status", "r.json"], ["report", "a", "b"], ["init", "x", "--out"], ["init", "x", "--out", "--auto"], ["report", "x", "--repo", "y"], ["status", "x", "--repo", "y", "--format", "xml"]]) {
    assert.equal(run(...args).code, 2, args.join(" "));
  }
  assert.equal(run("--help").stdout, HELP);
  assert.match(run("status", "r.json", "--format", "pretty").stderr, /^Error: status needs --repo\n {2}Fix: /);
  assert.equal(run("status", save(healthy()), "--repo", work).code, 4);
});

test("a slice or seam that names no file in scope is reported", () => {
  only(healthy({ slices: [{ name: "core", risk: "normal", files: ["src/a.ts", "src/typo.ts"] }] }), /^core: names files that are not in scope: src\/typo\.ts/);
  const files = ["src/a.ts", "src/b.ts"];
  const slices = [{ name: "core", risk: "normal", files: ["src/a.ts"] }, { name: "web", risk: "normal", files: ["src/b.ts"] }];
  const web = climbed().map((entry) => ({ ...entry, id: `w-${entry.id}`, slice: "web", read: ["src/b.ts"] }));
  assert.ok(messages(healthy({ slices, seams: ["src/typo.ts"], passes: [...climbed(), ...web] }), repo({ files })).includes("(seams): names files that are not in scope: src/typo.ts"));
});

test("each pass of the last round counts, and a fix needs a later pass that had it", () => {
  const passes = [...climbed(), pass("high", { id: "rest" })];
  passes[1].commit = passes[2].commit = passes[3].commit = "c5";
  const files = { blob: (commit, path) => path };
  // The fix is in a file outside the part, so no file of the part changed.
  const record = healthy({ passes, findings: [finding({ pass: "high", severity: "minor", file: "lib/b.ts", fixed_in: "c7" })] });
  only(record, /no pass at high has looked at the fix of: F1/, repo(files));
  passes.push(pass("high", { id: "early", kind: "fixes", commit: "c6" }));
  assert.deepEqual(messages(record, repo(files)), ["core: pass early ran before these were fixed: F1", "core: no pass at high has looked at the fix of: F1"]);
  passes[4].commit = "c8";
  assert.deepEqual(messages(record, repo(files)), []);
});

test("a clean look at the last fixes ends three rounds at the top level", () => {
  const tops = ["c3", "c5", "c7"].map((commit) => pass("high", { id: commit, commit }));
  const findings = tops.map((entry, index) => finding({ id: `F${index}`, pass: entry.id, fixed_in: `c${index * 2 + 4}` }));
  const passes = [pass("low", { commit: "c1" }), pass("medium", { commit: "c2" }), ...tops];
  assert.ok(messages(healthy({ passes, findings })).some((line) => /take the design to the owner/.test(line)));
  passes.push(pass("high", { id: "last", kind: "fixes" }));
  assert.deepEqual(messages(healthy({ passes, findings })), []);
  // An earlier look that found something does not matter once its fix was looked at too.
  passes.splice(-1, 0, pass("high", { id: "first", kind: "fixes", commit: "c8" }));
  assert.deepEqual(messages(healthy({ passes, findings: [...findings, finding({ id: "F9", pass: "first", fixed_in: "c9" })] })), []);
});

test("a file of short lines counts as read only when it was shown", () => {
  assert.equal(coverageOf("a\nb\n", new Set()).read, false);
  assert.ok(coverageOf("a\nb\n", linesShown(row("1\ta\n2\tb"))).read);
  assert.ok(coverageOf("\n \n", new Set()).read);
});

test("an entry that is not an object is refused, and names its field", () => {
  for (const field of ["findings", "passes", "slices", "excluded", "merges"]) {
    const refused = run("status", save(healthy({ [field]: [null] })), "--repo", ".");
    assert.equal(refused.code, 4, field);
    assert.match(refused.stderr, new RegExp(`${field} holds an entry that is not an object`));
  }
  assert.equal(run("report", save(healthy({ bar: { ...healthy().bar, by: "auto" }, choices: [null] }))).code, 4);
});

test("init refuses a path that matches nothing, and leaves links out", () => {
  const { root, git } = repository({ "src/a.ts": "one\n", "lib/b.ts": "two\n" });
  const refused = run("init", root, "--out", join(work, "typo.json"), "--path", "src", "--path", "libb");
  assert.equal(refused.code, 4);
  assert.match(refused.stderr, /no committed file matches --path 'libb'/);
  symlinkSync("a.ts", join(root, "src/link.ts"));
  git("add", "-A");
  git("commit", "-q", "-m", "link");
  const out = join(work, "links.json");
  assert.equal(run("init", root, "--out", out).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")).slices[0].files, ["lib/b.ts", "src/a.ts"]);
});

test("a changeset keeps its scope after its base branch is merged in", () => {
  const { root, own, git, commit } = repository({ "a.ts": "one\n" });
  git("update-ref", "refs/heads/main", "HEAD");
  execFileSync("git", ["-C", own, "reset", "-q", "--hard"]);
  commit({ "b.ts": "two\n" });
  const out = join(work, "moving.json");
  assert.equal(run("init", root, "--out", out, "--base", "main").code, 0);
  const elsewhere = `${root}-elsewhere`;
  git("worktree", "add", "-q", "--detach", elsewhere, "main");
  writeFileSync(join(elsewhere, "c.ts"), "three\n");
  execFileSync("git", ["-C", elsewhere, "add", "-A"]);
  execFileSync("git", ["-C", elsewhere, "-c", "user.name=ana", "-c", "user.email=ana@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", "other work"]);
  git("update-ref", "refs/heads/main", execFileSync("git", ["-C", elsewhere, "rev-parse", "HEAD"], { encoding: "utf8" }).trim());
  git("merge", "-q", "--no-edit", "main");
  const about = JSON.parse(run("status", out, "--repo", root).stdout).missing.map((gap) => gap.about);
  assert.ok(!about.includes("c.ts"), about.join(", "));
});

test("a remote with another name counts, and one with no known branch gets a warning", () => {
  const { root, git, commit, head } = repository({ "a.ts": "one\n" });
  const newer = commit({ "a.ts": "two\n" });
  git("update-ref", "refs/heads/main", head);
  git("remote", "add", "upstream", "https://example.invalid/tide.git");
  git("update-ref", "refs/remotes/upstream/main", newer);
  assert.match(run("init", root, "--out", join(work, "upstream.json")).stderr, /is 1 commit behind upstream\/main/);
  git("update-ref", "-d", "refs/remotes/upstream/main");
  const unknown = run("init", root, "--out", join(work, "unknown.json"));
  assert.equal(unknown.code, 0);
  assert.match(unknown.stderr, /^Warning: .*no default branch/);
});

test("a commit that is unknown, or a name that moves, proves nothing", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const slices = [{ name: "core", risk: "normal", files }];
  const blob = (commit, path) => (/^c\d$/.test(commit) ? `${path}@${commit}` : null);
  const passes = [pass("low", { commit: "gone" }), pass("medium", { read: files }), pass("high", { read: files })];
  only(healthy({ slices, passes }), /^low: names the commit 'gone', which is not the full hash/, repo({ files, blob }));
  const { root, commit, head } = repository({ "a.ts": "one\n" });
  const record = healthy({ slices: [{ name: "core", risk: "normal", files: ["a.ts"] }], passes: climbed().map((entry) => ({ ...entry, commit: "HEAD", read: ["a.ts"] })) });
  record.bar.gate.passed_at = head;
  const about = (more) => JSON.parse(run("status", save({ ...record, ...more }), "--repo", root).stdout).missing.map((gap) => gap.about);
  assert.deepEqual(about(), ["low", "medium", "high"]);
  const fixed = commit({ "a.ts": "two\n" });
  record.bar.gate.passed_at = fixed;
  record.passes = climbed().map((entry, index) => ({ ...entry, commit: index === 0 ? head : fixed, read: ["a.ts"] }));
  assert.deepEqual(about({ findings: [finding({ fixed_in: "HEAD" })] }), ["F1"]);
  assert.deepEqual(about({ findings: [finding({ fixed_in: fixed })] }), []);
  assert.deepEqual(about({ merges: [{ slice: "core", head: "review", commit: fixed }] }), ["core"]);
});

test("a part begins only after the earlier part finished its climb", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const slices = [{ name: "core", risk: "normal", files: ["src/a.ts"] }, { name: "web", risk: "normal", files: ["src/b.ts"] }];
  const [low, medium, high] = climbed();
  const web = climbed().map((entry) => ({ ...entry, id: `w-${entry.id}`, slice: "web", commit: "c9", read: ["src/b.ts"] }));
  const seams = web.map((entry) => ({ ...entry, id: `s-${entry.id}`, slice: "(seams)" }));
  const view = repo({ files });
  const record = (passes, more) => healthy({ slices, seams: ["src/b.ts"], passes, ...more });
  only(record([low, web[0], medium, high, ...web.slice(1), ...seams]), /^web: pass w-low ran before 'core' had finished its climb/, view);
  // A defect found before the plan was agreed has a fix to merge as well.
  const prior = record([pass("low", { id: "old", commit: "c1", prior: true }), low, medium, high, ...web, ...seams], { findings: [finding({ pass: "old" })] });
  assert.match(messages(prior, view)[0], /^web: began before the fixes of 'core' were merged/);
  // A later part may change an earlier one, which then needs another look.
  assert.deepEqual(messages(record([low, medium, high, ...web, ...seams, pass("high", { id: "again", kind: "fixes" })]), view), []);
  const building = record([low, web[0]], { bar: { ...healthy().bar, stage: "building" } });
  assert.ok(!messages(building, view).some((line) => /finished its climb/.test(line)));
});

test("a project still being built is not settled while it holds code no pass has read", () => {
  const { root, commit, head } = repository({ "a.ts": "one\n", "b.ts": "one\n" });
  const record = healthy({ slices: [{ name: "core", risk: "normal", files: ["a.ts", "b.ts"] }], passes: [pass("low", { commit: head, read: ["a.ts", "b.ts"] })] });
  record.bar.stage = "building";
  const look = (at) => {
    record.bar.gate.passed_at = at;
    return JSON.parse(run("status", save(record), "--repo", root).stdout);
  };
  assert.equal(look(head).settled, true);
  const fix = commit({ "a.ts": "two\n" });
  record.findings = [finding({ file: "a.ts", fixed_in: fix })];
  assert.equal(look(fix).settled, true);
  const more = commit({ "b.ts": "two\n", "c.ts": "new\n" });
  record.slices[0].files.push("c.ts");
  const open = look(more);
  assert.equal(open.settled, false);
  assert.ok(open.missing.some((gap) => gap.message === "holds code that no pass has read and no fix explains: b.ts, c.ts"));
  record.passes.push(pass("low", { id: "again", commit: more, read: ["b.ts", "c.ts"] }));
  assert.equal(look(more).settled, true);
});

test("a look at a fix counts when the rest of the round was read after it", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const passes = [pass("low", { commit: "c1", read: files }), pass("medium", { commit: "c2", read: files }), pass("high", { commit: "c5" }), pass("high", { id: "look", kind: "fixes" }), pass("high", { id: "rest", read: ["src/b.ts"] })];
  const record = healthy({ slices: [{ name: "core", risk: "normal", files }], passes, findings: [finding({ pass: "high", fixed_in: "c7" })] });
  assert.deepEqual(messages(record, repo({ files })), []);
});

test("a repeat that read nothing, or not everything, is no reason to go up", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const passes = [pass("low", { commit: "c1", read: files }), pass("low", { id: "again", commit: "c3", read: [] }), pass("medium", { read: files }), pass("high", { read: files })];
  const findings = ["F1", "F2", "F3"].map((id) => finding({ id }));
  const slices = [{ name: "core", risk: "normal", files }];
  const up = /pass medium is a review at medium, which was not the next step: low confirmed 3 important findings; repeat low first/;
  only(healthy({ slices, passes, findings }), up, repo({ files }));
  passes[1].read = ["src/a.ts"];
  only(healthy({ slices, passes, findings }), up, repo({ files }));
  passes[1].read = files;
  assert.deepEqual(messages(healthy({ slices, passes, findings }), repo({ files })), []);
  // Its findings are its own: they do not join the round before it.
  passes[1].read = [];
  const late = messages(healthy({ slices, passes, findings: [finding({ fixed_in: "c4" }), finding({ id: "F2", pass: "again", fixed_in: "c5" })] }), repo({ files }));
  assert.ok(late.includes("core: pass again ran before these were fixed: F1"), late.join(" | "));
});

test("a clean worktree is clean where the repository sets a filter, and untracked files are seen", () => {
  const { root, git } = repository({ "a.ts": "one\n" });
  git("config", "filter.tide.clean", "tr a-z A-Z");
  git("config", "status.showUntrackedFiles", "no");
  writeFileSync(join(root, ".gitattributes"), "*.ts filter=tide\n");
  git("add", "--renormalize", "-A");
  git("add", "-A");
  git("commit", "-q", "-m", "filter");
  const about = () => {
    // A new time on the file makes Git read it again.
    utimesSync(join(root, "a.ts"), new Date(), new Date(Date.now() - 60_000));
    return JSON.parse(run("status", save(healthy()), "--repo", root).stdout).missing.map((gap) => gap.about);
  };
  assert.equal(git("show", "HEAD:a.ts"), "ONE");
  assert.ok(!about().includes("tree"));
  writeFileSync(join(root, "new.md"), "new\n");
  assert.ok(about().includes("tree"));
  rmSync(join(root, "new.md"));
  writeFileSync(join(root, "a.ts"), "three\n");
  assert.ok(about().includes("tree"));
});

test("a base that shares no history with the branch is named, not reported as a defect", () => {
  const { root, git } = repository({ "a.ts": "one\n" });
  const alone = git("commit-tree", "-m", "alone", git("rev-parse", "HEAD^{tree}"));
  const refused = run("init", root, "--out", join(work, "alone.json"), "--base", alone);
  assert.equal(refused.code, 4);
  assert.match(refused.stderr, /shares no history/);
});

test("a repeat that did not read everything does not settle a project still being built", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const many = ["F1", "F2", "F3"].map((id) => finding({ id, fixed_in: "c9" }));
  const record = healthy({ slices: [{ name: "core", risk: "normal", files }], passes: [pass("low", { commit: "c1", read: files }), pass("low", { id: "again", read: [] })], findings: many });
  record.bar.stage = "building";
  const settled = () => isSettled(record, gaps(validate(record), repo({ files })));
  assert.equal(settled(), false);
  record.passes[1].read = ["src/a.ts"];
  assert.equal(settled(), false);
  record.passes[1].read = files;
  assert.equal(settled(), true);
});

test("a fix outside the part needs a look, whichever pass found the defect", () => {
  const same = repo({ blob: (commit, path) => path });
  const open = /no pass at high has looked at the fix of: F1/;
  const late = finding({ file: "lib/b.ts", fixed_in: "c9" });
  const passes = [pass("low", { commit: "c1" }), pass("medium", { commit: "c2" }), pass("high", { commit: "c5" })];
  only(healthy({ passes: [pass("low", { id: "old", commit: "c1", prior: true }), ...passes], findings: [{ ...late, pass: "old" }] }), open, same);
  // An empty repeat at the top is no look, and a full one is.
  const again = pass("high", { id: "again", read: [] });
  only(healthy({ passes: [...passes, again], findings: [{ ...late, pass: "high" }] }), open, same);
  assert.deepEqual(messages(healthy({ passes: [...passes, { ...again, read: ["src/a.ts"] }], findings: [{ ...late, pass: "high" }] }), same), []);
  // A look found it, and the next round began before it was fixed.
  const look = pass("high", { id: "look", kind: "fixes", commit: "c6" });
  const found = messages(healthy({ passes: [...passes, look, pass("high", { id: "next", commit: "c7" })], findings: [{ ...late, pass: "look" }] }), same);
  assert.deepEqual(found, ["core: pass next ran before these were fixed: F1", "core: no pass at high has looked at the fix of: F1"]);
});

test("looks at the fixes count towards three rounds in a row", () => {
  const passes = [pass("low", { commit: "c1" }), pass("medium", { commit: "c2" }), pass("high", { commit: "c3" }), pass("high", { id: "L1", kind: "fixes", commit: "c5" }), pass("high", { id: "L2", kind: "fixes", commit: "c7" })];
  const findings = ["high", "L1", "L2"].map((id, index) => finding({ id: `F${index}`, pass: id, fixed_in: `c${index * 2 + 4}` }));
  const design = () => messages(healthy({ passes, findings })).some((line) => /take the design to the owner/.test(line));
  assert.ok(design());
  passes.push(pass("high", { id: "L3", kind: "fixes" }));
  assert.ok(!design());
});

test("a setting that shows signatures does not disturb the list of commits", () => {
  const { root, git, commit, head } = repository({ "a.ts": "one\n" });
  const mark = join(work, "gpg-ran");
  const gpg = join(work, "gpg.sh");
  writeFileSync(gpg, `#!/bin/sh\ntouch '${mark}'\necho 'gpg: a line that is no commit' >&2\n`, { mode: 0o755 });
  commit({ "a.ts": "two\n" });
  const signed = git("cat-file", "commit", "HEAD").replace("\n\n", "\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n aaaa\n -----END PGP SIGNATURE-----\n\n");
  const fix = execFileSync("git", ["-C", root, "hash-object", "-t", "commit", "-w", "--stdin"], { input: `${signed}\n`, encoding: "utf8" }).trim();
  git("reset", "-q", "--hard", fix);
  git("config", "log.showSignature", "true");
  git("config", "gpg.program", gpg);
  const record = healthy({ slices: [{ name: "core", risk: "normal", files: ["a.ts"] }], passes: [pass("low", { commit: head, read: ["a.ts"] })], findings: [finding({ fixed_in: fix })] });
  Object.assign(record.bar, { stage: "building", gate: { command: "x", passed_at: fix } });
  assert.equal(JSON.parse(run("status", save(record), "--repo", root).stdout).settled, true);
  assert.ok(!existsSync(mark), "gpg ran");
});

test("status runs no filter from a submodule's settings", () => {
  const inner = repository({ "x.ts": "one\n", ".gitattributes": "*.ts filter=tide\n" });
  const { root, git } = repository({ "a.ts": "one\n" });
  git("-c", "protocol.file.allow=always", "submodule", "add", "-q", inner.root, "sub");
  git("commit", "-q", "-m", "sub");
  const mark = join(work, "sub-ran");
  git("-C", join(root, "sub"), "config", "filter.tide.clean", `touch '${mark}'; cat`);
  writeFileSync(join(root, "sub/x.ts"), "two\n");
  assert.equal(run("status", save(healthy()), "--repo", root).code, 1);
  assert.ok(!existsSync(mark), "the filter ran");
});

test("a file missed at one level cannot be made up after the part went up", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const slices = [{ name: "core", risk: "normal", files }];
  const passes = [pass("low"), pass("medium", { read: files }), pass("high", { read: files }), pass("low", { id: "late", read: ["src/b.ts"] })];
  assert.deepEqual(messages(healthy({ slices, passes }), repo({ files })), [
    "core: pass medium is a review at medium, which was not the next step: low did not read src/b.ts", "core: pass late is a review at low, which was not the next step: the part had already reached high",
  ]);
  assert.deepEqual(messages(healthy({ slices, passes: [passes[0], passes[3], passes[1], passes[2]] }), repo({ files })), []);
});

test("a file that the last fix created needs a look at the top level, of either kind", () => {
  const files = ["src/a.ts", "src/new.ts"];
  const blob = (commit, path) => (path === "src/new.ts" && commit < "c9" ? null : path);
  const slices = [{ name: "core", risk: "normal", files }];
  const passes = [pass("low", { commit: "c1" }), pass("medium", { commit: "c2" }), pass("high", { commit: "c5" })];
  only(healthy({ slices, passes }), /has changed since its last pass at high: src\/new\.ts/, repo({ files, blob }));
  passes.push(pass("high", { id: "look", kind: "fixes", read: ["src/new.ts"] }));
  assert.deepEqual(messages(healthy({ slices, passes }), repo({ files, blob })), []);
});

test("a part is not finished while a fix from its top level has had no look", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const slices = [{ name: "core", risk: "normal", files: ["src/a.ts"] }, { name: "web", risk: "normal", files: ["src/b.ts"] }];
  const core = [pass("low", { commit: "c1" }), pass("medium", { commit: "c1" }), pass("high", { commit: "c1" })];
  const later = ["web", "(seams)"].flatMap((slice) => climbed().map((entry) => ({ ...entry, id: `${slice}-${entry.id}`, slice, commit: "c5", read: ["src/b.ts"] })));
  const look = pass("high", { id: "look", kind: "fixes", commit: "c3" });
  const record = (passes) => healthy({ slices, seams: ["src/b.ts"], passes, findings: [finding({ pass: "high" })], merges: [{ slice: "core", head: "c3", commit: "c4" }] });
  const view = repo({ files, blob: (commit, path) => path });
  assert.deepEqual(messages(record([...core, look, ...later]), view), []);
  assert.deepEqual(messages(record([...core, ...later, look]), view), ["web", "(seams)"].map((name) => `${name}: pass ${name}-low ran before 'core' had finished its climb; finish one part before the next`));
});

test("a look that was split in two counts once towards three rounds", () => {
  const passes = [pass("low", { commit: "c1" }), pass("medium", { commit: "c1" }), pass("high", { commit: "c1" }), pass("high", { id: "x", kind: "fixes", commit: "c5" }), pass("high", { id: "y", kind: "fixes", commit: "c5" })];
  const findings = [["high", "c4"], ["x", "c6"], ["y", "c6"]].map(([id, fixed_in]) => finding({ id: `F-${id}`, pass: id, fixed_in }));
  const design = () => messages(healthy({ passes, findings })).some((line) => /take the design to the owner/.test(line));
  assert.ok(!design());
  passes[4].commit = "c7";
  assert.ok(design());
});

test("a pass where slices meet has no meaning in a record with one slice", () => {
  const record = healthy({ passes: [...climbed(), pass("low", { id: "s", slice: "(seams)" })] });
  only(record, /^s: is for the points where slices meet, and there is only one slice/);
});

test("init takes the whole repository when one of the paths is its root", () => {
  const { root } = repository({ "src/a.ts": "one\n", "b.ts": "two\n" });
  const out = join(work, "whole.json");
  assert.equal(run("init", root, "--out", out, "--path", ".", "--path", "src").code, 0);
  const record = JSON.parse(readFileSync(out, "utf8"));
  assert.deepEqual([record.paths, record.slices[0].files], [[], ["b.ts", "src/a.ts"]]);
});

test("coverage of no files is refused, and so is a repository without a worktree", () => {
  const { root, own } = repository({ "a.ts": "one\n" });
  const log = join(work, "some.jsonl");
  writeFileSync(log, row("one"));
  const refused = run("coverage", save(healthy()), "--repo", root, "--slice", "(seams)", "--log", log);
  assert.equal(refused.code, 4);
  assert.match(refused.stderr, /names no files/);
  const bare = `${root}-bare`;
  execFileSync("git", ["clone", "-q", "--bare", own, bare], { stdio: "ignore" });
  assert.equal(run("status", save(healthy()), "--repo", bare).code, 4);
});

test("the repository named is the one used, whatever GIT_DIR says", () => {
  const { root, own } = repository({ "a.ts": "one\n" });
  process.env.GIT_DIR = join(own, ".git");
  try {
    assert.equal(run("init", root, "--out", join(work, "git-dir.json")).code, 0);
  } finally {
    delete process.env.GIT_DIR;
  }
});

test("a look at the fixes comes only after the top level", () => {
  const three = ["F1", "F2", "F3"].map((id) => finding({ id, pass: "x", fixed_in: "c4" }));
  const passes = [pass("low", { commit: "c1" }), pass("low", { id: "x", kind: "fixes", commit: "c2" }), pass("medium"), pass("high")];
  only(healthy({ passes, findings: three }), /pass x is a look at the fixes at low, which was not the next step: it comes only after high/);
  const building = healthy({ passes: passes.slice(0, 2), findings: three });
  building.bar.stage = "building";
  assert.ok(!isSettled(building, gaps(validate(building), repo())));
});

test("a step that is not the next one is reported, whatever it is", () => {
  only(healthy({ passes: [...climbed(), pass("medium", { id: "down" })] }), /pass down is a review at medium, which was not the next step: the part had already reached high/);
});

test("a look at the fixes counts for a fix only when it read what the fix changed", () => {
  const same = { blob: (commit, path) => path };
  const open = /no pass at high has looked at the fix of: F1/;
  const passes = [pass("low", { commit: "c1" }), pass("medium", { commit: "c1" }), pass("high", { commit: "c1" }), pass("high", { id: "look", kind: "fixes" })];
  const record = healthy({ passes, findings: [finding({ pass: "high", file: "lib/b.ts" })] });
  const outside = repo({ ...same, changedIn: () => ["lib/b.ts", "lib/c.ts"] });
  only(record, open, outside);
  passes[3].read = ["lib/b.ts"];
  only(record, open, outside);
  passes[3].read = ["lib/b.ts", "lib/c.ts"];
  assert.deepEqual(messages(record, outside), []);
  // One look, split in two at the same commit.
  passes[3].read = ["lib/b.ts"];
  passes[4] = pass("high", { id: "rest", kind: "fixes", read: ["lib/c.ts"] });
  assert.deepEqual(messages(record, outside), []);
  passes.pop();
  // A round over the part sees a fix that changed the part, with its test elsewhere.
  passes[3] = pass("high", { id: "again" });
  only(record, open, outside);
  assert.deepEqual(messages(record, repo({ ...same, changedIn: () => ["src/a.ts", "tests/a.ts"] })), []);
});

test("a merge counts only for the fixes that it held", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const slices = [{ name: "core", risk: "normal", files: ["src/a.ts"] }, { name: "web", risk: "normal", files: ["src/b.ts"] }];
  const core = [pass("low", { commit: "c1" }), pass("medium", { commit: "c2" }), pass("high", { commit: "c5" })];
  const later = ["web", "(seams)"].flatMap((slice) => climbed().map((entry) => ({ ...entry, id: `${slice}-${entry.id}`, slice, commit: "c7", read: ["src/b.ts"] })));
  const found = (head) => messages(healthy({ slices, seams: ["src/b.ts"], passes: [...core, ...later], findings: [finding({ pass: "medium", fixed_in: "c4" })], merges: [{ slice: "core", head, commit: "c6" }] }), repo({ files, blob: (commit, path) => path }));
  assert.deepEqual(found("c5"), []);
  assert.deepEqual(found("c2").map((line) => line.split(" were")[0]), ["web: began before the fixes of 'core'", "(seams): began before the fixes of 'core'"]);
});

test("the points where slices meet come after every slice, begun or not", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const slices = [{ name: "core", risk: "normal", files: ["src/a.ts"] }, { name: "web", risk: "normal", files: ["src/b.ts"] }];
  const [web, seams] = ["web", "(seams)"].map((slice) => climbed().map((entry) => ({ ...entry, id: `${slice}-${entry.id}`, slice, commit: "c9", read: ["src/b.ts"] })));
  for (const base of [null, "c0"]) {
    const found = (passes) => messages(healthy({ slices, base, seams: ["src/b.ts"], passes }), repo({ files }));
    assert.deepEqual(found([...climbed(), ...web, ...seams]), []);
    assert.deepEqual(found([...climbed(), ...seams, ...web]), ["(seams): pass (seams)-low ran before 'web' had finished its climb; finish one part before the next"]);
  }
});

test("three rounds in a row stop a review that asks, and redirect one that does not", () => {
  const passes = ["c1", "c3", "c5"].map((commit) => pass("low", { id: commit, commit }));
  const findings = passes.map((entry, index) => finding({ id: `F${index}`, pass: entry.id, fixed_in: `c${index * 2 + 2}` }));
  const line = (by) => messages(healthy({ passes, findings, bar: { ...healthy().bar, by } })).find((entry) => /3 rounds in a row/.test(entry));
  assert.match(line("owner"), /take the design to the owner/);
  assert.match(line("auto"), /look for the shared cause, take the redesign you recommend, log it in choices and redesigns, and go on/);
});

test("the files that a commit changed come from Git", () => {
  const { root, commit, head } = repository({ "a.ts": "one\n" });
  const fix = commit({ "lib/b.ts": "two\n" });
  const record = healthy({
    slices: [{ name: "core", risk: "normal", files: ["a.ts"] }], paths: ["a.ts"], findings: [finding({ pass: "high", fixed_in: fix })],
    passes: [...["low", "medium", "high"].map((level) => pass(level, { commit: head, read: ["a.ts"] })), pass("high", { id: "look", kind: "fixes", commit: fix, read: ["a.ts"] })],
  });
  record.bar.gate.passed_at = fix;
  assert.match(run("status", save(record), "--repo", root).stdout, /has looked at the fix of: F1/);
  record.passes[3].read = ["lib/b.ts"];
  assert.equal(run("status", save(record), "--repo", root).code, 0);
});

const next = (record, view = repo()) => nextStep(validate(record), view);
const auto = (more = {}) => ({ bar: { ...healthy().bar, by: "auto", ...more } });

test("no review may stop while a confirmed defect is unfixed, with or without passes left", () => {
  const passes = ["c1", "c3", "c5", "c7"].map((commit) => pass("low", { id: commit, commit }));
  const fixed = passes.slice(0, 3).map((entry, index) => finding({ id: `F${index}`, pass: entry.id, fixed_in: `c${index * 2 + 2}` }));
  const open = ["F7", "F8"].map((id) => finding({ id, pass: "c7", decision: "pending", fixed_in: null }));
  for (const max_passes of [9, 4]) {
    const step = next(healthy({ ...auto({ max_passes }), passes, findings: [...fixed, ...open] }));
    assert.equal(step.may_stop, false);
    assert.match(step.next, /^fix F7, F8 now, choosing each fix yourself/);
  }
  assert.match(messages(healthy({ ...auto(), passes, findings: [...fixed, ...open] }))[0], /F7: is not fixed; choose the fix yourself/);
  const minor = finding({ id: "F9", pass: "c7", severity: "minor", fixed_in: null });
  assert.deepEqual(next(healthy({ passes, findings: [...fixed, ...open, minor] })), { may_stop: false, next: "fix F9 now; a fix uses no pass" });
  assert.equal(next(healthy({ passes, findings: [...fixed, ...open] })).may_stop, true, "the owner may be asked once the rest is fixed");
  assert.match(next(healthy({ findings: [finding({ check: "unchecked" })] })).next, /^check F1 against the code/);
});

test("a review goes on until it is healthy, or its passes are used and everything is fixed", () => {
  const low = [pass("low", { commit: "c1" })];
  const three = ["F1", "F2", "F3"].map((id) => finding({ id }));
  const step = (more, view) => next(healthy({ ...auto(), ...more }), view);
  assert.deepEqual(step({ passes: [] }), { may_stop: false, next: "run a review of 'core' at low" });
  assert.deepEqual(step({ passes: low, findings: three }), { may_stop: false, next: "run a review of 'core' at low" });
  assert.deepEqual(step({ passes: low, findings: three.slice(1) }), { may_stop: false, next: "run a review of 'core' at medium" });
  const top = climbed().map((entry, index) => ({ ...entry, commit: `c${index + 1}` }));
  assert.deepEqual(step({ passes: top, findings: [finding({ pass: "high", fixed_in: "c9" })] }), { may_stop: false, next: "run a look at the fixes of 'core' at high" });
  assert.deepEqual(step({}), { may_stop: true, next: "report that it is healthy" });
  const spent = step({ ...auto({ max_passes: 1 }), passes: low, findings: three });
  assert.equal(spent.may_stop, true);
  assert.match(spent.next, /everything found is fixed.*not finished/);
  assert.match(step({ passes: low }, repo({ clean: false })).next, /^commit the changes/);
  assert.match(step({ bar: { ...auto().bar, gate: { command: "x", passed_at: "c1" } }, passes: low }).next, /^run the gate/);
  assert.equal(step({ bar: { ...auto().bar, agreed: null }, passes: [] }).may_stop, false);
  assert.equal(next(healthy({ bar: { ...healthy().bar, agreed: null }, passes: [] })).may_stop, true);
});

test("a finished part waits for its merge, and only then the next one begins", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const slices = [{ name: "core", risk: "normal", files: ["src/a.ts"] }, { name: "web", risk: "normal", files: ["src/b.ts"] }];
  const record = { ...auto(), slices, seams: ["src/a.ts"], findings: [finding()] };
  assert.match(next(healthy(record), repo({ files })).next, /pull request.*merged/);
  assert.equal(next(healthy(record), repo({ files })).may_stop, true);
  assert.deepEqual(next(healthy({ ...record, merges: [{ slice: "core", head: "c9", commit: "c9" }] }), repo({ files })), { may_stop: false, next: "run a review of 'web' at low" });
});

test("a defect is not fixed because fixed_in says something", () => {
  const spent = { bar: { ...healthy().bar, max_passes: 3 } };
  for (const fixed_in of ["abc", "c1", "c8"]) {
    const step = next(healthy({ ...spent, findings: [finding({ fixed_in })] }), repo({ contains: (commit, older) => older <= commit && older !== "c8" }));
    assert.equal(step.may_stop, false, fixed_in);
    assert.match(step.next, /^correct fixed_in of F1, add the merge that replaced it to merges, or fix it now/);
  }
  assert.deepEqual(next(healthy({ ...spent, findings: [finding({ decision: "accept", fixed_in: null })] })), { may_stop: false, next: "fix F1 now; a fix uses no pass" });
  assert.match(next(healthy({ ...spent, findings: [finding({ check: "rejected", evidence: "" })] })).next, /^check F1 against the code, and record the evidence/);
});

test("a mistake in the record is corrected, and uses no pass", () => {
  const files = ["src/a.ts", "src/b.ts"];
  assert.deepEqual(next(healthy({ slices: [{ name: "core", risk: "normal", files: ["src/a.ts", "src/gone.ts"] }] })), { may_stop: false, next: "correct the record for core: status says what is wrong" });
  const slices = files.map((path) => ({ name: path, risk: "normal", files: [path] }));
  const passes = files.flatMap((path) => climbed().map((entry) => ({ ...entry, id: `${path}-${entry.id}`, slice: path, read: [path] })));
  assert.match(next(healthy({ slices, passes }), repo({ files })).next, /^correct the record for \(seams\)/);
  const short = climbed();
  short[0].commit = "abc";
  assert.match(next(healthy({ passes: short })).next, /^correct the record for low/);
});

test("what cannot be made up ends the review once nothing else is left to do", () => {
  const cannot = /^report that this record cannot become healthy/;
  const passes = climbed();
  passes[1].commit = "c3";
  const findings = [finding({ fixed_in: "c5" })];
  assert.match(next(healthy({ passes, findings })).next, cannot);
  assert.equal(next(healthy({ passes, findings })).may_stop, true);
  assert.deepEqual(next(healthy({ passes: passes.slice(0, 2), findings })), { may_stop: false, next: "run a review of 'core' at high" });
  const lost = climbed();
  lost[0].commit = "a".repeat(40);
  assert.match(next(healthy({ passes: lost })).next, cannot);
});

test("a fix outside the part does not hide the next pass", () => {
  const view = repo({ changedIn: (commit) => (commit === "c5" ? ["lib/b.ts"] : ["src/a.ts"]) });
  const [low, medium, high] = climbed().map((entry, index) => ({ ...entry, commit: ["c1", "c6", "c7"][index] }));
  assert.deepEqual(next(healthy({ passes: [low, medium], findings: [finding({ fixed_in: "c5" })] }), view), { may_stop: false, next: "run a review of 'core' at high" });
  high.commit = "c3";
  medium.commit = "c2";
  const findings = [finding({ pass: "high", fixed_in: "c4" }), finding({ id: "F2", pass: "high", fixed_in: "c5" })];
  assert.deepEqual(next(healthy({ passes: [low, medium, high], findings }), view), { may_stop: false, next: "run a look at the fixes of 'core' at high" });
});

test("a redesign is asked for once, and its answer lets the review go on", () => {
  const passes = ["c1", "c3", "c5"].map((commit) => pass("low", { id: commit, commit }));
  const findings = passes.map((entry, index) => finding({ id: `F${index}`, pass: entry.id, fixed_in: `c${index * 2 + 2}` }));
  const open = { passes, findings };
  assert.deepEqual(next(healthy(open)), { may_stop: true, next: "ask the owner to choose a redesign of 'core', with a recommendation, and log it in redesigns, with 'c5' as after" });
  const alone = next(healthy({ ...auto(), ...open }));
  assert.equal(alone.may_stop, false);
  assert.match(alone.next, /^look for the shared cause in 'core'/);
  const on = { may_stop: false, next: "run a review of 'core' at medium" };
  assert.deepEqual(next(healthy({ ...open, redesigns: [{ after: "c5", chosen: "One store." }] })), on);
  // The count starts again: one or two poor rounds after a redesign are no reason for another.
  assert.deepEqual(next(healthy({ ...open, redesigns: [{ after: "c3", chosen: "One store." }] })), on);
  const more = ["c6", "c7", "c8"].map((commit) => pass("low", { id: commit, commit }));
  const later = more.map((entry, index) => finding({ id: `L${index}`, pass: entry.id, fixed_in: `c${index + 7}` }));
  const after = (count) => next(healthy({ passes: [...passes, ...more.slice(0, count)], findings: [...findings, ...later.slice(0, count)], redesigns: [{ after: "c5", chosen: "One store." }] }));
  assert.deepEqual(after(2), on);
  assert.match(after(3).next, /^ask the owner to choose a redesign.*'c8' as after$/);
  for (const redesigns of [[{ after: "c5" }], [{ after: "none", chosen: "x" }], ["c5"]]) assert.throws(() => validate(healthy({ ...open, redesigns })), /redesigns/);
});

test("doing what next says, whatever the passes find, ends healthy and breaks no rule", () => {
  let seed = 7;
  const random = (below) => (seed = (seed * 48271) % 2147483647) % below;
  const files = [["src/a.ts", "src/d.ts"], ["src/b.ts"]];
  for (let turn = 0; turn < 150; turn += 1) {
    const slices = files.map((paths, index) => ({ name: `part ${index}`, risk: index === 0 ? "high" : "normal", files: paths })).slice(0, 1 + (turn % 2));
    const scope = slices.flatMap((slice) => slice.files);
    const record = healthy({ ...(turn % 3 === 0 ? auto() : {}), slices, seams: slices.length > 1 ? ["src/b.ts"] : [], passes: [], redesigns: [], choices: [], merges: [], base: turn % 5 === 0 ? "1" : null });
    const changes = [scope]; // What each commit changed; its number is its place here.
    const hash = (index) => String(index).padStart(40, "0");
    const change = (paths) => hash(changes.push(paths) - 1);
    const last = (commit, path) => changes.slice(0, Number(commit) + 1).findLastIndex((paths) => paths.includes(path));
    record.bar.max_passes = 1000;
    let step;
    let view;
    let missed = [];
    let steps = 0;
    do {
      const head = hash(changes.length - 1);
      view = repo({ head, files: scope, known: (commit) => /^\d{40}$/.test(commit), changedIn: (commit) => changes[Number(commit)], blob: (commit, path) => `${path}@${last(commit, path)}` });
      record.bar.gate.passed_at = head;
      step = next(record, view);
      const run = /^run a (review|look at the fixes) of '(.+)' at (\w+)$/.exec(step.next);
      if (run !== null) {
        const [, kind, slice, level] = run;
        const id = `P${record.passes.length}`;
        const part = slice === "(seams)" ? record.seams : slices.find((entry) => entry.name === slice).files;
        const looked = kind === "review" ? part : [...part, "lib/c.ts"];
        // Some passes are cut off, and the next one may read only what was missed.
        const again = missed.length > 0 && random(2) === 0 ? missed.filter((path) => looked.includes(path)) : looked;
        const read = random(4) === 0 ? again.filter(() => random(2) === 0) : again;
        missed = looked.filter((path) => !read.includes(path));
        record.passes.push(pass(level, { id, slice, kind: kind === "review" ? "review" : "fixes", commit: head, read }));
        const count = steps > 60 ? 0 : random(5);
        for (let index = 0; index < count; index += 1) {
          const fixed_in = change([["src/a.ts"], ["lib/c.ts"], [...part, "lib/c.ts"]][random(3)].filter((path) => path !== "src/a.ts" || part.includes(path)).concat("lib/c.ts"));
          record.findings.push(finding({ id: `${id}-${index}`, pass: id, severity: random(2) === 0 ? "minor" : "important", fixed_in }));
        }
      } else if (/redesign/.test(step.next)) {
        record.redesigns.push({ after: record.passes.at(-1).id, chosen: "One store." });
      } else if (/pull request/.test(step.next)) {
        for (const { name } of slices) record.merges.push({ slice: name, head, commit: head });
      } else break;
      steps += 1;
    } while (steps < 200);
    assert.equal(step.next, "report that it is healthy", `${turn}: ${step.next}: ${messages(record, view).join(" | ")}`);
  }
});

test("a round above the climb can be completed, and so can one from before the project was being built", () => {
  const partial = pass("xhigh", { read: [] });
  assert.deepEqual(next(healthy({ passes: [...climbed(), partial] })), { may_stop: false, next: "run a review of 'core' at xhigh" });
  assert.equal(next(healthy({ passes: [...climbed(), partial, pass("xhigh", { id: "rest" })] })).next, "report that it is healthy");
  const passes = [pass("low", { commit: "c1" }), pass("medium", { commit: "c2" })];
  const findings = ["F1", "F2", "F3"].map((id) => finding({ id, pass: "medium", fixed_in: "c4" }));
  assert.deepEqual(next(healthy({ bar: { ...healthy().bar, stage: "building" }, passes, findings })), { may_stop: false, next: "run a review of 'core' at medium" });
});

test("a part that a fix emptied is finished once its findings are fixed", () => {
  const slices = [{ name: "core", risk: "normal", files: [] }, { name: "web", risk: "normal", files: ["src/b.ts"] }];
  const view = repo({ files: ["src/b.ts"] });
  const record = (more) => healthy({ base: "c0", slices, seams: ["src/b.ts"], ...more });
  const web = { may_stop: false, next: "run a review of 'web' at low" };
  for (const count of [1, 3]) {
    const findings = Array.from({ length: count }, (_, index) => finding({ id: `F${index}` }));
    assert.deepEqual(next(record({ passes: climbed().slice(0, 1), findings }), view), web);
  }
  const rounds = ["c1", "c3", "c5"].map((commit) => pass("low", { id: commit, commit }));
  const each = rounds.map((entry, index) => finding({ id: `F${index}`, pass: entry.id, fixed_in: `c${index * 2 + 2}` }));
  assert.deepEqual(next(record({ passes: rounds, findings: each }), view), web, "there is no design left to question");
  const late = { ...pass("low"), id: "w", slice: "web", commit: "c1", read: ["src/b.ts"] };
  assert.ok(messages(record({ passes: [...climbed().slice(0, 1), late], findings: [finding()] }), view).some((line) => /pass w ran before 'core' had finished/.test(line)));
  // After the top level, the fix that emptied it still needs its look.
  const top = climbed().map((entry, index) => ({ ...entry, commit: `c${index + 1}` }));
  const findings = [finding({ pass: "high", fixed_in: "c5" })];
  assert.deepEqual(next(record({ passes: top, findings }), view), { may_stop: false, next: "run a look at the fixes of 'core' at high" });
  assert.deepEqual(next(record({ passes: [...top, pass("high", { id: "look", kind: "fixes" })], findings }), view), web);
});

test("a report names a limit only when there is one", () => {
  assert.match(report(healthy(auto())), /and a limit of 20 passes\./);
  assert.match(report(healthy(auto({ max_passes: null }))), /and no agreed number of passes\./);
});

test("nothing is changed before the plan is agreed", () => {
  const passes = [pass("low", { id: "old", commit: "c1", prior: true })];
  const plan = { ...healthy().bar, agreed: null };
  for (const more of [{ fixed_in: null }, { fixed_in: null, decision: "pending" }]) {
    assert.deepEqual(next(healthy({ bar: plan, passes, findings: [finding({ pass: "old", ...more })] })), { may_stop: true, next: "ask the owner to agree the plan" });
  }
  assert.match(next(healthy({ bar: plan, passes: [], slices: [{ name: "core", risk: "normal", files: ["src/a.ts", "src/gone.ts"] }] })).next, /^correct the record for core/);
});

const three = () => ({ slices: ["a", "b", "c"].map((name) => ({ name, risk: "normal", files: [`${name}.ts`] })), seams: ["a.ts"] });
const climbOf = (slice, path = `${slice}.ts`) => climbed().map((entry) => ({ ...entry, id: `${slice}-${entry.id}`, slice, commit: "c9", read: [path] }));

test("a merge that was not written down is asked for, and the next part is the first that waits", () => {
  const view = repo({ files: ["a.ts", "b.ts", "c.ts"], changedIn: () => ["a.ts"] });
  const a = climbOf("a");
  a[0].commit = "c1";
  const findings = [finding({ pass: "a-low" })];
  assert.match(next(healthy({ ...three(), passes: a, findings }), view).next, /'b' begins after that/);
  const all = { ...three(), passes: [...a, ...climbOf("b"), ...climbOf("c"), ...climbOf("(seams)", "a.ts")], findings };
  const step = next(healthy(all), view);
  assert.match(step.next, /^add the earlier part's merge to merges, if it was made before b, c, \(seams\) began/);
  assert.equal(next(healthy({ ...all, merges: [{ slice: "a", head: "c3", commit: "c4" }] }), view).next, "report that it is healthy");
});

test("a merge that was not fetched yet can be corrected, and a lost branch cannot", () => {
  const gone = "a".repeat(40);
  const step = (merge) => next(healthy({ findings: [finding()], merges: [{ slice: "core", head: "c3", commit: "c4", ...merge }] }));
  assert.match(step({ commit: gone }).next, /^correct the record for core/);
  assert.match(messages(healthy({ merges: [{ slice: "core", head: "c3", commit: gone }] }))[0], /; fetch it, or correct it$/);
  assert.match(step({ head: gone }).next, /cannot become healthy/);
});

test("only a confirmed fix, or a merge of such fixes, explains code that no pass has read", () => {
  const bar = { ...healthy().bar, stage: "building" };
  const passes = [pass("low", { commit: "c1" })];
  const strange = (more, view) => messages(healthy({ bar, passes, ...more }), view).some((line) => /no fix explains/.test(line));
  const view = repo({ commitsTo: () => ["c2"] });
  assert.ok(!strange({ findings: [finding()] }, view));
  for (const more of [{ check: "rejected" }, { decision: "accept", reason: "Leave it." }]) assert.ok(strange({ findings: [finding(more)] }, view), JSON.stringify(more));
  // c4 is the squash merge of a branch that ended at c3.
  const merged = (branch, blob) => ({ commitsTo: (since, path, until) => (until === "c3" ? branch : ["c4"]), blob });
  const same = (commit) => (commit === "c1" ? "old" : "new");
  const record = { findings: [finding()], merges: [{ slice: "core", head: "c3", commit: "c4" }] };
  assert.ok(!strange(record, repo(merged(["c2"], same))));
  assert.ok(strange(record, repo(merged(["c2", "c3"], same))), "c3 was no fix");
  assert.ok(strange(record, repo(merged(["c2"], (commit) => (commit === "c4" ? "other" : same(commit))))), "the merge changed the file");
});

test("a fix that moves every file of a part leads to a new round", () => {
  const files = ["src/b.ts"];
  const view = repo({ files, changedIn: () => ["src/a.ts", "src/b.ts"], blob: (commit, path) => ((path === "src/b.ts") === (commit > "c1") ? `${path}@${commit}` : null) });
  const findings = ["F1", "F2", "F3"].map((id) => finding({ id }));
  const record = { slices: [{ name: "core", risk: "normal", files }], findings };
  const low = pass("low", { commit: "c1" });
  assert.deepEqual(next(healthy({ ...record, passes: [low] }), view), { may_stop: false, next: "run a review of 'core' at low" });
  assert.deepEqual(next(healthy({ ...record, passes: [low, pass("low", { id: "again", commit: "c3", read: files })] }), view), { may_stop: false, next: "run a review of 'core' at medium" });
});

test("each last step says what is really open", () => {
  assert.match(next(healthy({ bar: { ...healthy().bar, max_passes: 2 } })).next, /^report that nothing is open but the budget/);
  for (const by of ["owner", "auto"]) {
    const step = next(healthy({ bar: { ...healthy().bar, by, gate: { command: null, passed_at: null } } }));
    assert.equal(step.may_stop, by === "owner");
    assert.match(step.next, by === "auto" ? /only a project that has none ends here/ : /if it has none, propose one/);
  }
  const passes = [pass("low", { commit: "c1" }), pass("low", { id: "early", commit: "c1", read: ["src/a.ts"] }), pass("low", { id: "again" })];
  passes[1].commit = "c2";
  const late = next(healthy({ bar: { ...healthy().bar, stage: "building" }, passes, findings: [finding({ fixed_in: "c5" })] }));
  assert.equal(late.next, "report that this record cannot be settled, because what status lists for core cannot be made up, and that it takes a new one");
});

test("a review may go back to asking the owner, and its choices stay", () => {
  const record = healthy({ choices: [{ about: "F1", chosen: "Report the change.", passed_over: "Keep it silent." }] });
  assert.deepEqual(messages(record), []);
  assert.match(report(record), /## Chosen without asking the owner \(1\)\n\nThe owner let this review run/);
});

test("work merged in from the remote is not in scope, though the local base is older", () => {
  const { root, git, commit } = repository({ "a.ts": "one\n" });
  git("update-ref", "refs/heads/main", "HEAD");
  const start = commit({ "b.ts": "two\n" });
  git("switch", "-q", "--detach", "main");
  const theirs = commit({ "c.ts": "three\n" });
  git("switch", "-q", "review");
  git("remote", "add", "origin", "https://example.invalid/tide.git");
  git("update-ref", "refs/remotes/origin/main", theirs);
  git("merge", "-q", "--no-edit", theirs);
  assert.notEqual(git("rev-parse", "HEAD"), start);
  const out = join(work, "older-base.json");
  assert.equal(run("init", root, "--behind-ok", "--base", "main", "--out", out).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")).slices[0].files, ["b.ts"]);
});

test("a record is not kept inside the worktree, unless Git ignores it", () => {
  const { root } = repository({ "a.ts": "one\n", ".gitignore": "/reviews/\n" });
  const inside = run("init", root, "--out", join(root, "review.json"));
  assert.equal(inside.code, 3);
  assert.match(inside.stderr, /inside the worktree/);
  mkdirSync(join(root, "reviews"));
  assert.equal(run("init", root, "--out", join(root, "reviews", "review.json")).code, 0);
  assert.equal(run("init", root, "--out", join(work, "no-folder", "review.json")).code, 4);
});

test("an empty path is refused, and a dot is the whole repository", () => {
  const { root } = repository({ "a.ts": "one\n", "lib/b.ts": "two\n" });
  const init = (name, path) => run("init", root, "--out", join(work, `${name}.json`), "--path", path);
  assert.equal(init("empty-path", "").code, 2);
  assert.equal(init("root-path", "/").code, 4);
  assert.equal(init("dot-path", "./").code, 0);
  assert.equal(JSON.parse(readFileSync(join(work, "dot-path.json"), "utf8")).slices[0].files.length, 2);
});

test("coverage compares with the commit that the pass read", () => {
  const { root, commit, head } = repository({ "a.ts": "const tide = 1;\n" });
  const log = join(work, "earlier.jsonl");
  writeFileSync(log, row("1\tconst tide = 1;"));
  const later = commit({ "a.ts": "const tide = 2;\n", "b.ts": "const pool = 2;\n" });
  const path = save(healthy({ slices: [{ name: "core", risk: "normal", files: ["a.ts", "b.ts"] }] }));
  const at = (...more) => run("coverage", path, "--repo", root, "--slice", "core", "--log", log, ...more);
  assert.deepEqual(JSON.parse(at("--commit", head).stdout), { read: ["a.ts"], not_read: [] });
  assert.equal(at("--commit", later).code, 1);
  assert.equal(at().code, 1);
  assert.match(at("--commit", "nope").stderr, /is not a commit/);
  const only = save(healthy({ slices: [{ name: "core", risk: "normal", files: ["b.ts"] }] }));
  assert.match(run("coverage", only, "--repo", root, "--slice", "core", "--log", log, "--commit", head).stderr, /no file of 'core' existed/);
});

test("a problem with Git is told as it is", () => {
  assert.match(run("status", save(healthy()), "--repo", work).stderr, /Git cannot use .*not a git repository/i);
  const { root } = repository({ "a.ts": "one\n" });
  const path = process.env.PATH;
  process.env.PATH = work;
  try {
    assert.match(run("status", save(healthy()), "--repo", root).stderr, /cannot run git; install it/);
  } finally {
    process.env.PATH = path;
  }
});

test("status asks Git each question once", () => {
  const { root, head } = repository({ "a.ts": "one\n" });
  const calls = join(work, "calls");
  const bin = join(work, "bin");
  mkdirSync(bin);
  const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  writeFileSync(join(bin, "git"), `#!/bin/sh\necho "$*" >> "${calls}"\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const record = healthy({ slices: [{ name: "core", risk: "normal", files: ["a.ts"] }], passes: [pass("low", { commit: head, read: ["a.ts"] })] });
  record.bar.gate.passed_at = head;
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  try {
    assert.match(run("status", save(record), "--repo", root).stdout, /at medium/);
  } finally {
    process.env.PATH = path;
  }
  const asked = readFileSync(calls, "utf8").split("\n").filter((line) => /\^\{commit\}|:a\.ts|merge-base/.test(line));
  assert.ok(asked.length > 0);
  assert.equal(new Set(asked).size, asked.length);
});

test("a file that a fix brings into a changeset is read from then on", () => {
  const { root, commit, head } = repository({ "a.ts": "one\n", "lib/x.ts": "one\n" });
  const first = commit({ "a.ts": "two\n" });
  const fix = commit({ "a.ts": "three\n", "lib/x.ts": "two\n" });
  const read = ["a.ts", "lib/x.ts"];
  const passes = [pass("low", { commit: first, read: ["a.ts"] }), pass("medium", { commit: first, read: ["a.ts"] })];
  const record = healthy({ base: head, slices: [{ name: "core", risk: "normal", files: read }], passes, findings: [finding({ pass: "medium", fixed_in: fix })] });
  record.bar.gate.passed_at = fix;
  const status = () => JSON.parse(run("status", save(record), "--repo", root).stdout);
  assert.deepEqual([status().next, status().missing.length], ["run a review of 'core' at high", 1]);
  passes.push(pass("high", { commit: fix, read: ["a.ts"] }));
  assert.ok(status().missing.some((gap) => gap.message === "was not read in full at high: lib/x.ts"));
  passes[2].read = read;
  assert.equal(status().healthy, true);
});

test("a changeset that was merged is named as such, and an older copy of its base still serves", () => {
  const { root, git, commit, head } = repository({ "a.ts": "one\n" });
  git("update-ref", "refs/heads/main", head);
  const fix = commit({ "b.ts": "two\n" });
  const out = join(work, "merged-changeset.json");
  git("remote", "add", "origin", "https://example.invalid/tide.git");
  assert.equal(run("init", root, "--behind-ok", "--base", "main", "--out", out).code, 0);
  git("update-ref", "refs/remotes/origin/main", fix);
  assert.doesNotMatch(run("status", out, "--repo", root).stdout, /no file is in scope/);
  git("update-ref", "refs/heads/main", fix);
  const merged = run("status", out, "--repo", root);
  assert.equal(merged.code, 4);
  assert.match(merged.stderr, /already has everything on this branch/);
});

test("a pass from before the plan may lose its commit", () => {
  const old = pass("low", { id: "old", prior: true, commit: "a".repeat(40) });
  assert.deepEqual(messages(healthy({ passes: [old, ...climbed()], findings: [finding({ pass: "old" })] }), repo({ contains: (commit, older) => /^c/.test(commit) && older <= commit })), []);
  only(healthy({ passes: [{ ...old, commit: "HEAD" }, ...climbed()] }), /names the commit 'HEAD'/);
});

test("a round that was cut off does not hide three poor ones", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const passes = ["c1", "c3", "c5", "c6"].map((commit) => pass("low", { id: commit, commit, read: commit === "c5" ? ["src/a.ts"] : files }));
  const findings = ["c1", "c3", "c6"].map((id, index) => finding({ id: `F${index}`, pass: id, fixed_in: `c${[2, 4, 7][index]}` }));
  const record = healthy({ slices: [{ name: "core", risk: "normal", files }], passes, findings });
  assert.match(next(record, repo({ files })).next, /^ask the owner to choose a redesign/);
  passes[2].read = files;
  assert.equal(next(record, repo({ files })).next, "run a review of 'core' at medium", "a full round that found nothing does break the run");
});

test("a full pass at the top level sees a fix, though one that was cut off came first", () => {
  const passes = [pass("low", { commit: "c1" }), pass("medium", { commit: "c2" }), pass("high", { commit: "c3", read: [] }), pass("high", { id: "full" })];
  assert.deepEqual(messages(healthy({ passes, findings: [finding({ pass: "high", fixed_in: "c4" })] })), []);
});

test("a project still being built is told when only its budget is exceeded", () => {
  const passes = [pass("low", { commit: "c1" }), pass("low", { id: "again" })];
  assert.match(next(healthy({ bar: { ...healthy().bar, stage: "building", max_passes: 1 }, passes })).next, /^report that nothing is open but the budget/);
});

test("a commit that changed nothing is no fix, and one that Git cannot read proves nothing", () => {
  const empty = repo({ changedIn: () => [] });
  assert.equal(messages(healthy({ findings: [finding()] }), empty)[0], "F1: names c2 as its fix, which changed no file");
  assert.match(next(healthy({ findings: [finding()] }), empty).next, /^correct fixed_in of F1/);
  const { root, git, commit, head } = repository({ "a.ts": "one\n" });
  const fix = commit({ "a.ts": "two\n" });
  const bin = join(work, "old-git");
  mkdirSync(bin);
  const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  writeFileSync(join(bin, "git"), `#!/bin/sh\ncase "$*" in *--diff-merges*) exit 129;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const record = healthy({ slices: [{ name: "core", risk: "normal", files: ["a.ts"] }], passes: [pass("low", { commit: head, read: ["a.ts"] })], findings: [finding({ fixed_in: fix })] });
  assert.equal(git("rev-parse", "HEAD"), fix);
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  try {
    const refused = run("status", save(record), "--repo", root);
    assert.equal(refused.code, 4);
    assert.match(refused.stderr, /needs Git 2\.31/);
  } finally {
    process.env.PATH = path;
  }
});

test("a folder in a slice, and an empty repository name, are named as mistakes", () => {
  const { root, head } = repository({ "src/a.ts": "one\n" });
  const log = join(work, "folder.jsonl");
  writeFileSync(log, row("one"));
  const refused = run("coverage", save(healthy({ slices: [{ name: "core", risk: "normal", files: ["src"] }] })), "--repo", root, "--slice", "core", "--log", log, "--commit", head);
  assert.equal(refused.code, 4);
  assert.match(refused.stderr, /'src' is not a file at/);
  assert.equal(run("init", "", "--out", join(work, "nowhere.json")).code, 2);
});

test("a full repeat begins a new round, though the missed files were read at the same commit", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const passes = [pass("low", { commit: "c1" }), pass("low", { id: "rest", read: ["src/b.ts"] })];
  const record = { slices: [{ name: "core", risk: "normal", files }], passes, findings: ["F1", "F2", "F3"].map((id) => finding({ id })) };
  assert.deepEqual(next(healthy(record), repo({ files })), { may_stop: false, next: "run a review of 'core' at low" });
  passes.push(pass("low", { id: "again", read: files }));
  assert.deepEqual(next(healthy(record), repo({ files })), { may_stop: false, next: "run a review of 'core' at medium" });
});

test("the owner may start any level above the top, and only once the top is reached", () => {
  for (const level of ["xhigh", "max", "ultra"]) assert.deepEqual(messages(healthy({ passes: [...climbed(), pass(level)] })), [], level);
  assert.match(messages(healthy({ passes: [...climbed().slice(0, 2), pass("max")] }))[0], /high comes after medium, and no level is skipped/);
});

test("status writes nothing, whatever the record says", () => {
  const { root, git, commit, head } = repository({ "a.ts": "one\n" });
  const later = commit({ "a.ts": "two\n" });
  const target = join(work, "written");
  const record = healthy({ bar: { ...healthy().bar, stage: "building" }, slices: [{ name: "core", risk: "normal", files: ["a.ts"] }], passes: [pass("low", { commit: `--output=${target}`, read: ["a.ts"] })], findings: [] });
  record.bar.gate.passed_at = later;
  assert.match(run("status", save(record), "--repo", root).stdout, /names the commit '--output/);
  assert.ok(!existsSync(`${target}..HEAD`));
  record.passes[0].commit = head;
  const index = git("rev-parse", "--git-path", "index");
  const before = readFileSync(resolve(root, index));
  utimesSync(join(root, "a.ts"), 1, 1);
  run("status", save(record), "--repo", root);
  assert.deepEqual(readFileSync(resolve(root, index)), before);
});

test("a near-copy of a file that was read does not count as read", () => {
  const lines = Array.from({ length: 40 }, (_, index) => `const pool${index} = ${index};`);
  const [first, second] = [lines.join("\n"), [...lines.slice(0, 39), "const admin = true;"].join("\n")];
  const shown = linesShown(row(first));
  const shared = linesShared([first, second]);
  assert.equal(coverageOf(first, shown, shared).read, true);
  assert.deepEqual(coverageOf(second, shown, shared), { share: 0, read: false });
  assert.equal(coverageOf(first, shown, linesShared([first, first])).read, true, "an exact copy was shown");
  // The copy may be in another slice.
  const { root, head } = repository({ "a.ts": first, "b.ts": second });
  const log = join(work, "copies.jsonl");
  writeFileSync(log, row(first));
  const path = save(healthy({ slices: [{ name: "core", risk: "normal", files: ["b.ts"] }, { name: "web", risk: "normal", files: ["a.ts", "gone.ts"] }] }));
  for (const more of [[], ["--commit", head]]) assert.equal(run("coverage", path, "--repo", root, "--slice", "core", "--log", log, ...more).code, 1);
});

test("a merge that is awaited names the part and the fixes, also when another branch held them", () => {
  const view = repo({ files: ["a.ts", "b.ts", "c.ts"], changedIn: () => ["a.ts"], blob: (commit, path) => path });
  const passes = [...climbOf("a").map((entry) => ({ ...entry, commit: "c1" })), ...climbOf("b").map((entry) => ({ ...entry, commit: "c1" })), pass("high", { id: "look", slice: "a", kind: "fixes", commit: "c4", read: ["a.ts"] })];
  const slices = three().slices.slice(0, 2);
  const record = { slices, seams: ["a.ts"], passes, findings: [finding({ id: "F9", pass: "a-high", fixed_in: "c3" })], merges: [{ slice: "b", head: "c4", commit: "c5" }] };
  const files = repo({ ...view, files: ["a.ts", "b.ts"] });
  const step = next(healthy(record), files);
  assert.match(step.next, /the fixes of 'a' to be merged \(F9\), or, if it was merged already, add that merge to merges for 'a'; '\(seams\)' begins after that/);
  record.merges.push({ slice: "a", head: "c4", commit: "c5" });
  assert.equal(next(healthy(record), files).next, "run a review of '(seams)' at low");
});

test("a binary file is left out and counted, and a text file marked as binary stays", () => {
  const { root, commit, head } = repository({ "a.ts": "one\n", ".gitattributes": "lock.txt binary\n", "lock.txt": "two\n", "card.png": "\u0089PNG\0\0\n" });
  const out = join(work, "binary.json");
  assert.match(run("init", root, "--behind-ok", "--out", out).stdout, /: 3 files in scope at \w+; 1 binary file left out/);
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")).slices[0].files, [".gitattributes", "a.ts", "lock.txt"]);
  commit({ "b.ts": "three\n", "icon.png": "\u0089PNG\0\n", "logo.png": "\u0089PNG\0\n" });
  const range = join(work, "binary-range.json");
  assert.match(run("init", root, "--behind-ok", "--base", head, "--out", range).stdout, /: 1 files in scope at \w+; 2 binary files left out/);
});

test("a look that was cut off does not hide three poor rounds either", () => {
  const top = ["low", "medium"].map((level) => pass(level, { commit: "c1" }));
  const look = (id, commit, read = ["src/a.ts"]) => pass("high", { id, commit, kind: "fixes", read });
  const passes = [...top, pass("high", { commit: "c1" }), look("second", "c3"), look("cut", "c5", []), look("third", "c6")];
  const findings = [["high", "c2"], ["second", "c4"], ["third", "c7"]].map(([id, fixed_in]) => finding({ id: `F-${id}`, pass: id, fixed_in }));
  assert.match(next(healthy({ passes, findings })).next, /^ask the owner to choose a redesign/);
  passes[4].read = ["src/a.ts"];
  assert.equal(next(healthy({ passes, findings })).next, "run a look at the fixes of 'core' at high");
});
