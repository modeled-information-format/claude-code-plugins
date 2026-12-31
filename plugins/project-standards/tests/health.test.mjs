// The health review record. Every repository, log, and finding here is invented.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";

import { HELP, main } from "../skills/health-review/scripts/lib/cli.mjs";
import { coverageOf, gaps, hasOutput, isSettled, linesShared, linesShown, nextStep, report, uncounted, validate } from "../skills/health-review/scripts/lib/record.mjs";

// Git sets these for its hooks, and they would turn every command below on the real repository.
for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_NAMESPACE", "GIT_PREFIX"]) delete process.env[name];
// The settings of whoever runs the tests, such as merge.ff, must not change what they do.
Object.assign(process.env, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });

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
/** Low found things at c1, and medium ran at c9, after the fixes, and found nothing. */
const climbed = () => [pass("low", { commit: "c1" }), pass("medium")];
const healthy = (more = {}) => ({
  version: 1, subject: "tidepool", paths: [], base: null, bar: { agreed: "2026-01-15", max_passes: 20, gate: { command: "npm run check", passed_at: "c9" } },
  excluded: [], slices: [{ name: "core", files: ["src/a.ts"] }], seams: [], passes: climbed(), findings: [], ...more,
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

test("the pass budget is required, and one that ran out stops an unfinished review", () => {
  const bar = (max_passes) => ({ ...healthy().bar, max_passes });
  assert.deepEqual(messages(healthy({ bar: bar(null) })), ["budget: no pass budget is agreed"]);
  assert.deepEqual(messages(healthy({ bar: bar(2) })), []);
  assert.deepEqual(messages(healthy({ bar: bar(1) })), ["budget: 2 passes were run and the owner agreed 1"]);
  const open = { findings: [finding({ check: "unchecked", severity: "minor" })] };
  assert.match(messages(healthy({ bar: bar(2), ...open })).at(-1), /all 2 passes are used; fix everything found/);
  assert.equal(messages(healthy({ bar: bar(3), ...open })).length, 1);
  for (const wrong of [0, 1.5, "10"]) assert.throws(() => validate(healthy({ bar: bar(wrong) })), /max_passes/);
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
  assert.ok(messages(many).some((line) => /low confirmed 3 important findings, so it is repeated/.test(line)));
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
    { version: 2 }, { subject: "" }, { findings: [finding({ summary: undefined })] }, { findings: [finding({ file: "" })] }, { bar: {} }, { paths: "src" }, { paths: [""] }, { excluded: [{ path: "x" }] }, { slices: [{ name: "(seams)", files: [] }] },
    { slices: [{ name: "core", files: [null] }] }, { passes: [pass("low", { read: [null] })] }, { seams: undefined }, { seams: [""] }, { passes: [pass("hi")] }, { passes: [pass("low", { slice: "cor" })] },
    { passes: [pass("low", { commit: "" })] }, { passes: [pass("low", { prior: "yes" })] }, { passes: [pass("low"), pass("low")] },
    { bar: { ...healthy().bar, by: "me" } }, { choices: [{ about: "F1", chosen: "x", passed_over: "" }] },
    { bar: { ...healthy().bar, by: "auto" }, choices: [{ about: "F1", chosen: "x" }] }, { passes: [pass("low", { kind: "fixes" })] },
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
  assert.equal(hasOutput('{"message":{"content":"I read every file."}}\n{half'), false);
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
  assert.deepEqual(JSON.parse(partial.stdout), { read: ["src/a.ts"], not_read: [{ path: "src/b.ts", share: 0 }], not_there: [] });
  const second = join(work, "second.jsonl");
  writeFileSync(second, row("1\tconst pool = 2;"));
  assert.match(run("coverage", out, "--repo", root, "--slice", "unsorted", "--log", log, "--log", second, "--format", "pretty").stdout, /2 of 2 files read/);
  assert.equal(run("coverage", out, "--repo", root, "--slice", "nope", "--log", log).code, 4);

  record.seams = ["src/a.ts"];
  assert.equal(run("coverage", save(record), "--repo", root, "--slice", "(seams)", "--log", log).code, 0);

  record.bar = { agreed: "2026-01-15", max_passes: 9, gate: { command: "npm test", passed_at: head } };
  record.passes = ["low", "medium"].map((level, index) => ({ id: `P${index + 1}`, slice: "unsorted", kind: "review", level, commit: head, read: ["src/a.ts", "src/b.ts"] }));
  record.findings = [finding({ pass: "P1", severity: "minor", decision: "accept", reason: "Leave it, said the owner.", accepted_on: "2026-01-16" })];
  const path = save(record);
  assert.equal(run("status", path, "--repo", root).code, 0);
  assert.match(run("status", path, "--repo", root, "--format", "pretty").stdout, /\nPasses: 2 of 9\nHealthy at /);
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
  only(healthy({ slices: [{ name: "core", files: ["src/a.ts", "src/typo.ts"] }] }), /^core: names files that are not in scope: src\/typo\.ts/);
  const files = ["src/a.ts", "src/b.ts"];
  const slices = [{ name: "core", files: ["src/a.ts"] }, { name: "web", files: ["src/b.ts"] }];
  const web = climbed().map((entry) => ({ ...entry, id: `w-${entry.id}`, slice: "web", read: ["src/b.ts"] }));
  assert.ok(messages(healthy({ slices, seams: ["src/typo.ts"], passes: [...climbed(), ...web] }), repo({ files })).includes("(seams): names files that are not in scope: src/typo.ts"));
});

test("a file of short lines counts as read only when it was shown", () => {
  assert.equal(coverageOf("a\nb\n", new Set()).read, false);
  assert.ok(coverageOf("a\nb\n", linesShown(row("1\ta\n2\tb"))).read);
  assert.ok(coverageOf("\n \n", new Set()).read);
});

test("an entry that is not an object is refused, and names its field", () => {
  for (const field of ["findings", "passes", "slices", "excluded"]) {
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
  assert.match(run("init", root, "--out", join(work, "upstream.json")).stderr, /is 1 commit behind upstream\/main/m);
  git("update-ref", "-d", "refs/remotes/upstream/main");
  const unknown = run("init", root, "--out", join(work, "unknown.json"));
  assert.equal(unknown.code, 0);
  assert.match(unknown.stderr, /^Warning: .*no default branch/);
});

test("a commit that is unknown, or a name that moves, proves nothing", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const slices = [{ name: "core", files }];
  const blob = (commit, path) => (/^c\d$/.test(commit) ? `${path}@${commit}` : null);
  const passes = [pass("low", { commit: "gone" }), pass("medium", { read: files })];
  only(healthy({ slices, passes }), /^low: names the commit 'gone', which is not the full hash/, repo({ files, blob }));
  const { root, commit, head } = repository({ "a.ts": "one\n" });
  const record = healthy({ slices: [{ name: "core", files: ["a.ts"] }], passes: climbed().map((entry) => ({ ...entry, commit: "HEAD", read: ["a.ts"] })) });
  record.bar.gate.passed_at = head;
  const about = (more) => JSON.parse(run("status", save({ ...record, ...more }), "--repo", root).stdout).missing.map((gap) => gap.about);
  assert.deepEqual(about(), ["low", "medium"]);
  const fixed = commit({ "a.ts": "two\n" });
  record.bar.gate.passed_at = fixed;
  record.passes = climbed().map((entry, index) => ({ ...entry, commit: index === 0 ? head : fixed, read: ["a.ts"] }));
  assert.deepEqual(about({ findings: [finding({ fixed_in: "HEAD" })] }), ["F1"]);
  assert.deepEqual(about({ findings: [finding({ fixed_in: fixed })] }), []);
});

test("a project still being built is not settled while it holds code no pass has read", () => {
  const { root, commit, head } = repository({ "a.ts": "one\n", "b.ts": "one\n" });
  const record = healthy({ slices: [{ name: "core", files: ["a.ts", "b.ts"] }], passes: [pass("low", { commit: head, read: ["a.ts", "b.ts"] })] });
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
  const record = healthy({ slices: [{ name: "core", files }], passes: [pass("low", { commit: "c1", read: files }), pass("low", { id: "again", read: [] })], findings: many });
  record.bar.stage = "building";
  const settled = () => isSettled(record, gaps(validate(record), repo({ files })));
  assert.equal(settled(), false);
  record.passes[1].read = ["src/a.ts"];
  assert.equal(settled(), false);
  record.passes[1].read = files;
  assert.equal(settled(), true);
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
  const record = healthy({ slices: [{ name: "core", files: ["a.ts"] }], passes: [pass("low", { commit: head, read: ["a.ts"] })], findings: [finding({ fixed_in: fix })] });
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
  assert.match(refused.stderr, /names no files.*name the slice that holds the files that were read/);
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

test("a defect is not fixed because fixed_in says something", () => {
  const spent = { bar: { ...healthy().bar, max_passes: 2 } };
  for (const fixed_in of ["abc", "c1", "c8"]) {
    const step = next(healthy({ ...spent, findings: [finding({ fixed_in })] }), repo({ contains: (commit, older) => older <= commit && older !== "c8" }));
    assert.equal(step.may_stop, false, fixed_in);
    assert.match(step.next, /^correct fixed_in of F1, or fix it now/);
  }
  assert.deepEqual(next(healthy({ ...spent, findings: [finding({ decision: "accept", fixed_in: null })] })), { may_stop: false, next: "fix F1 now; a fix uses no pass" });
  assert.match(next(healthy({ ...spent, findings: [finding({ check: "rejected", evidence: "" })] })).next, /^check F1 against the code, and record the evidence/);
});

test("a mistake in the record is corrected, and uses no pass", () => {
  const files = ["src/a.ts", "src/b.ts"];
  assert.deepEqual(next(healthy({ slices: [{ name: "core", files: ["src/a.ts", "src/gone.ts"] }] })), { may_stop: false, next: "correct the record for core: status says what is wrong" });
  const slices = files.map((path) => ({ name: path, files: [path] }));
  const passes = files.flatMap((path) => climbed().map((entry) => ({ ...entry, id: `${path}-${entry.id}`, slice: path, read: [path] })));
  assert.match(next(healthy({ slices, passes }), repo({ files })).next, /^correct the record for \(seams\)/);
  const short = climbed();
  short[0].commit = "abc";
  assert.match(next(healthy({ passes: short })).next, /^correct the record for low/);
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
  assert.match(next(healthy({ bar: plan, passes: [], slices: [{ name: "core", files: ["src/a.ts", "src/gone.ts"] }] })).next, /^correct the record for core/);
});

test("a fix that moves every file of a part leads to a new round", () => {
  const files = ["src/b.ts"];
  const view = repo({ files, changedIn: () => ["src/a.ts", "src/b.ts"], blob: (commit, path) => ((path === "src/b.ts") === (commit > "c1") ? `${path}@${commit}` : null) });
  const findings = ["F1", "F2", "F3"].map((id) => finding({ id }));
  const record = { slices: [{ name: "core", files }], findings };
  const low = pass("low", { commit: "c1" });
  assert.deepEqual(next(healthy({ ...record, passes: [low] }), view), { may_stop: false, next: "run a review of 'core' at low" });
  assert.deepEqual(next(healthy({ ...record, passes: [low, pass("low", { id: "again", commit: "c3", read: files })] }), view), { may_stop: false, next: "run a review of 'core' at medium" });
});

test("each last step says what is really open", () => {
  assert.match(next(healthy({ bar: { ...healthy().bar, max_passes: 1 } })).next, /how to close the review: nothing is open but the budget/);
  for (const by of ["owner", "auto"]) {
    const step = next(healthy({ bar: { ...healthy().bar, by, gate: { command: null, passed_at: null } } }));
    assert.equal(step.may_stop, by === "owner");
    assert.match(step.next, by === "auto" ? /if the project has none, set bar\.gate\.none to true/ : /if it has none, propose one/);
  }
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
  const path = save(healthy({ slices: [{ name: "core", files: ["a.ts", "b.ts"] }] }));
  const at = (...more) => run("coverage", path, "--repo", root, "--slice", "core", "--log", log, ...more);
  assert.deepEqual(JSON.parse(at("--commit", head).stdout), { read: ["a.ts"], not_read: [], not_there: ["b.ts"] });
  assert.equal(at("--commit", later).code, 1);
  assert.equal(at().code, 1);
  assert.match(at("--commit", "nope").stderr, /is not a commit/);
  const only = save(healthy({ slices: [{ name: "core", files: ["b.ts"] }] }));
  assert.match(run("coverage", only, "--repo", root, "--slice", "core", "--log", log, "--commit", head).stderr, /no file of 'core' was in scope at .*: b\.ts/);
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
  const record = healthy({ slices: [{ name: "core", files: ["a.ts"] }], passes: [pass("low", { commit: head, read: ["a.ts"] })] });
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
  const record = healthy({ base: head, slices: [{ name: "core", files: read }], passes, findings: [finding({ pass: "medium", fixed_in: fix })] });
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

test("a project still being built is told when only its budget is exceeded", () => {
  const passes = [pass("low", { commit: "c1" }), pass("low", { id: "again" })];
  assert.match(next(healthy({ bar: { ...healthy().bar, stage: "building", max_passes: 1 }, passes })).next, /how to close the review: nothing is open but the budget/);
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
  const record = healthy({ slices: [{ name: "core", files: ["a.ts"] }], passes: [pass("low", { commit: head, read: ["a.ts"] })], findings: [finding({ fixed_in: fix })] });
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
  const refused = run("coverage", save(healthy({ slices: [{ name: "core", files: ["src"] }] })), "--repo", root, "--slice", "core", "--log", log, "--commit", head);
  assert.equal(refused.code, 4);
  assert.match(refused.stderr, /no file of 'core' was in scope at .*: src/);
  assert.equal(run("init", "", "--out", join(work, "nowhere.json")).code, 2);
});

test("status writes nothing, whatever the record says", () => {
  const { root, git, commit, head } = repository({ "a.ts": "one\n" });
  const later = commit({ "a.ts": "two\n" });
  const target = join(work, "written");
  const record = healthy({ bar: { ...healthy().bar, stage: "building" }, slices: [{ name: "core", files: ["a.ts"] }], passes: [pass("low", { commit: `--output=${target}`, read: ["a.ts"] })], findings: [] });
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
  const path = save(healthy({ slices: [{ name: "core", files: ["b.ts"] }, { name: "web", files: ["a.ts", "gone.ts"] }] }));
  for (const more of [[], ["--commit", head]]) assert.equal(run("coverage", path, "--repo", root, "--slice", "core", "--log", log, ...more).code, 1);
});

test("a file with no line of its own counts as read only when the Read tool showed it", () => {
  const lines = Array.from({ length: 40 }, (_, index) => `const pool${index} = ${index};`);
  const [whole, less] = [lines.join("\n"), lines.toSpliced(20, 1).join("\n")];
  const { root, head } = repository({ "new.ts": whole, "old.ts": less, "v/old.ts": less, "twin.ts": whole });
  const call = (name, input, content) => {
    const id = `call-${(count += 1)}`;
    return [
      JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } }),
      JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content }] } }),
    ].join("\n");
  };
  const cat = (command, content) => call("Bash", { command }, content);
  const opened = (path, content) => call("Read", { file_path: path }, content);
  const read = (files, ...calls) => {
    const log = join(work, `named-${(count += 1)}.jsonl`);
    writeFileSync(log, calls.join("\n"));
    const path = save(healthy({ slices: [{ name: "core", files }] }));
    return JSON.parse(run("coverage", path, "--repo", root, "--slice", "core", "--log", log, "--commit", head).stdout).read;
  };
  const files = ["new.ts", "old.ts"];
  const shown = cat("cat new.ts", whole);
  assert.deepEqual(read(files, shown), ["new.ts"]);
  assert.deepEqual(read(files, cat("cat new.ts; wc -l old.ts", `${whole}\n39 old.ts`)), ["new.ts"], "naming it is not reading it");
  assert.deepEqual(read(files, opened(join(root, "new.ts"), whole), opened(join(root, "v/old.ts"), less)), ["new.ts"], "another file with the same end of its path");
  assert.deepEqual(read(files, opened(join(root, "new.ts"), whole), opened(join(root, "old.ts"), less)), files);
  assert.deepEqual(read(files, opened(join(realpathSync(root), "old.ts"), less)), ["old.ts"], "a link in the path to the repository");
  assert.deepEqual(read(["new.ts", "old.ts", "twin.ts"], opened(join(root, "new.ts"), whole)), ["new.ts", "twin.ts"], "an exact copy was shown");
});

