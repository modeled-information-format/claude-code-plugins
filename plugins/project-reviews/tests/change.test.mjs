// The health review of a change: counted steps that always end. Everything here is invented.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { main } from "../skills/health-review/scripts/lib/cli.mjs";
import { gaps, nextStep, report, uncounted, validate } from "../skills/health-review/scripts/lib/record.mjs";

for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_NAMESPACE", "GIT_PREFIX"]) delete process.env[name];
Object.assign(process.env, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });
const work = mkdtempSync(join(tmpdir(), "change-review-"));
after(() => rmSync(work, { recursive: true, force: true }));

const hash = (n) => String(n).padStart(40, "0");
/** Commits are numbered in a row; each one that `changed` names changed those files. */
const view = (head, changed = {}, more = {}) => ({
  head: hash(head), clean: true, files: ["a.ts", "b.ts"], known: (commit) => /^\d{40}$/.test(commit) && Number(commit) <= head,
  contains: (commit, older) => Number(older) <= Number(commit),
  changedIn: (commit) => changed[Number(commit)] ?? [],
  commitsTo: (since, path) => Object.keys(changed).filter((n) => n > Number(since) && changed[n].includes(path)).map(hash),
  blob: (commit, path) => `${path}@${Math.max(0, ...Object.keys(changed).map(Number).filter((n) => n <= Number(commit) && changed[n].includes(path)))}`,
  wasInScope: () => true, ...more,
});
const record = (more = {}, bar = {}) => ({
  version: 1, subject: "tidepool", paths: [], base: "refs/heads/main",
  bar: { agreed: "2026-01-15", stage: "finished", by: "owner", steps: "all", older: "important", max_passes: 6, gate: { command: "npm test", passed_at: null }, ...bar },
  excluded: [], slices: [{ name: "core", files: ["a.ts", "b.ts"] }], seams: [], choices: [], redesigns: [], closings: [], passes: [], findings: [], ...more,
});

/** Do what `status` says, with a reviewer that finds `counts[n]` important defects in pass n. */
function play(counts, bar = {}, { origin = "change", severity = "important" } = {}) {
  const review = record({}, bar);
  const changed = {};
  let head = 1;
  const trail = [];
  for (let turn = 0; turn < 60; turn += 1) {
    const repo = view(head, changed);
    review.bar.gate.passed_at = repo.head;
    const step = nextStep(validate(review), repo);
    if (step.ready) return { review, trail, step, repo };
    if (/redesign/.test(step.next)) {
      review.redesigns.push({ after: review.passes.at(-1).id, chosen: "One owner for the tide table." });
      continue;
    }
    const [, kind, level] = /at (?=\w+, and record)/.test(step.next) ? [null, /kind (\w+);/.exec(step.next)[1], /at (\w+), and record/.exec(step.next)[1]] : assert.fail(step.next);
    const id = `P${review.passes.length + 1}`;
    trail.push(`${kind} ${level}`);
    review.passes.push({ id, slice: "core", kind, level, commit: repo.head, read: /has to read (.*)$/.exec(step.next)[1].split(", ") });
    const found = counts[review.passes.length - 1] ?? 0;
    if (found > 0) {
      head += 1;
      changed[head] = ["a.ts"];
      for (let n = 1; n <= found; n += 1) review.findings.push({ id: `${id}-${n}`, pass: id, file: "a.ts", line: n, severity, origin, summary: "The tide is wrong.", check: "confirmed", evidence: "Ran it.", decision: "fix", fixed_in: hash(head) });
    }
  }
  return assert.fail(`never ended: ${trail.join(", ")}`);
}

test("a review of a change ends within its steps, whatever each pass finds", () => {
  const most = { all: 6, phase: 4, full: 2 };
  for (const [steps, limit] of Object.entries(most)) {
    // Every mix of no, one, and many important defects. The large budget shows that the steps end it, not the limit.
    for (let mix = 0; mix < 3 ** limit; mix += 1) {
      const counts = Array.from({ length: limit }, (_, n) => [0, 1, 4][Math.floor(mix / 3 ** n) % 3]);
      const { trail } = play(counts, { steps, max_passes: 50 });
      assert.ok(trail.length <= limit, `${steps} ${counts}: ${trail.join(", ")}`);
      // The first pass without an important defect is the last one, and none ends the review before that.
      const clean = counts.indexOf(0);
      if (clean >= 0 && clean < trail.length) assert.equal(trail.length, clean + 1, `${steps} ${counts}: ${trail.join(", ")}`);
    }
  }
});