test("what init leaves out is named", () => {
  const { root, git, commit, head } = repository({ "a.ts": "one\n", "gone.ts": "check\n", "images/card.png": "\u0089PNG\0\0\n" });
  const init = (...more) => run("init", root, "--behind-ok", "--out", join(work, `left-${(count += 1)}.json`), ...more);
  assert.match(init("--path", "a.ts", "--path", "images").stderr, /--path 'images' holds only files with no text to review/);
  git("rm", "-q", "gone.ts");
  commit({});
  const alone = init("--base", head);
  assert.equal(alone.code, 4);
  assert.match(alone.stderr, /only deletes files: gone\.ts/);
  commit({ "a.ts": "two\n", "wide.ts": Buffer.from("\ufeffconst tide = 1;\n", "utf16le") });
  const shown = init("--base", head).stdout;
  assert.match(shown, /: 1 files in scope/);
  assert.match(shown, /\nLeft out, .*UTF-16.*: wide\.ts\n/);
  assert.match(shown, /\nDeleted by this changeset, .*: gone\.ts\n/);
  assert.match(init("--base", head, "--path", "a.ts", "--path", "gone.ts").stdout, /: 1 files in scope[\s\S]*Deleted .*: gone\.ts\n/);
  assert.match(init("--path", "gone.ts").stderr, /no committed file matches/);
  assert.doesNotMatch(init("--base", head, "--path", "a.ts").stdout, /gone\.ts|wide\.ts/);
});

test("a record inside the worktree is refused, however the path is spelled", (t) => {
  const { root } = repository({ "a.ts": "one\n" });
  const other = join(dirname(root), root.slice(dirname(root).length + 1).toUpperCase());
  if (!existsSync(other)) return t.skip("this file system tells upper case from lower case");
  assert.equal(run("init", root, "--out", join(other, "review.json")).code, 3);
});