test("the effort climbs with the findings, and a bad fix keeps its level", () => {
  assert.deepEqual(play([]).trail, ["review medium"]);
  assert.deepEqual(play([1, 1, 0]).trail, ["review medium", "review high", "fixes xhigh"]);
  assert.deepEqual(play([4, 4, 4, 4, 4]).trail, ["review medium", "review medium", "fixes medium", "fixes medium", "full medium", "fixes medium"]);
  assert.deepEqual(play([1, 1, 1, 1, 0]).trail, ["review medium", "review high", "fixes xhigh", "fixes xhigh", "full xhigh"]);
  assert.deepEqual(play([1, 0], { steps: "phase" }).trail, ["review medium", "review high"]);
  assert.deepEqual(play([4], { steps: "full" }).trail, ["full medium", "fixes medium"]);
});

test("minor and older defects are fixed, and lead to no other pass", () => {
  for (const steps of ["all", "phase", "full"]) {
    const { length } = play([25], { steps }, { severity: "minor" }).trail;
    assert.equal(length, 1, steps);
  }
  assert.equal(play([25], {}, { origin: "older" }).trail.length, 1);
  assert.match(play([25], {}, { severity: "minor" }).step.next, /it is healthy/);
  const { review, repo } = play([25], {}, { severity: "minor" });
  review.findings[0].fixed_in = null;
  assert.match(nextStep(review, repo).next, /^fix P1-1 now/, "each one still has to be fixed");
});

test("a record from before 0.8.0 that began at low goes on, and what an extra full read finds counts", () => {
  const pass = (id, kind, level, commit = 1) => ({ id, slice: "core", kind, level, commit: hash(commit), read: ["a.ts", "b.ts"] });
  const bar = { gate: { command: "npm test", passed_at: hash(2) } };
  const low = record({ passes: [pass("P1", "review", "low")] }, bar);
  assert.deepEqual(uncounted(validate(low), view(2)), []);
  assert.match(nextStep(low, view(2)).next, /review the change in 'core' at medium/);
  const found = { id: "F1", pass: "P3", file: "a.ts", severity: "important", origin: "change", summary: "Wrong.", check: "confirmed", evidence: "Ran it.", decision: "fix", fixed_in: hash(2) };
  const old = record({ passes: [pass("P1", "review", "low"), pass("P2", "review", "medium"), pass("P3", "full", "medium")], findings: [found] }, bar);
  assert.deepEqual(uncounted(validate(old), view(2, { 2: ["a.ts"] })), []);
  assert.match(nextStep(old, view(2, { 2: ["a.ts"] })).next, /check only the fixes in 'core' at high/);
});

test("last fixes that no pass has read are said, and the owner is asked", () => {
  const { step, review, repo } = play([1, 1, 1, 1, 1, 1]);
  assert.match(step.next, /no pass has read the last fixes in core/);
  assert.equal(step.may_stop, true);
  assert.match(gaps(review, repo).find((gap) => gap.kind === "unread").message, /found 1 important defect;/);
});

test("two bad fixes in a row lead to a redesign, not to a third look", () => {
  const { review, trail } = play([1, 1, 1, 1, 0]);
  assert.equal(review.redesigns.length, 1);
  assert.equal(trail.filter((pass) => pass.startsWith("fixes")).length, 2);
  const phase = play([1, 1, 1, 1], { steps: "phase", max_passes: 4 });
  assert.match(phase.step.next, /passes are used; more passes would start with a redesign/);
  const alone = { ...play([1, 1, 1, 1], { steps: "phase", by: "auto", max_passes: 4 }).review };
  assert.match(gaps(alone, view(5, { 2: ["a.ts"], 3: ["a.ts"], 4: ["a.ts"], 5: ["a.ts"] })).find((gap) => gap.kind === "design").message, /log it in choices/);
});

test("a phase settles without a full read, and says that one follows", () => {
  const { step, review, repo } = play([], { steps: "phase" });
  assert.match(step.next, /one full read of all phases comes after the last one/);
  assert.deepEqual(gaps(review, repo).map((gap) => gap.kind), ["stage"]);
  assert.match(report({ ...review, unfinished: ["The export."] }), /one phase of a change[\s\S]*- The export\./);
});

test("the owner can choose more passes after the last step, at a higher level too", () => {
  const { review, repo } = play([0]);
  review.closings.push({ after: "P1", commit: repo.head, on: "2026-01-16", decision: "more passes", words: "One more." });
  assert.match(nextStep(review, repo).next, /once more in 'core' at medium/);
  review.passes.push({ id: "P2", slice: "core", kind: "full", level: "high", commit: repo.head, read: ["a.ts", "b.ts"] });
  assert.deepEqual(uncounted(review, repo), []);
  assert.match(nextStep(review, repo).next, /healthy/);
});

test("a pass that was not the next step does not count", () => {
  const pass = (id, kind, level, more = {}) => ({ id, slice: "core", kind, level, commit: hash(1), read: ["a.ts", "b.ts"], ...more });
  const why = (passes, more = {}) => uncounted(validate(record({ passes, ...more })), view(3)).map(({ message }) => message);
  assert.deepEqual(why([pass("P1", "review", "high")]), ["the next step was review at medium"]);
  assert.deepEqual(why([pass("P1", "review", "low", { read: ["a.ts"] }), pass("P2", "review", "medium")]), ["the pass before it had not read b.ts"]);
  assert.deepEqual(why([pass("P1", "review", "low", { read: ["a.ts"] }), pass("P2", "review", "low", { commit: hash(2), read: ["b.ts"] }), pass("P3", "review", "medium", { commit: hash(2) })]), []);
  assert.deepEqual(why([pass("P1", "review", "low"), pass("P2", "review", "medium"), pass("P3", "full", "medium"), pass("P4", "full", "high")]), ["every step was done"]);
  assert.deepEqual(why([pass("P1", "review", "low", { commit: hash(9) })]), ["its commit is no longer in this repository"]);
  assert.deepEqual(why([pass("P1", "review", "low", { slice: "(seams)" })]), ["a review of a change has no pass over the points where slices meet"]);
  assert.deepEqual(why([pass("P1", "review", "medium"), pass("P2", "review", "medium", { commit: hash(2) })]), ["every step was done"], "no second review after a clean one");
  const finding = { id: "F1", pass: "P1", file: "a.ts", severity: "minor", origin: "change", summary: "Wrong.", check: "confirmed", evidence: "Ran it.", decision: "fix", fixed_in: hash(3) };
  assert.deepEqual(why([pass("P1", "review", "low"), pass("P2", "review", "medium", { commit: hash(2) })], { findings: [finding] }), ["F1 had to be fixed first"]);
  assert.match(gaps(record({ passes: [pass("P1", "review", "low", { read: ["a.ts"] })] }), view(1)).find((gap) => gap.kind === "pass").message, /was not read in full at low: b\.ts/);
});

test("code that no recorded fix explains needs a look, and one look settles it", () => {
  const { review } = play([]);
  const later = view(2, { 2: ["b.ts"] });
  review.bar.gate.passed_at = later.head;
  assert.match(nextStep(review, later).next, /check only the fixes in 'core' at medium.*has to read b\.ts/);
  review.passes.push({ id: "P2", slice: "core", kind: "fixes", level: "medium", commit: later.head, read: ["b.ts"] });
  assert.match(nextStep(review, later).next, /healthy/);
  const gone = view(3, { 3: ["b.ts"] }, { files: ["a.ts"] });
  assert.match(gaps(review, gone).find((gap) => gap.kind === "pass").message, /no longer holds b\.ts/);
});

test("the full read waits for every slice", () => {
  const pass = (id, slice, kind, level, path) => ({ id, slice, kind, level, commit: hash(1), read: [path] });
  // Two reviews of 'a' found important defects, and their fixes changed no file that is still there to check.
  const passes = [pass("P1", "a", "review", "medium", "a.ts"), { ...pass("P2", "a", "review", "high", "a.ts"), commit: hash(2) }];
  const findings = passes.map(({ id }, n) => ({ id: `F${n}`, pass: id, file: "gone.ts", severity: "important", origin: "change", summary: "Wrong.", check: "confirmed", evidence: "Ran it.", decision: "fix", fixed_in: hash(n + 2) }));
  const repo = view(3, { 2: ["gone.ts"], 3: ["gone.ts"] });
  const review = record({ passes, findings, slices: [{ name: "a", files: ["a.ts"] }, { name: "b", files: ["b.ts"] }] }, { max_passes: 12, gate: { command: "npm test", passed_at: hash(3) } });
  assert.match(nextStep(validate(review), repo).next, /review the change in 'b' at medium/);
  review.passes.push({ ...pass("P3", "b", "review", "medium", "b.ts"), commit: hash(3) });
  assert.match(nextStep(review, repo).next, /once more in 'a' at xhigh/);
});