test("a setting for path patterns in the environment changes nothing", () => {
  const { root, commit, head } = repository({ "a.ts": "one\n" });
  const fix = commit({ "a.ts": "two\n" });
  const record = healthy({ slices: [{ name: "core", files: ["a.ts"] }], passes: climbed().map((entry) => ({ ...entry, commit: head, read: ["a.ts"] })), findings: [finding({ pass: "medium", severity: "minor", fixed_in: fix })] });
  record.bar.gate.passed_at = fix;
  for (const name of ["GIT_LITERAL_PATHSPECS", "GIT_GLOB_PATHSPECS", "GIT_NOGLOB_PATHSPECS", "GIT_ICASE_PATHSPECS"]) {
    process.env[name] = "1";
    try {
      assert.equal(run("status", save(record), "--repo", root).code, 0, name);
    } finally {
      delete process.env[name];
    }
  }
});

test("a binary file is left out and named, and a text file marked as binary stays", () => {
  const { root, commit, head } = repository({ "a.ts": "one\n", ".gitattributes": "lock.txt binary\n", "lock.txt": "two\n", "card.png": "\u0089PNG\0\0\n" });
  const out = join(work, "binary.json");
  assert.match(run("init", root, "--behind-ok", "--out", out).stdout, /: 3 files in scope at \w+\nLeft out, .*: card\.png\n$/);
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")).slices[0].files, [".gitattributes", "a.ts", "lock.txt"]);
  commit({ "b.ts": "three\n", "icon.png": "\u0089PNG\0\n", "logo.png": "\u0089PNG\0\n" });
  const range = join(work, "binary-range.json");
  assert.match(run("init", root, "--behind-ok", "--base", head, "--out", range).stdout, /: 1 files in scope at \w+\nLeft out, .*: icon\.png, logo\.png\n$/);
});

test("a deleted file that a pass had read needs a recorded fix, or another look at the part", () => {
  const { root, git, commit, head } = repository({ "a.ts": "one\n", "guard.ts": "check\n" });
  const passes = climbed().map((entry) => ({ ...entry, commit: head, read: ["a.ts", "guard.ts"] }));
  const record = healthy({ slices: [{ name: "core", files: ["a.ts"] }], passes });
  git("rm", "-q", "guard.ts");
  const gone = commit({});
  record.bar.gate.passed_at = gone;
  const status = (more = {}) => JSON.parse(run("status", save({ ...record, ...more }), "--repo", root).stdout);
  assert.equal(status().next, "run a review of 'core' at medium");
  assert.match(status().missing[0].message, /no longer holds guard\.ts, which no fix explains/);
  assert.equal(status({ findings: [finding({ pass: "medium", severity: "minor", fixed_in: gone })] }).healthy, true);
  assert.equal(status({ passes: [...passes, pass("medium", { id: "look", commit: gone, read: ["a.ts"] })] }).healthy, true);
});

test("a file whose name is not UTF-8 has to be read like any other", () => {
  const { root, git } = repository({ "a.ts": "one\n" });
  const entry = Buffer.concat([Buffer.from(`100644 ${git("rev-parse", "HEAD:a.ts")}\tcaf`), Buffer.from([0xe9]), Buffer.from(".ts\0")]);
  execFileSync("git", ["-C", root, "update-index", "-z", "--index-info"], { input: entry });
  git("commit", "-q", "-m", "name");
  const at = git("rev-parse", "HEAD");
  const name = "caf\ufffd.ts";
  const record = healthy({ slices: [{ name: "core", files: ["a.ts", name] }], passes: climbed().map((item) => ({ ...item, commit: at, read: ["a.ts"] })) });
  const about = (more) => JSON.parse(run("status", save({ ...record, ...more }), "--repo", root).stdout).missing.map((gap) => `${gap.about}: ${gap.message}`).join("\n");
  assert.match(about(), /was not read in full at low: caf.\.ts/);
  assert.doesNotMatch(about({ slices: [{ name: "core", files: ["a.ts"] }], excluded: [{ path: name, reason: "old" }] }), /caf/);
});

test("content decides what is binary, and a change of mode is a change", () => {
  const { root, git, head } = repository({ "a.ts": "one\n", ".gitattributes": "*.dat diff\n", "p.dat": "x\0y\n", "latin.ts": Buffer.from([0x63, 0xe9, 0x0a]) });
  const out = join(work, "content.json");
  assert.match(run("init", root, "--behind-ok", "--out", out).stdout, /Left out, .*: p\.dat\n/);
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")).slices[0].files, [".gitattributes", "a.ts", "latin.ts"]);
  git("update-index", "--chmod=+x", "a.ts");
  git("commit", "-q", "-m", "mode");
  git("reset", "-q", "--hard");
  const at = git("rev-parse", "HEAD");
  const passes = climbed().map((entry) => ({ ...entry, commit: at, read: [] }));
  const shown = JSON.parse(run("status", save(healthy({ base: head, slices: [{ name: "core", files: ["a.ts"] }], passes })), "--repo", root).stdout);
  assert.ok(shown.missing.some((gap) => gap.message === "was not read in full at low: a.ts"), JSON.stringify(shown.missing));
});

test("agreed is a date or null", () => {
  for (const agreed of ["not yet", "2026-13-01", "2026-02-31", 5, ""]) assert.throws(() => validate(healthy({ bar: { ...healthy().bar, agreed } })), /bar\.agreed/);
});

test("init warns when another remote is ahead of the one it compared with", () => {
  const { root, git, commit, head } = repository({ "a.ts": "one\n" });
  const newer = commit({ "a.ts": "two\n" });
  git("reset", "-q", "--hard", head);
  for (const [remote, at] of [["origin", head], ["upstream", newer]]) {
    git("remote", "add", remote, `https://example.invalid/${remote}.git`);
    git("update-ref", `refs/remotes/${remote}/main`, at);
  }
  git("update-ref", "refs/heads/main", head);
  const shown = run("init", root, "--out", join(work, "fork.json"));
  assert.equal(shown.code, 0);
  assert.match(shown.stderr, /^Warning: compared with origin\/main, but 1 commit behind upstream\/main/m);
});

test("a log with no tool output is named, and does not hide what the others prove", () => {
  const { root } = repository({ "a.ts": "one\n" });
  const [full, empty] = ["full.jsonl", "empty.jsonl"].map((name) => join(work, name));
  writeFileSync(full, row("one"));
  writeFileSync(empty, JSON.stringify({ message: { content: "No tool was needed." } }));
  const path = save(healthy({ slices: [{ name: "core", files: ["a.ts"] }] }));
  const at = (...logs) => run("coverage", path, "--repo", root, "--slice", "core", ...logs.flatMap((log) => ["--log", log]));
  const shown = at(full, empty);
  assert.equal(shown.code, 0);
  assert.match(shown.stderr, /^Warning: '.*empty\.jsonl' holds no tool output/);
  assert.equal(at(empty).code, 4);
});

test("the report says which levels ran, and what no pass has read", () => {
  const slices = [{ name: "core", files: ["src/a.ts", "src/b.ts"] }, { name: "web", files: ["src/c.ts"] }];
  const shown = report(healthy({ slices, seams: ["src/a.ts"], passes: [pass("low", { id: "P0", prior: true }), ...climbed()] }));
  assert.match(shown, /## Passes \(2 of 20\)\n\n`status` says which of these count towards a level\.\n\n- \*\*core:\*\* low \(low: 0 important, 0 minor\), medium \(medium: 0 important, 0 minor\)\. No pass has read: `src\/b\.ts`\n- \*\*web:\*\* no pass\. No pass has read: `src\/c\.ts`\n- \*\*\(seams\):\*\* no pass\. No pass has read: `src\/a\.ts`\n/);
});

test("the number of Git commands does not grow with the number of files", () => {
  const files = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`f${index}.ts`, `line ${index}\n`]));
  const { root, head } = repository(files);
  const [calls, bin] = [join(work, "many-calls"), join(work, "many-bin")];
  mkdirSync(bin);
  const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  writeFileSync(join(bin, "git"), `#!/bin/sh\necho x >> "${calls}"\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const names = Object.keys(files);
  const record = save(healthy({ slices: [{ name: "core", files: names }], passes: climbed().map((entry) => ({ ...entry, commit: head, read: names })) }));
  const log = join(work, "many.jsonl");
  writeFileSync(log, row(Object.values(files).join("")));
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  try {
    for (const args of [["status", record, "--repo", root], ["coverage", record, "--repo", root, "--slice", "core", "--log", log, "--commit", head]]) {
      writeFileSync(calls, "");
      assert.ok([0, 1].includes(run(...args).code));
      assert.ok(readFileSync(calls, "utf8").length / 2 < 30, `${args[0]}: ${readFileSync(calls, "utf8").length / 2}`);
    }
  } finally {
    process.env.PATH = path;
  }
});

test("a fix that was undone, or taken over in a merge, needs another look", () => {
  const { root, git, commit, head } = repository({ "a.ts": "one\n" });
  const fix = commit({ "a.ts": "two\n" });
  const passes = climbed().map((entry) => ({ ...entry, commit: head, read: ["a.ts"] }));
  const record = healthy({ slices: [{ name: "core", files: ["a.ts"] }], passes, findings: [finding({ pass: "medium", severity: "minor", fixed_in: fix })] });
  const status = () => {
    record.bar.gate.passed_at = git("rev-parse", "HEAD");
    return JSON.parse(run("status", save(record), "--repo", root).stdout);
  };
  assert.equal(status().healthy, true);
  // Other work, merged in, leaves the file alone.
  const tree = git("rev-parse", `${head}^{tree}`);
  const other = git("commit-tree", "-p", head, "-m", "other", tree);
  git("merge", "-q", "--no-edit", other);
  assert.equal(status().healthy, true);
  // A merge that takes the old text again.
  const undone = git("commit-tree", "-p", fix, "-p", other, "-m", "merge", tree);
  git("reset", "-q", "--hard", undone);
  assert.equal(status().next, "run a review of 'core' at medium");
  git("reset", "-q", "--hard", fix);
  commit({ "a.ts": "one\n" });
  assert.equal(status().next, "run a review of 'core' at medium");
});

test("a project that has no gate says so in the record, and the review may end", () => {
  for (const by of ["owner", "auto"]) {
    const step = next(healthy({ bar: { ...healthy().bar, by, gate: { command: null, passed_at: null, none: true } } }));
    assert.deepEqual(step, { may_stop: true, next: "report that the project has no gate, and propose one" });
  }
  assert.throws(() => validate(healthy({ bar: { ...healthy().bar, gate: { command: null, passed_at: null, none: "yes" } } })), /bar\.gate\.none/);
  assert.throws(() => validate(healthy({ bar: { ...healthy().bar, gate: { command: "x", passed_at: null, none: true } } })), /bar\.gate\.none/);
});

test("the report lists each redesign", () => {
  assert.match(report(healthy({ redesigns: [{ after: "medium", chosen: "One store." }] })), /## Redesigns \(1\)\n\n- After medium: One store\.\n/);
  assert.doesNotMatch(report(healthy()), /Redesigns/);
});

test("a wrong folder, and an option given twice, are named as mistakes", () => {
  const log = join(work, "twice.jsonl");
  writeFileSync(log, row("one"));
  const wrong = run("coverage", save(healthy()), "--repo", join(work, "no-such"), "--slice", "core", "--log", log);
  assert.equal(wrong.code, 4);
  assert.match(wrong.stderr, /no-such/);
  const twice = run("coverage", "r.json", "--repo", "x", "--slice", "core", "--slice", "web", "--log", log);
  assert.equal(twice.code, 2);
  assert.match(twice.stderr, /--slice is given twice/);
});

test("a file that had no text when a pass ran was not there for it to read", () => {
  const { root, git, commit } = repository({ "a.ts": "one\n", "wide.ts": Buffer.from("\ufeffone\n", "utf16le") });
  symlinkSync("a.ts", join(root, "link.ts"));
  const old = commit({});
  rmSync(join(root, "link.ts"));
  const fix = commit({ "wide.ts": "one\n", "link.ts": "two\n" });
  const record = healthy({ slices: [{ name: "core", files: ["a.ts", "link.ts", "wide.ts"] }], passes: climbed().map((entry) => ({ ...entry, commit: old, read: ["a.ts"] })), findings: [finding({ pass: "medium", severity: "minor", fixed_in: fix })] });
  record.bar.gate.passed_at = fix;
  const path = save(record);
  assert.equal(JSON.parse(run("status", path, "--repo", root).stdout).healthy, true);
  const log = join(work, "no-text.jsonl");
  writeFileSync(log, row("one"));
  assert.deepEqual(JSON.parse(run("coverage", path, "--repo", root, "--slice", "core", "--log", log, "--commit", old).stdout), { read: ["a.ts"], not_read: [], not_there: ["link.ts", "wide.ts"] });
  assert.equal(git("status", "--porcelain"), "");
});

test("coverage of a changeset asks only for what had changed by then", () => {
  const { root, commit, head } = repository({ "a.ts": "one\n", "lib/x.ts": "const x = 1;\n" });
  const first = commit({ "a.ts": "two\n" });
  commit({ "lib/x.ts": "const x = 2;\n" });
  const log = join(work, "changed.jsonl");
  writeFileSync(log, row("two"));
  const path = save(healthy({ base: head, slices: [{ name: "core", files: ["a.ts", "lib/x.ts"] }] }));
  assert.deepEqual(JSON.parse(run("coverage", path, "--repo", root, "--slice", "core", "--log", log, "--commit", first).stdout), { read: ["a.ts"], not_read: [], not_there: ["lib/x.ts"] });
});

test("init says when it had to guess the default branch", () => {
  const { root, git, head } = repository({ "a.ts": "one\n" });
  git("remote", "add", "origin", "https://example.invalid/tide.git");
  git("update-ref", "refs/remotes/origin/main", head);
  git("update-ref", "refs/heads/main", head);
  const init = () => run("init", root, "--out", join(work, `guess-${(count += 1)}.json`), "--passes", "10000");
  assert.match(init().stderr, /^Warning: .*not known.*origin\/main.*git remote set-head origin --auto/);
  git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  assert.deepEqual([init().code, init().stderr], [0, ""]);
});

test("a record that could not be written in full is not left behind", (t) => {
  const { root } = repository({ "a.ts": "one\n" });
  const out = join(work, "full-disk.json");
  const script = resolve(import.meta.dirname, "../skills/health-review/scripts/health.mjs");
  // Node gives every child its coverage folder. An empty file there would break the report.
  const shown = spawnSync("sh", ["-c", 'unset NODE_V8_COVERAGE; trap "" XFSZ; ulimit -f 0; exec "$@"', "sh", process.execPath, script, "init", root, "--out", out], { encoding: "utf8" });
  if (shown.signal !== null) return t.skip("the limit ended the process");
  assert.equal(shown.status, 4, shown.stderr);
  assert.ok(!existsSync(out));
});

test("a defect is left only on a day when the owner said so, and status names it", () => {
  for (const by of ["owner", "auto"]) {
    const bar = { ...healthy().bar, by };
    const bare = healthy({ bar, findings: [finding({ decision: "accept", reason: "Rare in practice." })] });
    only(bare, /F1: is left unfixed without the owner's own words and the date/);
    assert.equal(next(bare).may_stop, false);
  }
  assert.throws(() => validate(healthy({ findings: [finding({ accepted_on: "soon" })] })), /accepted_on of finding F1/);
  const { root, head } = repository({ "a.ts": "one\n" });
  const record = healthy({ slices: [{ name: "core", files: ["a.ts"] }], passes: climbed().map((entry) => ({ ...entry, commit: head, read: ["a.ts"] })), findings: [finding({ decision: "accept", reason: "Leave it, said the owner.", accepted_on: "2026-01-16" })] });
  record.bar.gate.passed_at = head;
  const path = save(record);
  assert.deepEqual(JSON.parse(run("status", path, "--repo", root).stdout).accepted, [{ about: "F1", reason: "Leave it, said the owner.", accepted_on: "2026-01-16" }]);
  assert.match(run("status", path, "--repo", root, "--format", "pretty").stdout, /^F1 is left unfixed, by the owner on 2026-01-16: Leave it, said the owner\.\n/);
  assert.match(report(record), /accept\. Leave it, said the owner\. \(2026-01-16\)/);
});

test("with two levels, the check follows each fix and the gate runs once, at the end", () => {
  const levels = (check, gate, more = {}) => healthy({ bar: { ...healthy().bar, check: { command: "just check", passed_at: check }, gate: { command: "just gate", passed_at: gate } }, ...more });
  assert.match(next(levels("c0", "c0", { passes: [] })).next, /^run the check at this commit.*the gate waits/);
  assert.match(next(levels("c9", "c0", { passes: [] })).next, /^run a review/, "a review does not wait for the gate");
  assert.deepEqual(next(levels("c9", "c0")), { may_stop: false, next: "run the gate at this commit, and fix what fails" });
  assert.equal(next(levels("c9", "c9")).ready, true);
  assert.equal(next(levels("c0", "c9")).ready, true, "the gate holds the check");
  only(levels("c9", "c0"), /'just gate' has not passed/);
  // A record with one command for everything asks for it each time, as before.
  assert.match(next(levels(null, "c0", { passes: [], bar: { ...healthy().bar, check: { command: null, passed_at: null }, gate: { command: "x", passed_at: "c0" } } })).next, /^run the gate/);
  assert.match(next(levels("abc", "c0")).next, /^correct the record for check/);
  for (const check of ["just check", { command: 3 }]) assert.throws(() => validate(healthy({ bar: { ...healthy().bar, check } })), /bar\.check/);
});

test("a gate commit that is not a full hash is a mistake in the record", () => {
  const record = healthy({ bar: { ...healthy().bar, gate: { command: "x", passed_at: "abc" } } });
  only(record, /^gate: names the commit 'abc', which is not the full hash/);
  assert.match(next(record).next, /^correct the record for gate/);
});

test("a file that was moved before a round had read it still has to be read", () => {
  const { root, git, commit, head } = repository({ "a.ts": "one\n", "b.ts": "body\n" });
  git("mv", "b.ts", "c.ts");
  const fix = commit({ "a.ts": "two\n" });
  const files = ["a.ts", "c.ts"];
  const status = (low, ...more) => {
    const passes = [pass("low", { commit: head, read: low }), pass("medium", { commit: head, read: ["a.ts"] }), ...more];
    const record = healthy({ slices: [{ name: "core", files }], passes, findings: [finding({ severity: "minor", pass: "medium", fixed_in: fix })] });
    record.bar.gate.passed_at = fix;
    return JSON.parse(run("status", save(record), "--repo", root).stdout);
  };
  assert.deepEqual([status(["a.ts", "b.ts"]).healthy, status(["a.ts", "b.ts"]).next], [false, "run a review of 'core' at medium"]);
  assert.equal(status(["a.ts", "b.ts"], pass("medium", { id: "rest", commit: fix, read: ["c.ts"] })).healthy, true);
  assert.equal(status(["a.ts"]).next, "run a review of 'core' at low");
});

test("coverage says when only the Read tool can prove a read", () => {
  const lines = Array.from({ length: 40 }, (_, index) => `const pool${index} = ${index};`);
  const { root } = repository({ "new.ts": lines.join("\n"), "old.ts": lines.slice(1).join("\n") });
  const log = join(work, "only-read.jsonl");
  writeFileSync(log, row(lines.join("\n")));
  const path = save(healthy({ slices: [{ name: "core", files: ["new.ts", "old.ts"] }] }));
  const at = (...more) => run("coverage", path, "--repo", root, "--slice", "core", "--log", log, ...more).stdout;
  assert.deepEqual(JSON.parse(at()).not_read, [{ path: "old.ts", share: 0, needs_read_tool: true }]);
  assert.match(at("--format", "pretty"), /not read: old\.ts \(it has no line of its own, so only opening it with the Read tool proves a read\)/);
});

test("only a confirmed finding needs a decision", () => {
  for (const check of ["rejected", "unchecked"]) {
    for (const decision of [null, undefined]) {
      const record = healthy({ findings: [finding({ check, decision })] });
      assert.equal(validate(record), record);
      assert.doesNotMatch(report(record), /null|undefined/);
    }
  }
  assert.throws(() => validate(healthy({ findings: [finding({ decision: null })] })), /decision of finding F1/);
  assert.throws(() => validate(healthy({ findings: [finding({ check: "rejected", decision: "leave" })] })), /decision of finding F1/);
});

test("a failure of Git is told in Git's words, not as a defect of the script", () => {
  const { root, git } = repository({ "a.ts": "one\n" });
  writeFileSync(resolve(root, git("rev-parse", "--git-path", "index")), "damaged");
  const shown = run("status", save(healthy()), "--repo", root);
  assert.equal(shown.code, 4);
  assert.match(shown.stderr, /Git failed: .*index/);
});

const many = (count, more = {}) => Array.from({ length: count }, (_, index) => finding({ id: `${more.pass ?? "low"}-${index}`, ...more }));
const goes = (level, slice = "core") => ({ may_stop: false, next: `run a review of '${slice}' at ${level}` });
const closes = (why) => ({ may_stop: true, next: `share the facts and ask the owner how to close the review: ${why}`, ready: true });
const ends = closes("it is healthy");
const ignored = (record, view = repo()) => uncounted(validate(record), view).map((entry) => `${entry.about}: ${entry.message}`);

test("the findings of a round decide the next one", () => {
  const levels = ["low", "medium", "high", "xhigh"];
  // For each level: what follows no, one, two, three, and four important defects.
  const table = { low: ["medium", "medium", "medium", "low", "low"], medium: [null, "high", "high", "medium", "medium"], high: [null, "xhigh", "xhigh", "high", "high"], xhigh: [null, "xhigh", "xhigh", "xhigh", "xhigh"] };
  for (const [level, row] of Object.entries(table)) {
    const passes = levels.slice(0, levels.indexOf(level) + 1).map((name, index) => pass(name, { commit: `c${index * 2 + 1}` }));
    const before = passes.slice(0, -1).map((entry, index) => finding({ id: `up-${index}`, pass: entry.id, fixed_in: `c${index * 2 + 2}` }));
    row.forEach((after, count) => {
      const found = many(count, { pass: level, fixed_in: `c${passes.length * 2}` });
      const minor = finding({ id: "small", pass: level, severity: "minor", fixed_in: `c${passes.length * 2}` });
      const view = repo({ commitsTo: () => [`c${passes.length * 2}`] });
      assert.deepEqual(next(healthy({ ...auto(), passes, findings: [...before, ...found, minor] }), view), after === null ? ends : goes(after), `${count} at ${level}`);
    });
  }
  // Only a confirmed defect counts, and not one that the owner chose to leave.
  for (const more of [{ check: "rejected" }, { decision: "accept", reason: "Leave it, said the owner.", accepted_on: "2026-01-16" }]) {
    assert.deepEqual(next(healthy({ findings: many(3, { pass: "medium", ...more }) })), ends);
  }
});

test("a round with only minor defects is the last one, however many there are", () => {
  const passes = [pass("medium", { commit: "c1" })];
  const small = many(25, { pass: "medium", severity: "minor" });
  const view = repo({ commitsTo: () => ["c2"] });
  assert.deepEqual(next(healthy({ ...auto(), passes, findings: small }), view), ends);
  assert.match(next(healthy({ ...auto(), passes, findings: [...small.slice(1), { ...small[0], fixed_in: null }] }), view).next, /^fix medium-0 now/, "each one still has to be fixed");
  assert.deepEqual(next(healthy({ ...auto(), passes, findings: [...small, finding({ pass: "medium" })] }), view), goes("high"), "an important one does lead to another");
});

test("a pass that was not the next step proves nothing, and spoils nothing", () => {
  const [low, medium] = climbed();
  const cases = [
    [[pass("high"), medium], [], "high: every climb starts at medium"],
    [[medium, { ...low, commit: "c9" }], [], "low: the part had ended its climb at medium"],
    [[low, pass("high"), medium], [], "high: medium was the next step after low"],
    [[low, { ...low, id: "down", commit: "c3" }, medium], [], "down: medium was the next step after low"],
    [[low, medium, pass("low", { id: "down" })], [], "down: the part had ended its climb at medium"],
    [[low, { ...medium, id: "early" }, { ...low, id: "again", commit: "c3" }, medium], many(3), "early: low was the next step after low"],
    [[low, { ...medium, id: "early", commit: "c1" }, medium], [finding({ severity: "minor" })], "early: F1 had to be fixed first"],
    [[{ ...low, read: [] }, { ...medium, id: "early" }, { ...low, id: "rest" }, medium], [], "early: low had not read src/a.ts"],
    [[pass("low", { id: "older", slice: "(seams)", prior: true }), pass("low", { id: "lost-too", commit: "b".repeat(40) }), ...climbed()], [], "lost-too: its commit is no longer in this repository"],
    [[...climbed(), pass("low", { id: "s", slice: "(seams)" })], [], "s: it is for the points where slices meet, and there is only one slice"],
    [[pass("low", { id: "lost", commit: "a".repeat(40) }), low, medium], [], "lost: its commit is no longer in this repository"],
  ];
  for (const [passes, findings, why] of cases) {
    const record = healthy({ passes, findings });
    assert.deepEqual(ignored(record), [why]);
    assert.deepEqual(messages(record), [], why);
  }
  assert.deepEqual(next(healthy({ passes: [low, pass("high")] })), goes("medium"));
  // What it found still has to be fixed.
  assert.match(next(healthy({ passes: [low, pass("high"), medium], findings: [finding({ pass: "high", fixed_in: null })] })).next, /^fix F1 now/);
});

test("a pass from before the plan proves no level", () => {
  assert.deepEqual(messages(healthy({ passes: [pass("medium", { prior: true })] })), ["core: has had no pass at medium that counts"]);
  assert.deepEqual(messages(healthy({ passes: [pass("high", { id: "old", prior: true }), ...climbed()] })), []);
});

test("passes that together read the part once are one round", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const view = repo({ files });
  const slices = [{ name: "core", files }];
  const step = (passes, findings = []) => next(healthy({ slices, passes, findings }), view);
  const low = pass("low", { commit: "c1" });
  assert.match(messages(healthy({ slices, passes: [low] }), view)[0], /was not read in full at low: src\/b\.ts/);
  assert.deepEqual(step([low]), goes("low"));
  // The rest may be read before the fixes or after them, and the findings add up.
  for (const commit of ["c1", "c8"]) {
    const rest = pass("low", { id: "rest", commit, read: ["src/b.ts"] });
    assert.deepEqual(step([low, rest]), goes("medium"));
    assert.deepEqual(step([low, rest], [...many(2), finding({ id: "R", pass: "rest", fixed_in: "c9" })]), goes("low"));
  }
  // A second look at the same commit is the same round: nothing was fixed in between.
  const both = (id, commit) => pass("low", { id, commit, read: files });
  assert.deepEqual(step([both("P1", "c1"), both("P2", "c1")], many(3, { pass: "P1" })), goes("low"));
  // A full repeat stands on its own, also after a round that was cut off.
  assert.deepEqual(step([both("P1", "c1"), both("P2", "c9")], many(3, { pass: "P1" })), goes("medium"));
  assert.deepEqual(step([low, both("P2", "c9")], many(3)), goes("medium"));
  // A repeat that read nothing is not one.
  assert.deepEqual(step([both("P1", "c1"), pass("low", { id: "P2", read: [] })], many(3, { pass: "P1" })), goes("low"));
});

test("once the climb has ended, only a recorded fix may change the code", () => {
  const passes = [pass("low", { commit: "c1" }), pass("medium", { commit: "c2" })];
  const small = (more) => finding({ pass: "medium", severity: "minor", fixed_in: "c4", ...more });
  const view = (commits) => repo({ commitsTo: () => commits });
  assert.deepEqual(next(healthy({ passes, findings: [small()] }), view(["c4"])), ends, "a minor fix needs no other look");
  only(healthy({ passes, findings: [small()] }), /holds code that no pass has read and no fix explains: src\/a\.ts/, view(["c4", "c5"]));
  only(healthy({ passes, findings: [small({ check: "rejected" })] }), /no fix explains/, view(["c4"]));
  only(healthy({ passes }), /no fix explains/, view([]));
  assert.deepEqual(next(healthy({ passes }), view(["c5"])), goes("medium"));
  const files = ["src/a.ts", "src/new.ts"];
  const blob = (commit, path) => (path === "src/new.ts" && commit < "c5" ? null : path);
  const grown = { slices: [{ name: "core", files }], passes };
  const later = repo({ files, blob, commitsTo: () => ["c5"] });
  assert.deepEqual(next(healthy(grown), later), goes("medium"));
  // It is enough to read what changed, and what that finds counts.
  const look = pass("medium", { id: "look", read: ["src/new.ts"] });
  assert.deepEqual(next(healthy({ ...grown, passes: [...passes, look] }), later), ends);
  assert.deepEqual(next(healthy({ ...grown, passes: [...passes, { ...look, commit: "c6" }], findings: [finding({ pass: "look", fixed_in: "c7" })] }), later), goes("high"));
});

test("the owner may ask for one more level, and any above the climb", () => {
  for (const level of ["high", "max", "ultra"]) {
    const record = healthy({ passes: [...climbed(), pass(level)] });
    assert.deepEqual([messages(record), ignored(record)], [[], []], level);
  }
  // A level above the climb takes the place of none in it.
  assert.deepEqual(next(healthy({ passes: [pass("max")] })), goes("medium"));
  assert.deepEqual(next(healthy({ passes: [...climbed(), pass("high", { read: [] })] })), goes("high"));
  assert.match(next(healthy({ passes: [...climbed(), pass("max")], findings: [finding({ pass: "max", fixed_in: null })] })).next, /^fix F1 now/);
});

const parts = (path) => climbed().map((entry) => ({ ...entry, read: [path] }));
const of = (slice, path) => parts(path).map((entry) => ({ ...entry, id: `${slice}-${entry.id}`, slice, commit: "c9" }));

test("parts are taken one at a time, on top of each other, and the seams come last", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const view = repo({ files });
  const slices = [{ name: "core", files: ["src/a.ts"] }, { name: "web", files: ["src/b.ts"] }];
  const record = (passes, more) => healthy({ slices, seams: ["src/a.ts"], passes, ...more });
  const [web, seams] = [of("web", "src/b.ts"), of("(seams)", "src/a.ts")];
  const findings = [finding()];
  assert.deepEqual(next(record(climbed(), { findings }), view), goes("medium", "web"), "the next part waits for no merge");
  assert.deepEqual(next(record([web[0]]), view), goes("medium", "web"), "a part that was begun comes first");
  assert.deepEqual(next(record([...climbed(), ...web]), view), goes("medium", "(seams)"));
  assert.deepEqual(messages(record([...climbed(), ...web, ...seams], { findings }), view), []);
  const early = record([...climbed(), web[0], seams[0], web[1]]);
  assert.deepEqual(ignored(early, view), ["(seams)-low: 'web' had to be finished first"]);
  assert.deepEqual(next(early, view), goes("medium", "(seams)"));
  const unfixed = record([climbed()[0], { ...climbed()[1], commit: "c5" }, ...web.map((entry) => ({ ...entry, commit: "c5" })), { ...seams[0], commit: "c5" }], { findings: [finding({ pass: "web-medium", severity: "minor", fixed_in: "c7" })] });
  assert.deepEqual(ignored(unfixed, view), ["(seams)-low: 'web' had to be finished first"]);
  assert.match(messages(record([...climbed(), ...web], { seams: [] }), view)[0], /no files are named/);
  slices[1].files.push("src/a.ts");
  assert.match(messages(record(climbed()), view)[0], /is in 2 slices: core, web/);
});

test("the seams wait for every slice, also when a pass over them was run too early", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const view = repo({ files });
  const slices = [{ name: "core", files: ["src/a.ts"] }, { name: "web", files: ["src/b.ts"] }];
  const [web, seams] = [of("web", "src/b.ts"), of("(seams)", "src/a.ts")];
  const step = (passes) => next(healthy({ slices, seams: ["src/a.ts"], passes }), view);
  assert.deepEqual(step([...climbed(), seams[0]]), goes("medium", "web"));
  // A slice that was added once the seams were done.
  const old = seams.map((entry) => ({ ...entry, id: `old-${entry.id}` }));
  assert.deepEqual(step([...climbed(), ...old]), goes("medium", "web"));
  // A pass that does not count begins no part.
  assert.deepEqual(step([{ ...web[1], id: "early", level: "high" }]), goes("medium", "core"));
});

test("code is unread when the commit that a pass read has left the branch", () => {
  const { root, git, commit, head } = repository({ "a.ts": "one\n" });
  const read = commit({ "a.ts": "guarded\n" });
  git("reset", "-q", "--hard", head);
  const fix = commit({ "a.ts": "one\ntwo\n" });
  const record = healthy({ slices: [{ name: "core", files: ["a.ts"] }], passes: climbed().map((entry) => ({ ...entry, commit: read, read: ["a.ts"] })), findings: [finding({ pass: "medium", severity: "minor", fixed_in: fix })] });
  record.bar.gate.passed_at = fix;
  const shown = JSON.parse(run("status", save(record), "--repo", root).stdout);
  assert.deepEqual([shown.healthy, shown.next], [false, "run a review of 'core' at medium"]);
});

test("a pass above the climb does not stand in for one in it", () => {
  const passes = [pass("low", { commit: "c1" }), pass("medium", { commit: "c2" }), pass("max")];
  assert.deepEqual(next(healthy({ passes }), repo({ commitsTo: () => ["c5"] })), goes("medium"));
});

test("a record says what it is compared with, or null", () => {
  const { base, ...none } = healthy();
  assert.equal(base, null);
  for (const record of [none, { ...none, base: "" }, { ...none, base: 3 }]) assert.match(run("report", save(record)).stderr, /base is missing or empty; use null/);
});

test("a slice whose files were all deleted without a recorded fix needs a look at what used them", () => {
  const slices = [{ name: "core", files: [] }, { name: "web", files: ["src/b.ts"] }];
  const view = (commit) => repo({ files: ["src/b.ts"], blob: (at, path) => (path === "src/a.ts" && at >= "c5" ? null : `${path}@${at}`), commitsTo: (since) => (since < "c5" ? [commit] : []) });
  const passes = [pass("low", { commit: "c1" }), pass("medium", { commit: "c2" }), ...of("web", "src/b.ts"), ...of("(seams)", "src/b.ts")];
  const record = { slices, seams: ["src/b.ts"], passes };
  assert.deepEqual(next(healthy(record), view("c5")), goes("medium"));
  assert.deepEqual(next(healthy({ ...record, findings: [finding({ pass: "medium", severity: "minor", fixed_in: "c5" })] }), view("c5")), ends);
  const look = pass("medium", { id: "look", commit: "c9", read: ["src/b.ts"] });
  assert.deepEqual(next(healthy({ ...record, passes: [...passes.slice(0, 2), look, ...passes.slice(2)] }), view("c5")), ends);
});

test("a look at one changed file does not ask for others that a recorded fix explains", () => {
  const files = ["src/a.ts", "src/new.ts"];
  const view = repo({ files, blob: (commit, path) => (path === "src/new.ts" && commit < "c3" ? null : `${path}@${commit}`), commitsTo: (since, path) => (path === "src/new.ts" ? ["c3"] : since < "c5" ? ["c5"] : []) });
  const passes = [pass("low", { commit: "c1" }), pass("medium", { commit: "c2" })];
  const record = { slices: [{ name: "core", files }], findings: [finding({ pass: "medium", severity: "minor", fixed_in: "c3" })] };
  assert.match(messages(healthy({ ...record, passes }), view)[0], /no fix explains: src\/a\.ts$/);
  assert.deepEqual(next(healthy({ ...record, passes: [...passes, pass("medium", { id: "look" })] }), view), ends);
});

test("a defect that is recorded late, under the last pass, cancels no pass over the seams", () => {
  const slices = [{ name: "core", files: ["src/a.ts"] }, { name: "web", files: ["src/b.ts"] }];
  const at = (list) => list.map((entry) => ({ ...entry, commit: "c2" }));
  const passes = [...at(of("core", "src/a.ts")), ...at(of("web", "src/b.ts")), ...at(of("(seams)", "src/a.ts"))];
  const late = finding({ pass: "(seams)-medium", severity: "minor", fixed_in: "c3" });
  const view = repo({ files: ["src/a.ts", "src/b.ts"], commitsTo: () => ["c3"] });
  assert.deepEqual(next(healthy({ slices, seams: ["src/a.ts"], passes, findings: [late] }), view), ends);
  assert.deepEqual(ignored(healthy({ slices, seams: ["src/a.ts"], passes, findings: [late] }), view), []);
});

test("a pass that read nothing is no look at what used a deleted file", () => {
  const view = repo({ blob: (at, path) => (path === "src/guard.ts" && at >= "c5" ? null : `${path}@same`), commitsTo: (since, path) => (path === "src/guard.ts" && since < "c5" ? ["c5"] : []) });
  const passes = climbed().map((entry) => ({ ...entry, commit: "c1", read: ["src/a.ts", "src/guard.ts"] }));
  const step = (...more) => next(healthy({ passes: [...passes, ...more] }), view);
  assert.deepEqual(step(), goes("medium"));
  assert.deepEqual(step(pass("medium", { id: "cut", read: [] })), goes("medium"));
  assert.deepEqual(step(pass("medium", { id: "look" })), ends);
  // The same where the slice has no file left.
  const empty = (...more) => next(healthy({ slices: [{ name: "core", files: [] }, { name: "web", files: ["src/a.ts"] }], seams: ["src/a.ts"], passes: [...passes, ...more, ...of("web", "src/a.ts"), ...of("(seams)", "src/a.ts")] }), view);
  assert.deepEqual(empty(pass("medium", { id: "cut", read: [] })), goes("medium"));
  assert.deepEqual(empty(pass("medium", { id: "look" })), ends);
});

test("a look after a finished round is judged by its own findings", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const view = repo({ files, commitsTo: (since) => (since < "c5" ? ["c5"] : ["c7"]) });
  const look = (id) => pass("low", { id, commit: "c6", read: ["src/a.ts"] });
  const rest = pass("low", { id: "rest", commit: "c6", read: ["src/b.ts"] });
  const step = (passes, findings) => {
    const record = healthy({ slices: [{ name: "core", files }], passes: [pass("low", { commit: "c1", read: files }), ...passes], findings: [...many(2), ...findings] });
    record.bar.stage = "building";
    return next(record, view);
  };
  assert.deepEqual(step([look("look"), rest], many(1, { pass: "look", fixed_in: "c7" })), { may_stop: true, next: "report that it is settled" });
  assert.deepEqual(step([look("look"), rest], [...many(2, { pass: "look", fixed_in: "c7" }), ...many(1, { pass: "rest", fixed_in: "c7" })]), goes("low"), "two looks at one commit add up");
});

test("the look that an emptied slice needs counts, at whatever level its climb had reached", () => {
  const view = repo({ files: ["src/b.ts"], blob: (at, path) => (path === "src/a.ts" && at >= "c5" ? null : `${path}@same`), commitsTo: (since, path) => (path === "src/a.ts" && since < "c5" ? ["c5"] : []) });
  const slices = [{ name: "core", files: [] }, { name: "web", files: ["src/b.ts"] }];
  for (const [level, count] of [["low", 0], ["low", 1], ["low", 3], ["medium", 1]]) {
    const passes = [pass("low", { commit: "c1" }), ...(level === "medium" ? [pass("medium", { commit: "c1" })] : [])];
    const findings = many(count, { pass: level });
    assert.deepEqual(next(healthy({ slices, seams: ["src/b.ts"], passes, findings }), view), goes(level));
    const looked = healthy({ slices, seams: ["src/b.ts"], passes: [...passes, pass(level, { id: "look", read: ["src/b.ts"] })], findings });
    assert.deepEqual(ignored(looked, view), []);
    assert.deepEqual(next(looked, view), goes("medium", "web"));
  }
});

test("the seams wait for a slice that holds code no pass has read", () => {
  const slices = [{ name: "core", files: ["src/a.ts"] }, { name: "web", files: ["src/b.ts"] }];
  const view = repo({ files: ["src/a.ts", "src/b.ts"], blob: (at, path) => (path === "src/a.ts" ? `a@${at >= "c5"}` : "b"), commitsTo: (since, path) => (path === "src/a.ts" && since < "c5" ? ["c5"] : []) });
  const at = (commit, list) => list.map((entry) => ({ ...entry, commit }));
  const done = [...at("c2", of("core", "src/a.ts")), ...at("c2", of("web", "src/b.ts"))];
  const record = (commit) => healthy({ slices, seams: ["src/b.ts"], passes: [...done, ...at(commit, of("(seams)", "src/b.ts"))] });
  assert.deepEqual(ignored(record("c6"), view), ["(seams)-low: 'core' had to be finished first", "(seams)-medium: 'core' had to be finished first"]);
  assert.deepEqual(ignored(record("c3"), view), [], "the change came after these");
});

test("a second look at the same commit adds to the first, also when that found an important defect", () => {
  const files = ["src/a.ts", "src/b.ts"];
  const view = repo({ files, commitsTo: (since) => (since < "c5" ? ["c5"] : ["c7"]) });
  const passes = [pass("low", { commit: "c1", read: files }), pass("medium", { commit: "c2", read: files }), pass("medium", { id: "one", commit: "c6" }), pass("medium", { id: "two", commit: "c6", read: ["src/b.ts"] })];
  const record = healthy({ slices: [{ name: "core", files }], passes, findings: [...many(1, { pass: "one", fixed_in: "c7" }), ...many(3, { pass: "two", fixed_in: "c7" })] });
  assert.deepEqual(ignored(record, view), []);
  assert.deepEqual(next(record, view), goes("medium"));
});

test("three repeats in a row at one level put the design in question, once", () => {
  const rounds = (commits, count = 3) => {
    const passes = commits.map((commit) => pass("low", { id: commit, commit }));
    return { passes, findings: passes.flatMap((entry) => many(count, { pass: entry.id, fixed_in: `c${Number(entry.id[1]) + 1}` })) };
  };
  const open = rounds(["c1", "c3", "c5"]);
  assert.deepEqual(next(healthy(open)), { may_stop: true, next: "ask the owner to choose a redesign of 'core', with a recommendation, and log it in redesigns, with 'c5' as after" });
  const alone = healthy({ ...auto(), ...open });
  assert.equal(next(alone).may_stop, false);
  assert.match(next(alone).next, /^look for the shared cause in 'core'/);
  assert.ok(messages(alone).some((line) => /take the redesign you recommend, log it in choices and redesigns, and go on/.test(line)));
  assert.deepEqual(next(healthy(rounds(["c1", "c3"]))), goes("low"));
  // The count starts again after a redesign.
  assert.deepEqual(next(healthy({ ...open, redesigns: [{ after: "c5", chosen: "One store." }] })), goes("low"));
  assert.deepEqual(next(healthy({ ...open, redesigns: [{ after: "c3", chosen: "One store." }] })), goes("low"));
  // A round that was cut off neither counts nor hides the others.
  const files = ["src/a.ts", "src/b.ts"];
  const cut = rounds(["c1", "c3", "c5"]);
  for (const entry of cut.passes) entry.read = files;
  cut.passes.splice(2, 0, pass("low", { id: "cut", commit: "c4" }));
  assert.match(next(healthy({ ...cut, slices: [{ name: "core", files }] }), repo({ files })).next, /^ask the owner to choose a redesign/);
  for (const redesigns of [[{ after: "c5" }], [{ after: "none", chosen: "x" }], ["c5"]]) assert.throws(() => validate(healthy({ ...open, redesigns })), /redesigns/);
});

test("a review goes on until it is healthy, or its passes are used and everything is fixed", () => {
  const low = [pass("low", { commit: "c1" })];
  const step = (more, view) => next(healthy({ ...auto(), ...more }), view);
  assert.deepEqual(step({ passes: [] }), goes("medium"));
  const spent = step({ ...auto({ max_passes: 1 }), passes: low, findings: many(3) });
  assert.equal(spent.may_stop, true);
  assert.equal(spent.ready, true);
  assert.match(spent.next, /how to close the review: everything found is fixed, and the passes are used/);
  assert.equal(step({ ...auto({ max_passes: 1 }), passes: low, findings: many(3, { fixed_in: null }) }).ready, undefined);
  assert.match(step({ passes: low }, repo({ clean: false })).next, /^commit the changes/);
  assert.match(step({ bar: { ...auto().bar, gate: { command: "x", passed_at: "c1" } }, passes: low }).next, /^run the gate/);
  assert.equal(step({ bar: { ...auto().bar, agreed: null }, passes: [] }).may_stop, false);
  assert.equal(next(healthy({ bar: { ...healthy().bar, agreed: null }, passes: [] })).may_stop, true);
});

test("a part that a fix emptied is finished once its findings are fixed", () => {
  const slices = [{ name: "core", files: [] }, { name: "web", files: ["src/b.ts"] }];
  const view = repo({ files: ["src/b.ts"], commitsTo: () => ["c2"] });
  for (const count of [1, 3]) assert.deepEqual(next(healthy({ slices, seams: ["src/b.ts"], passes: [pass("low", { commit: "c1" })], findings: many(count) }), view), goes("medium", "web"));
  const passes = [...of("web", "src/b.ts"), ...of("(seams)", "src/b.ts")];
  assert.deepEqual(next(healthy({ slices, seams: ["src/b.ts"], passes }), view), ends);
});

test("status names a pass that does not count", () => {
  const { root, head } = repository({ "a.ts": "one\n" });
  const record = healthy({ slices: [{ name: "core", files: ["a.ts"] }], passes: ["low", "high", "medium"].map((level) => pass(level, { commit: head, read: ["a.ts"] })) });
  record.bar.gate.passed_at = head;
  const shown = run("status", save(record), "--repo", root, "--format", "pretty");
  assert.equal(shown.code, 0);
  assert.match(shown.stdout, /^high does not count: medium was the next step after low\nPasses: 3 of 20\nHealthy at /);
});

test("doing what next says ends healthy, whatever the passes find and whatever else was run", () => {
  let seed = 7;
  const random = (below) => (seed = (seed * 48271) % 2147483647) % below;
  const files = [["src/a.ts", "src/d.ts"], ["src/b.ts"]];
  const levels = ["low", "medium", "high", "xhigh", "max"];
  for (let turn = 0; turn < 150; turn += 1) {
    const slices = files.map((paths, index) => ({ name: `part ${index}`, files: paths })).slice(0, 1 + (turn % 2));
    const scope = slices.flatMap((slice) => slice.files);
    const record = healthy({ ...(turn % 3 === 0 ? auto() : {}), slices, seams: slices.length > 1 ? ["src/b.ts"] : [], passes: [], redesigns: [], closings: [], choices: [] });
    const changes = [scope]; // What each commit changed; its number is its place here.
    const hash = (index) => String(index).padStart(40, "0");
    const last = (commit, path) => changes.slice(0, Number(commit) + 1).findLastIndex((paths) => paths.includes(path));
    const commitsTo = (since, path) => changes.flatMap((paths, index) => (index > Number(since) && paths.includes(path) ? [hash(index)] : []));
    const look = (level, slice, commit, read, count) => {
      const id = `P${record.passes.length}`;
      record.passes.push(pass(level, { id, slice, commit, read }));
      for (let index = 0; index < count; index += 1) {
        changes.push([["src/a.ts"], ["lib/c.ts"], scope][random(3)]);
        record.findings.push(finding({ id: `${id}-${index}`, pass: id, severity: random(2) === 0 ? "minor" : "important", fixed_in: hash(changes.length - 1) }));
      }
    };
    record.bar.max_passes = 1000;
    let step;
    let view;
    for (let steps = 0; steps < 200; steps += 1) {
      const head = hash(changes.length - 1);
      view = repo({ head, files: scope, known: (commit) => /^\d{40}$/.test(commit), changedIn: (commit) => changes[Number(commit)], commitsTo, blob: (commit, path) => `${path}@${last(commit, path)}` });
      record.bar.gate.passed_at = head;
      step = next(record, view);
      const asked = /^run a review of '(.+)' at (\w+)$/.exec(step.next);
      if (asked !== null) {
        const [, slice, level] = asked;
        const part = slice === "(seams)" ? record.seams : slices.find((entry) => entry.name === slice).files;
        // Some passes are cut off, some are out of turn, and some code changes with no fix.
        if (steps < 60 && random(4) === 0) look(levels[random(5)], slices[random(slices.length)].name, hash(random(changes.length)), scope.filter(() => random(2) === 0), random(3));
        look(level, slice, hash(changes.length - 1), random(4) === 0 ? part.filter(() => random(2) === 0) : part, steps > 60 ? 0 : random(6));
        if (steps < 60 && random(8) === 0) changes.push([scope[0]]);
      } else if (/redesign|round after round/.test(step.next)) {
        const design = /'(P\d+)' as after/.exec(step.next);
        if (design !== null) record.redesigns.push({ after: design[1], chosen: "One store." });
        if (step.ready) record.closings.push(answer({ after: record.passes.at(-1).id, commit: head, decision: "more passes" }));
      }
      else break;
    }
    assert.deepEqual(step, ends, `${turn}: ${step.next}: ${messages(record, view).join(" | ")}`);
  }
});

test("a review whose passes are used is ready for the owner's decision, not unhealthy", () => {
  const { root, head } = repository({ "a.ts": "one\n" });
  const record = healthy({ slices: [{ name: "core", files: ["a.ts"] }], passes: [pass("low", { commit: head, read: ["a.ts"] })] });
  record.bar.gate.passed_at = head;
  const shown = (...more) => run("status", save(record), "--repo", root, ...more);
  assert.equal(JSON.parse(shown().stdout).ready, false);
  assert.match(shown("--format", "pretty").stdout, /Still open: 1/);
  record.bar.max_passes = 1;
  assert.equal(shown().code, 1, "only a healthy review exits 0");
  const { healthy: isHealthy, ready, may_stop } = JSON.parse(shown().stdout);
  assert.deepEqual([isHealthy, ready, may_stop], [false, true, true]);
  const pretty = shown("--format", "pretty").stdout;
  assert.match(pretty, /Ready for the owner's decision at /);
  assert.doesNotMatch(pretty, /Still open/);
});

/** Rounds that each found important defects, from low upward, at c1, c2, and so on. */
const troubles = (levels, count = 1) => {
  const passes = levels.map((level, index) => pass(level, { id: `T${index}`, commit: `c${index + 1}` }));
  return { passes, findings: passes.flatMap((entry, index) => many(count, { pass: entry.id, fixed_in: `c${index + 2}` })) };
};
const answer = (more = {}) => ({ after: "medium", commit: "c9", on: "2026-01-16", decision: "go ahead", words: "Ship it.", ...more });

test("a review that keeps finding important defects is put to the owner after three rounds", () => {
  const stalled = "everything found is fixed, but round after round of 'core' finds important defects";
  assert.deepEqual(next(healthy(troubles(["low", "medium", "high"]))), goes("xhigh"), "low does not count");
  const open = troubles(["low", "medium", "high", "xhigh"]);
  assert.deepEqual(next(healthy(open)), closes(stalled));
  assert.deepEqual(next(healthy({ ...auto(), ...open })), goes("xhigh"), "a review that does not ask goes on");
  const on = answer({ after: "T3", decision: "more passes", words: "Two more." });
  assert.deepEqual(next(healthy({ ...open, closings: [on] })), goes("xhigh"), "the count starts again");
  const more = troubles(["low", "medium", "high", "xhigh", "xhigh", "xhigh", "xhigh"]);
  assert.match(next(healthy({ ...more, closings: [on] })).next, /round after round of 'core'/);
  // The same rounds may put the design in question. That is one question, not two.
  const repeated = troubles(["low", "medium", "medium", "medium"], 3);
  repeated.findings = repeated.findings.filter((entry) => entry.pass !== "T0");
  const both = next(healthy(repeated));
  assert.deepEqual([both.may_stop, both.ready], [true, true]);
  assert.match(both.next, /more passes would start with a redesign.*'T3' as after$/);
});

test("the owner's answer closes a review, for the code it was given for", () => {
  const spent = { bar: { ...healthy().bar, max_passes: 1 }, passes: [pass("low", { id: "medium", commit: "c1" })] };
  const step = (more, view) => next(healthy({ ...spent, ...more }), view);
  assert.deepEqual(step({}), closes("everything found is fixed, and the passes are used"));
  for (const decision of ["go ahead", "hold"]) {
    assert.deepEqual(step({ closings: [answer({ decision })] }), { may_stop: true, next: `report that the owner closed the review on 2026-01-16: ${decision}` });
  }
  assert.equal(next(healthy({ closings: [answer()] })).ready, undefined, "a healthy review is closed too");
  for (const more of [{ commit: "c8" }, { commit: "gone" }, { decision: "more passes" }]) assert.equal(step({ closings: [answer(more)] }).ready, true, JSON.stringify(more));
  const again = { passes: [...spent.passes, pass("low", { id: "later" })], closings: [answer()] };
  assert.equal(step(again).ready, true, "another pass opens it again");
  assert.match(step({ closings: [answer()], findings: [finding({ pass: "medium", fixed_in: null })] }).next, /^fix F1 now/, "no answer closes over an unfixed defect");
  for (const more of [{ decision: "fine" }, { words: "" }, { on: "2026-02-31" }, { after: "none" }, { commit: "" }]) {
    assert.throws(() => validate(healthy({ closings: [answer(more)] })), /closings/, JSON.stringify(more));
  }
});

test("status and report show how a review was closed", () => {
  const { root, commit, head } = repository({ "a.ts": "one\n" });
  const record = healthy({ slices: [{ name: "core", files: ["a.ts"] }], passes: [pass("low", { commit: head, read: ["a.ts"] })] });
  record.bar.max_passes = 1;
  record.bar.gate.passed_at = head;
  const status = (...more) => run("status", save(record), "--repo", root, ...more);
  record.closings = [answer({ after: "low", commit: head, decision: "hold", words: "Not now." })];
  assert.equal(status().code, 1);
  record.closings.push(answer({ after: "low", commit: head }));
  assert.equal(status().code, 0);
  assert.deepEqual([JSON.parse(status().stdout).healthy, JSON.parse(status().stdout).closed.words], [false, "Ship it."]);
  assert.match(status("--format", "pretty").stdout, /Closed by the owner on 2026-01-16: go ahead/);
  assert.match(report(record), /## How the owner closed it\n\n- After low, on 2026-01-16: hold\. "Not now\."\n- After low, on 2026-01-16: go ahead\. "Ship it\."\n/);
  assert.match(report(record), /low \(low: 0 important, 0 minor\)/);
  record.findings = [finding({ check: "unchecked", decision: null, fixed_in: null })];
  assert.deepEqual([status().code, JSON.parse(status().stdout).closed], [1, null]);
  record.findings = [];
  commit({ "a.ts": "two\n" });
  assert.deepEqual([status().code, JSON.parse(status().stdout).closed], [1, null]);
});

test("a review plans, shows, and delivers its fixes as a stack that is merged once", () => {
  const read = (path) => readFileSync(new URL(`../skills/health-review/${path}`, import.meta.url), "utf8");
  const skill = read("SKILL.md");
  assert.match(skill.slice(skill.indexOf("## 1."), skill.indexOf("## 2.")), /cost to merge/);
  assert.match(skill.slice(skill.indexOf("## 4."), skill.indexOf("## 5.")), /run `moved`/);
  assert.match(skill.slice(skill.indexOf("## 5. Close")), /publish the stack/);
  assert.match(read("references/closing.md"), /pull-requests\.md/);
  assert.match(read("references/pull-requests.md"), /`stacked-prs` skill/);
});