test("an important fix that changes a finished slice is read by the next pass", () => {
  const pass = (id, slice, level, commit, read) => ({ id, slice, kind: "review", level, commit: hash(commit), read });
  const finding = { id: "F1", pass: "P2", file: "b.ts", severity: "important", origin: "change", summary: "Wrong.", check: "confirmed", evidence: "Ran it.", decision: "fix", fixed_in: hash(2) };
  const repo = view(2, { 2: ["a.ts", "b.ts"] });
  const review = (...more) => validate(record({ passes: [pass("P1", "a", "medium", 1, ["a.ts"]), pass("P2", "b", "medium", 1, ["b.ts"]), ...more], findings: [finding], slices: [{ name: "a", files: ["a.ts"] }, { name: "b", files: ["b.ts"] }] }, { max_passes: 12, gate: { command: "npm test", passed_at: hash(2) } }));
  assert.match(nextStep(review(), repo).next, /in 'b' at high.*has to read b\.ts, a\.ts$/);
  assert.match(nextStep(review(pass("P3", "b", "high", 2, ["b.ts"])), repo).next, /in 'b' at high.*has to read a\.ts$/);
  assert.match(nextStep(review(pass("P3", "b", "high", 2, ["a.ts", "b.ts"])), repo).next, /healthy/);
  assert.match(nextStep(review(pass("P3", "b", "high", 2, ["b.ts"]), pass("P4", "b", "high", 2, ["a.ts"])), repo).next, /healthy/);
});

test("only an older defect can be left on the list, and the owner's flag says which", () => {
  const listed = (finding, older) => gaps(validate(record({ passes: [{ id: "P1", slice: "core", level: "low", commit: hash(1), read: ["a.ts", "b.ts"] }], findings: [{ id: "F1", pass: "P1", file: "a.ts", severity: "minor", origin: "older", summary: "Wrong.", check: "confirmed", evidence: "Ran it.", decision: "list", ...finding }] }, { older })), view(1)).filter((gap) => gap.about === "F1").map((gap) => gap.kind);
  assert.deepEqual(listed({}, "important"), []);
  assert.deepEqual(listed({ severity: "important" }, "important"), ["fix"]);
  assert.deepEqual(listed({ severity: "important" }, "list"), []);
  assert.deepEqual(listed({}, "all"), ["fix"]);
  assert.deepEqual(listed({ origin: "change" }, "list"), ["fix"]);
  assert.deepEqual(listed({ origin: null, decision: "pending" }, "list"), ["check", "fix"]);
  const shown = report(record({ findings: [{ id: "F1", pass: "P1", file: "a.ts", severity: "minor", origin: "older", summary: "Wrong.", check: "confirmed", evidence: "Rare.", decision: "list" }], passes: [{ id: "P1", slice: "core", kind: "fixes", level: "low", commit: hash(1), read: [] }] }));
  assert.match(shown, /## Older, left for separate work \(1\)[\s\S]*\*\*Rated:\*\* minor\. It was there before the change\./);
  assert.match(shown, /low fixes \(P1/);
});

test("a record that mixes the two kinds of review is refused", () => {
  const wrong = (bar, more = {}) => () => validate(record(more, bar));
  assert.throws(wrong({ steps: "half" }), /bar\.steps is 'half'/);
  assert.throws(wrong({ older: "some" }), /bar\.older is 'some'/);
  assert.throws(wrong({}, { base: null }), /needs a base/);
  assert.throws(wrong({ stage: "building" }), /use 'phase' in bar\.steps/);
  assert.throws(wrong({ steps: null }, { passes: [{ id: "P1", slice: "core", kind: "full", level: "low", commit: hash(1), read: [] }] }), /kind of pass P1/);
});

test("init plans a review of a change from its base, in a real repository", () => {
  const own = join(work, "own");
  const root = join(work, "tree");
  const git = (folder, ...args) => execFileSync("git", ["-C", folder, "-c", "user.name=ana", "-c", "user.email=ana@example.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  execFileSync("git", ["init", "-q", "-b", "main", own]);
  git(own, "commit", "-q", "--allow-empty", "-m", "start");
  git(own, "worktree", "add", "-q", "-b", "change", root);
  writeFileSync(join(root, "a.ts"), "one tide\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "change");
  const run = (...args) => {
    const out = { stdout: "", stderr: "" };
    const code = main(args, { stdout: { isTTY: true, write: (text) => (out.stdout += text) }, stderr: { isTTY: true, write: (text) => (out.stderr += text) } });
    return { code, ...out };
  };
  const init = (name, ...args) => run("init", root, "--out", join(work, `${name}.json`), ...args);
  const bar = (name) => JSON.parse(readFileSync(join(work, `${name}.json`), "utf8")).bar;
  assert.equal(init("all", "--base", "main").code, 0);
  assert.deepEqual([bar("all").steps, bar("all").older, bar("all").max_passes], ["all", "important", 6]);
  assert.equal(init("phase", "--base", "main", "--steps", "phase", "--older", "list", "--auto", "--passes", "3").code, 0);
  assert.deepEqual([bar("phase").steps, bar("phase").older, bar("phase").max_passes, bar("phase").by], ["phase", "list", 3, "auto"]);
  assert.equal(init("whole").code, 0);
  assert.deepEqual([bar("whole").steps, bar("whole").max_passes], [undefined, null]);
  for (const [args, message] of [[["--steps", "phase"], /name where it began with --base/], [["--base", "main", "--steps", "half"], /unknown steps/], [["--base", "main", "--older", "some"], /--older/], [["--base", "main", "--stage", "building"], /--steps phase/]]) {
    const refused = init("no", ...args);
    assert.equal(refused.code, 2);
    assert.match(refused.stderr, message);
  }
  const path = join(work, "phase.json");
  const review = JSON.parse(readFileSync(path, "utf8"));
  const head = git(root, "rev-parse", "HEAD");
  Object.assign(review.bar, { agreed: "2026-01-15", gate: { command: "npm test", passed_at: head } });
  review.passes = ["low", "medium"].map((level) => ({ id: level, slice: "unsorted", kind: "review", level, commit: head, read: ["a.ts"] }));
  writeFileSync(path, JSON.stringify(review));
  assert.match(run("status", path, "--repo", root).stdout, /Settled at \w+: this phase is done[\s\S]*May stop: yes/);
});

test("coverage of a change asks only for the changed lines, and for the right file", () => {
  const own = join(work, "lines-own");
  const root = join(work, "lines");
  const git = (folder, ...args) => execFileSync("git", ["-C", folder, "-c", "user.name=ana", "-c", "user.email=ana@example.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const commit = (files) => {
    for (const [path, body] of Object.entries(files)) writeFileSync(join(root, path), body);
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "change");
    return git(root, "rev-parse", "HEAD");
  };
  execFileSync("git", ["init", "-q", "-b", "main", own]);
  git(own, "commit", "-q", "--allow-empty", "-m", "start");
  git(own, "worktree", "add", "-q", "-b", "change", root);
  const old = Array.from({ length: 200 }, (_, n) => `const tide${n} = ${n};`);
  const base = commit({ "old.ts": `${old.join("\n")}\n`, "less.ts": "const kept = 1;\nconst gone = 2;\n", "same.ts": "const start = 0;\n" });
  const first = commit({ "old.ts": `${[...old, "const added = moon();"].join("\n")}\n`, "less.ts": "const kept = 1;\n", "same.ts": "const start = 0;\nconst tide5 = 5;\n" });
  const second = commit({ "old.ts": `${[...old, "const added = moon();", "const fixed = sun();"].join("\n")}\n` });
  const files = ["old.ts", "less.ts", "same.ts"];
  const path = join(work, "lines.json");
  writeFileSync(path, JSON.stringify(record({ base, slices: [{ name: "core", files }] })));
  const cover = (shown, ...more) => {
    const log = join(work, "lines.log");
    writeFileSync(log, `${JSON.stringify({ message: { content: [{ type: "tool_result", tool_use_id: "t", content: shown }] } })}\n`);
    const out = { stdout: "", stderr: "" };
    const io = { stdout: { isTTY: false, write: (text) => (out.stdout += text) }, stderr: { isTTY: false, write: (text) => (out.stderr += text) } };
    const code = main(["coverage", path, "--repo", root, "--slice", "core", "--log", log, ...more], io);
    return { code, ...out, ...(code < 2 ? JSON.parse(out.stdout) : {}) };
  };
  const diff = (from, to, ...paths) => git(root, "diff", from, to, "--", ...paths);
  assert.deepEqual(cover(diff(base, first), "--commit", first).read, files);
  // One changed line of the long file is missing, and nothing shows the other two files.
  const none = cover(old.join("\n"), "--commit", first);
  assert.deepEqual([none.code, none.read, none.not_read.map((file) => file.path)], [1, [], files]);
  assert.deepEqual(cover(diff(base, first, "old.ts"), "--commit", first).read, ["old.ts"]);
  // After the fixes, only what they changed counts.
  const fixes = cover("+const fixed = sun();", "--commit", second, "--since", first);
  assert.deepEqual([fixes.code, fixes.read, fixes.not_read], [0, ["old.ts"], []]);
  assert.equal(cover("+const fixed = sun();", "--commit", second).code, 1);
  assert.match(cover("x").stderr, /needs --commit/);
  assert.match(cover("x", "--commit", first, "--since", second).stderr, /not in the history/);
  assert.match(cover("x", "--commit", first, "--since", "nowhere").stderr, /is not a commit/);
  const still = cover("x", "--commit", second, "--since", second);
  assert.deepEqual([still.code, still.read, still.not_read, still.not_changed], [1, [], [], files]);
  // A diff that was saved and then opened has line numbers before each plus.
  const saved = diff(base, first).split("\n").map((line, n) => `${n + 1}\t${line}`).join("\n");
  assert.deepEqual(cover(`${saved}\n${diff(base, first, "less.ts")}`, "--commit", first).read, files);
  // Attributes that hide a diff do not hide what had to be read.
  writeFileSync(join(own, ".git", "info", "attributes"), "*.ts binary\n");
  assert.ok(cover("+++ b/old.ts", "--commit", first).not_read.some((file) => file.path === "old.ts"));
});

const at = (id, kind, level, more = {}) => ({ id, slice: "core", kind, level, commit: hash(1), read: ["a.ts", "b.ts"], ...more });
const defect = (pass, fixed, more = {}) => ({ id: `F-${pass}`, pass, file: "a.ts", severity: "important", origin: "change", summary: "Wrong.", check: "confirmed", evidence: "Ran it.", decision: "fix", fixed_in: hash(fixed), ...more });
const chosen = (after) => ({ after, commit: hash(1), on: "2026-01-16", decision: "more passes", words: "One more." });

test("one more pass at the same level and commit is a pass of its own, and ends", () => {
  const passes = [at("P1", "review", "low"), at("P2", "review", "medium"), at("P3", "full", "medium"), at("P4", "full", "medium")];
  const review = validate(record({ passes, closings: [chosen("P3")] }, { max_passes: 9, gate: { command: "npm test", passed_at: hash(1) } }));
  assert.deepEqual(uncounted(review, view(1)), []);
  assert.match(nextStep(review, view(1)).next, /it is healthy/);
});

test("more passes are for every slice, whichever ran last", () => {
  const ran = (slice, path, first) => [["review", "low"], ["review", "medium"], ["full", "medium"]].map(([kind, level], n) => at(`P${first + n}`, kind, level, { slice, read: [path] }));
  const passes = [...ran("a", "a.ts", 1), ...ran("b", "b.ts", 4)];
  const review = record({ passes, slices: [{ name: "a", files: ["a.ts"] }, { name: "b", files: ["b.ts"] }], closings: [chosen("P6")] }, { max_passes: 20, gate: { command: "npm test", passed_at: hash(1) } });
  assert.deepEqual(gaps(validate(review), view(1)).map((gap) => [gap.about, gap.step]), [["a", "full"], ["b", "full"]]);
  passes.push(at("P7", "full", "medium", { slice: "a", read: ["a.ts"] }), at("P8", "full", "medium", { slice: "b", read: ["b.ts"] }));
  assert.deepEqual(gaps(validate(review), view(1)), []);
});

test("a look after the last step names the unread fixes too, and then settles", () => {
  const changed = { 2: ["a.ts"], 3: ["a.ts"], 4: ["b.ts"] };
  const passes = [at("P1", "review", "low"), at("P2", "review", "medium"), at("P3", "full", "medium"), at("P4", "fixes", "high", { commit: hash(2), read: ["a.ts"] })];
  const review = record({ passes, findings: [defect("P3", 2), defect("P4", 3, { origin: "fix" })] }, { max_passes: 9, gate: { command: "npm test", passed_at: hash(4) } });
  assert.deepEqual(gaps(validate(review), view(4, changed)).find((gap) => gap.kind === "pass").files.toSorted(), ["a.ts", "b.ts"]);
  passes.push(at("P5", "fixes", "high", { commit: hash(4) }));
  assert.deepEqual(gaps(validate(review), view(4, changed)), []);
});

test("a slice whose files are all gone asks for no review of nothing", () => {
  const passes = [at("P1", "review", "low", { read: ["a.ts"] })];
  const slices = [{ name: "core", files: ["a.ts"] }, { name: "rest", files: ["b.ts"] }];
  const left = (findings) => gaps(validate(record({ passes, slices, findings })), view(2, { 2: ["a.ts"] }, { files: ["b.ts"] })).filter((gap) => gap.about === "core" && gap.kind === "pass");
  assert.deepEqual(left([defect("P1", 2)]), []);
  assert.match(left([])[0].message, /no longer holds a\.ts/);
  passes.push(at("P2", "fixes", "low", { commit: hash(2), read: ["b.ts"] }));
  assert.deepEqual(left([]), []);
});

test("more passes chosen before a step had read everything still give a full read", () => {
  const passes = [at("P1", "review", "low"), at("P2", "review", "medium"), at("P3", "full", "medium", { read: ["a.ts"] }), at("P4", "full", "medium", { read: ["b.ts"] })];
  const review = record({ passes, closings: [chosen("P3")] }, { max_passes: 9, gate: { command: "npm test", passed_at: hash(1) } });
  const open = () => gaps(validate(review), view(1)).map((gap) => gap.step);
  assert.deepEqual(open(), ["full"]);
  passes.push(at("P5", "full", "medium"));
  assert.deepEqual([open(), uncounted(review, view(1))], [[], []]);
});

test("more passes chosen while steps are left change nothing about a second look", () => {
  const passes = [at("P1", "review", "low"), at("P2", "review", "low")];
  assert.deepEqual(uncounted(validate(record({ passes, closings: [chosen("P1")] })), view(1)), []);
});

test("fixes of an emptied slice are read once the slice that holds them is", () => {
  const passes = [at("P1", "review", "low", { read: ["a.ts"] })];
  const slices = [{ name: "core", files: ["a.ts"] }, { name: "rest", files: ["b.ts"] }];
  const repo = view(2, { 2: ["a.ts", "b.ts"] }, { files: ["b.ts"] });
  const review = record({ passes, slices, findings: [defect("P1", 2)] });
  const unread = () => gaps(validate(review), repo).filter((gap) => gap.about === "core" && gap.kind !== "record").map((gap) => gap.kind);
  assert.deepEqual(unread(), ["unread"]);
  passes.push(at("P2", "review", "low", { slice: "rest", commit: hash(2), read: ["b.ts"] }));
  assert.deepEqual(unread(), []);
});

test("a look at what used a deleted file names the unread fixes too", () => {
  const passes = [at("P1", "review", "low"), at("P2", "review", "medium"), at("P3", "full", "medium"), at("P4", "fixes", "high", { commit: hash(2), read: ["a.ts"] })];
  const review = record({ passes, findings: [defect("P3", 2), defect("P4", 3, { origin: "fix" })] }, { max_passes: 9 });
  const repo = view(4, { 2: ["a.ts"], 3: ["a.ts"], 4: ["b.ts"] }, { files: ["a.ts"] });
  assert.deepEqual(gaps(validate(review), repo).find((gap) => gap.kind === "pass").files, ["a.ts", "what used the deleted files"]);
});
