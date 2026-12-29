// The rules of a documentation review: what comes next, and what the record refuses.

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { parse } from "../skills/project-docs/scripts/lib/markdown.mjs";
import { fieldProblems } from "../skills/project-docs/scripts/lib/mif.mjs";
import { commit, git, page, put, repository, run } from "./docs-support.mjs";

const NEED = "see a first tide";

/** A review of three documents, with short ways to take each step. */
function review(t, { files = {}, rounds, base, before } = {}) {
  const { root, folder } = repository(t, { "README.md": "# tidepool\n\nSee [a](docs/a.md) and [b](docs/b.md).\n", "docs/a.md": page("# A\n\nAbout `src/tide.mjs`.\n"), "docs/b.md": page("# B\n"), "src/tide.mjs": "1\n", ...files });
  before?.(root);
  const record = join(folder, "review.json");
  const file = (name, value) => {
    const path = join(folder, name);
    writeFileSync(path, JSON.stringify(value));
    return path;
  };
  const readers = file("readers.json", [{ who: "a new user", needs: [NEED] }]);
  const started = run("init", root, "--out", record, "--readers", readers, ...(rounds ? ["--rounds", String(rounds)] : []), ...(base ? ["--base", base] : []));
  const command = (name, ...more) => run(name, record, "--repo", root, "--no-schema", ...more);
  const status = () => command("status").json;
  let edits = 0;
  const pass = (severities = [], more = {}) => {
    const step = status();
    const findings = severities.map((severity) => ({ file: step.files[0], severity, summary: "It is wrong.", evidence: "Ran it.", recommendation: "Correct it." }));
    return command("pass", "--results", file("pass.json", { level: step.level, read: step.files, fresh: true, needs: step.needs.map((need) => ({ need, met: true, where: "README.md" })), findings, ...more }));
  };
  const settle = (list) => command("settle", "--results", file("settle.json", list));
  const fix = () => {
    const open = status().findings;
    for (const path of new Set(open.map((finding) => finding.file))) put(root, { [path]: `${readFileSync(join(root, path), "utf8")}\nFixed ${(edits += 1)}.\n` });
    return settle(open.map(({ id }) => ({ id, state: "fixed", reason: "corrected it" })));
  };
  const close = (decision, ...more) => command("close", "--decision", decision, "--words", "fine by me", ...more);
  return { root, folder, record, readers, file, started, command, status, pass, settle, fix, close };
}

test("one clean round is healthy, and the owner closes", (t) => {
  const r = review(t);
  assert.equal(r.started.code, 0);
  assert.equal(r.started.json.rounds_allowed, 5);
  let step = r.status();
  assert.deepEqual([step.state, step.level, step.needs, step.may_stop], ["read", "medium", [NEED], false]);
  assert.deepEqual(step.files, ["README.md", "docs/a.md", "docs/b.md"]);
  r.pass();
  step = r.status();
  assert.deepEqual([step.state, step.healthy, step.may_stop, step.rounds], ["ready", true, true, 1]);
  assert.equal(r.command("status").code, 0);
  assert.equal(r.close("go ahead").json.state, "closed");
});

test("minor findings lead to no other round, however many, but each has to be fixed", (t) => {
  const r = review(t);
  r.pass(Array(25).fill("minor"));
  assert.deepEqual([r.status().state, r.status().may_stop, r.status().open], ["fix", false, 25]);
  r.fix();
  assert.deepEqual([r.status().state, r.status().healthy, r.status().rounds], ["ready", true, 1]);
});

test("a record from before 0.8.0 that began at low still needs medium", (t) => {
  const r = review(t);
  r.pass();
  const record = JSON.parse(readFileSync(r.record, "utf8"));
  record.passes[0].level = "low";
  writeFileSync(r.record, JSON.stringify(record));
  assert.deepEqual([r.status().state, r.status().level], ["read", "medium"]);
  r.pass();
  assert.equal(r.status().healthy, true);
});

test("what a round found decides the level of the next", (t) => {
  const r = review(t, { rounds: 9 });
  const important = (count) => Array(count).fill("important");
  const seen = [];
  for (const found of [important(3), important(2), ["minor", "minor", "minor", "minor"]]) {
    seen.push(r.status().level);
    r.pass(found);
    assert.equal(r.status().state, "fix");
    r.fix();
  }
  assert.deepEqual(seen, ["medium", "medium", "high"]);
  assert.equal(r.status().healthy, true, "minor findings never add a round");
});

test("one important defect at medium leads to high, which repeats until it finds none", (t) => {
  const r = review(t, { rounds: 9 });
  const levels = [];
  for (const found of [["important"], ["important"], []]) {
    levels.push(r.status().level);
    r.pass(found);
    if (found.length > 0) r.fix();
  }
  assert.deepEqual(levels, ["medium", "high", "high"]);
  assert.equal(r.status().healthy, true);
});

test("a rejected finding, or one that the owner accepts, does not add a round", (t) => {
  const r = review(t);
  r.pass(["important", "important"]);
  r.settle([{ id: "F1", state: "rejected", reason: "the code agrees with the page" }, { id: "F2", state: "ask", reason: "which one is right?" }]);
  assert.equal(r.status().state, "read", "a question does not hold up the reading");
  r.settle([{ id: "F2", state: "accepted", reason: "leave it" }]);
  assert.equal(r.status().healthy, true);
  assert.equal(r.settle([{ id: "F2", state: "rejected", reason: "again" }]).code, 3);
});

test("a review ends when its rounds are used, and does not claim health", (t) => {
  const r = review(t, { rounds: 1 });
  r.pass(["important"]);
  assert.equal(r.close("go ahead").code, 3, "not while a finding is open");
  r.fix();
  const step = r.status();
  assert.deepEqual([step.state, step.healthy, step.not_read_since_change], ["ready", false, []]);
  assert.equal(r.close("more rounds", "--rounds", "2").json.state, "read");
  assert.deepEqual([r.status().level, r.status().rounds_allowed], ["high", 3]);
  r.pass();
  assert.equal(r.close("go ahead").json.healthy, true);
});

test("the owner can ask for one more round of healthy documents, or hold", (t) => {
  const r = review(t);
  r.pass();
  assert.equal(r.close("hold").json.state, "held");
  r.close("more rounds", "--rounds", "1");
  assert.deepEqual([r.status().state, r.status().level], ["read", "high"]);
});

test("a document that changed for no recorded reason is read again, and so is one whose code changed", (t) => {
  const r = review(t);
  r.pass();
  r.close("go ahead");
  put(r.root, { "src/tide.mjs": "2\n" });
  assert.deepEqual([r.status().state, r.status().files], ["read", ["docs/a.md"]], "the closed review opens again");
  r.pass();
  assert.equal(r.status().healthy, true);
  put(r.root, { "docs/b.md": page("# B, changed\n") });
  assert.deepEqual([r.status().level, r.status().files], ["medium", ["docs/b.md"]]);
});

test("nothing is read while a script still finds a fact to correct", (t) => {
  const r = review(t, { files: { "docs/c.md": "# C\n\n[x](gone.md)\n" } });
  assert.equal(r.started.json.required, 2);
  assert.equal(r.status().state, "scan");
  put(r.root, { "docs/c.md": page("# C\n") });
  assert.equal(r.status().state, "read");
  r.pass(["important"]);
  put(r.root, { "README.md": "# tidepool\n\n[broken](gone.md)\n" });
  assert.match(r.settle([{ id: "F1", state: "fixed", reason: "done" }]).error.detail, /scan still finds 1/);
});

test("a fix has to change something, in the file it names", (t) => {
  const r = review(t);
  r.pass(["important"]);
  assert.match(r.settle([{ id: "F1", state: "fixed", reason: "done" }]).error.detail, /is as it was/);
  put(r.root, { "docs/b.md": page("# B, better\n") });
  assert.equal(r.settle([{ id: "F1", state: "fixed", reason: "done", changed_in: ["docs/b.md"] }]).code, 0);
});

test("a round may take several passes, and a need must be answered before it ends", (t) => {
  const r = review(t);
  const all = r.status().files;
  r.pass([], { read: all.slice(0, 1), needs: [] });
  assert.deepEqual([r.status().level, r.status().files, r.status().rounds], ["medium", all.slice(1), 1]);
  assert.match(r.pass([], { needs: [] }).error.detail, /whether a reader can do this: 'see a first tide'/);
  assert.match(r.pass([], { needs: [{ need: NEED, met: false, where: "README.md" }] }).error.detail, /needs an important finding/);
  const finding = { file: "docs/start.md", severity: "important", summary: "No first page.", evidence: "Looked.", recommendation: "Write it.", need: NEED };
  assert.equal(r.pass([], { needs: [{ need: NEED, met: false, where: "README.md" }], findings: [finding] }).code, 0);
  assert.equal(r.settle([{ id: "F1", state: "fixed", reason: "wrote it" }]).code, 3, "the page is not there");
  put(r.root, { "docs/start.md": page("# Start\n") });
  r.settle([{ id: "F1", state: "fixed", reason: "wrote it" }]);
  assert.ok(r.status().files.includes("docs/start.md"), "a new page joins the scope");
  assert.match(r.command("report").out, /No, then fixed and not tried again/);
});

test("much to read is split into passes", (t) => {
  const text = `${"word ".repeat(9)}end.\n\n`.repeat(1500);
  const r = review(t, { files: { "docs/c.md": page(text), "docs/d.md": page(text) } });
  assert.deepEqual(r.status().files, ["README.md", "docs/a.md", "docs/b.md", "docs/c.md"]);
  assert.match(r.status().next, /1 more follow/);
});

test("a review of new work covers what the work affects, and follows it", (t) => {
  const r = review(t, { base: "main", before: (root) => {
    git(root, "switch", "-qc", "feature");
    put(root, { "src/tide.mjs": "2\n" });
  } });
  assert.equal(r.started.json.rounds_allowed, 3);
  assert.deepEqual(r.status().files, ["docs/a.md"]);
  r.pass();
  assert.equal(r.status().healthy, true);
  commit(r.root);
  assert.equal(r.status().healthy, true, "a commit of the same work changes nothing");
  put(r.root, { "docs/b.md": page("# B, now changed\n") });
  assert.deepEqual(r.status().files, ["docs/b.md"]);
});

test("the report is a MIF document in plain words", (t) => {
  const r = review(t, { rounds: 2 });
  assert.match(r.command("report").out, /The review is not finished\.[\s\S]*Not tried/);
  r.pass(["important", "minor"]);
  r.settle([{ id: "F2", state: "rejected", reason: "it is right" }]);
  assert.match(r.command("report").out, /## To fix/);
  r.fix();
  r.pass([], { fresh: false });
  assert.match(r.command("report").out, /The documents are healthy\. The owner has not closed/);
  r.close("go ahead");
  const { out } = r.command("report");
  assert.deepEqual(fieldProblems(parse(out).front), []);
  assert.match(out, /The owner closed the review, and the documents were healthy\./);
  assert.match(out, /\| a new user \| see a first tide \| Yes \| README\.md \|/);
  assert.match(out, /\| 2 \| high \| 3 \| 0 \| No \|/);
  assert.match(out, /"fine by me"/);
  assert.match(r.command("status", "--format", "pretty").out, /may stop here/);
});

test("a review that could not run, or a record that would be committed, is refused", (t) => {
  const r = review(t);
  const init = (...more) => run("init", r.root, "--readers", r.readers, ...more);
  assert.match(init("--out", r.record).error.detail, /exists/);
  assert.match(init("--out", join(r.root, "r.json")).error.detail, /would be committed/);
  assert.match(init("--out", join(r.folder, "no/r.json")).error.detail, /does not exist/);
  assert.match(init("--out", join(r.folder, "x.json"), "--base", "HEAD").error.detail, /no document is affected/);
  assert.match(init("--out", join(r.folder, "x.json"), "--path", "src").error.detail, /no document to review/);
  put(r.root, { ".gitignore": "*.json\n" });
  assert.equal(init("--out", join(r.root, "r.json"), "--path", "docs", "--format", "pretty").code, 0);
  for (const [readers, words] of [[[], /at least one/], [[{ who: "", needs: ["x"] }], /needs 'who'/], [[{ who: "a", needs: [] }], /needs 'needs'/], [[{ who: "a", needs: ["x"], age: 1 }], /unknown field 'age'/], [["a"], /must be an object/], [[{ who: "a", needs: ["x", "x"] }], /same need/]]) {
    assert.match(run("init", r.root, "--out", join(r.folder, "y.json"), "--readers", r.file("bad.json", readers)).error.detail, words);
  }
});

test("a mistake in the results is named, and nothing is saved", (t) => {
  const r = review(t);
  const before = readFileSync(r.record, "utf8");
  const good = { file: "README.md", severity: "minor", summary: "s", evidence: "e", recommendation: "r" };
  for (const [more, words] of [
    [{ level: "high" }, /next pass is at 'medium'/], [{ fresh: "yes" }, /'fresh'/], [{ read: [] }, /'read'/], [{ read: ["src/tide.mjs"] }, /not asked for/], [{ findings: null }, /'findings'/], [{ extra: 1 }, /unknown field/],
    [{ findings: [{ ...good, severity: "huge" }] }, /severity 'huge'/], [{ findings: [{ ...good, evidence: "" }] }, /needs 'evidence'/], [{ findings: [{ ...good, line: 0 }] }, /line '0'/], [{ findings: [{ ...good, need: "fly" }] }, /no reader has/],
    [{ needs: {} }, /must be a list/], [{ needs: [{ need: "fly", met: true, where: "x" }] }, /not one that a reader has/], [{ needs: [{ need: NEED, met: 1, where: "x" }] }, /needs 'met'/],
  ]) assert.match(r.pass([], more).error.detail, words);
  assert.equal(readFileSync(r.record, "utf8"), before);

  r.pass(["minor"]);
  assert.match(r.command("pass", "--results", r.file("p.json", { level: "low", read: ["README.md"], fresh: true, findings: [] })).error.detail, /no pass is due/);
  for (const [list, words] of [[[], /must hold a list/], [[{ id: "F9", state: "fixed", reason: "x" }], /no finding 'F9'/], [[{ id: "F1", state: "gone", reason: "x" }], /state 'gone'/], [[{ id: "F1", state: "rejected" }], /needs 'reason'/], [[{ id: "F1", state: "fixed", reason: "x", changed_in: [] }], /list of files/]]) assert.match(r.settle(list).error.detail, words);
  assert.match(r.command("close", "--decision", "hold", "--words", " ").error.detail, /--words is empty/);

  for (const [record, words] of [["{", /not valid JSON/], ["{}", /version 1/], ['{"version":1}', /needs 'readers'/], [JSON.stringify({ ...JSON.parse(before), rounds_allowed: 0 }), /rounds_allowed/]]) {
    writeFileSync(r.record, record);
    assert.match(r.command("status").error.detail, words);
  }
});

test("a review whose documents are all gone can be closed", (t) => {
  const r = review(t);
  put(r.root, { "README.md": null, "docs/a.md": null, "docs/b.md": null });
  assert.equal(r.status().state, "ready");
  assert.equal(r.close("go ahead").json.state, "closed");
  assert.equal(r.command("status").code, 0);
  assert.match(r.command("report").out, /No document is left to review\./);
});

test("a hold hides nothing: the review goes on where it was", (t) => {
  const r = review(t);
  assert.match(r.close("resume").error.detail, /not on hold/);
  r.pass(["important"]);
  r.fix();
  assert.equal(r.close("hold").json.state, "held");
  assert.match(r.close("go ahead").error.detail, /not ready to close: read these/);
  assert.deepEqual([r.close("resume").json.state, r.status().level], ["read", "high"]);
  r.pass();
  r.close("hold");
  assert.equal(r.close("go ahead").json.healthy, true, "a healthy review stays healthy");
  assert.match(r.command("report").out, /the documents were healthy/);
});

test("a finding about code is fixed only when that code changed", (t) => {
  const r = review(t, { files: { "src/other.mjs": "1\n", "src/far.mjs": "1\n" } });
  const about = { severity: "minor", summary: "s", evidence: "e", recommendation: "r" };
  r.pass([], { findings: [{ ...about, file: "src/other.mjs" }, { ...about, file: "README.md" }] });
  assert.match(r.settle([{ id: "F1", state: "fixed", reason: "x" }]).error.detail, /is as it was/);
  assert.match(r.settle([{ id: "F2", state: "fixed", reason: "x", changed_in: ["src/far.mjs"] }]).error.detail, /nothing shows whether 'src\/far\.mjs' changed/);
  put(r.root, { "src/other.mjs": "2\n" });
  assert.equal(r.settle([{ id: "F1", state: "fixed", reason: "x" }]).code, 0);
});

test("a recorded fix may name another file without another round", (t) => {
  const r = review(t);
  r.pass(["minor"], { findings: [{ file: "docs/b.md", severity: "minor", summary: "s", evidence: "e", recommendation: "r" }] });
  put(r.root, { "docs/b.md": page("# B\n\nSee `src/tide.mjs`.\n") });
  r.settle([{ id: "F1", state: "fixed", reason: "named the file" }]);
  assert.equal(r.status().healthy, true);
});

test("a bar or a new line in an answer does not break the report's table", (t) => {
  const r = review(t);
  r.pass([], { needs: [{ need: NEED, met: true, where: "docs/a.md, `pretty|json`\nand more" }] });
  assert.match(r.command("report").out, /\| Yes \| docs\/a\.md, `pretty\\\|json` and more \|/);
});

test("the pages most at risk are read first, with the reason", (t) => {
  const r = review(t, { before: (root) => {
    put(root, { "src/tide.mjs": "2\n" });
    git(root, "commit", "-qam", "feat: another tide");
  } });
  const step = r.status();
  assert.equal(step.files[0], "docs/a.md");
  assert.match(step.why["docs/a.md"], /1 commit changed what it describes/);
  assert.match(r.command("status", "--format", "pretty").out, /docs\/a\.md: 1 commit changed/);
});

test("code that a fix newly names, or that is deleted, brings the page back", (t) => {
  for (const change of [{ "src/new.mjs": "2\n" }, { "src/tide.mjs": null }]) {
    const r = review(t, { files: { "src/new.mjs": "1\n" } });
      r.pass([], { findings: [{ file: "docs/a.md", severity: "minor", summary: "s", evidence: "e", recommendation: "r" }] });
    put(r.root, { "docs/a.md": page("# A\n\nAbout `src/tide.mjs` and `src/new.mjs`.\n") });
    r.settle([{ id: "F1", state: "fixed", reason: "named it" }]);
    assert.equal(r.status().healthy, true);
    put(r.root, change);
    assert.notEqual(r.status().healthy, true, JSON.stringify(change));
  }
});

test("a page is not read again because another file defines the same name", (t) => {
  const r = review(t, { files: { "docs/c.md": page("# C\n\n`readTide`\n"), "src/one.mjs": "function readTide() {}\n" } });
  r.pass();
  r.close("go ahead");
  put(r.root, { "src/two.mjs": "function readTide() {}\n", "src/three.mjs": "function readTide() {}\n" });
  assert.equal(r.status().state, "closed");
});

test("a closed review stays closed after a hold and a resume", (t) => {
  const r = review(t);
  r.pass();
  r.close("go ahead");
  r.close("hold");
  assert.equal(r.close("resume").json.state, "closed");
});

test("a file that cannot be read as text does not count as changed", (t) => {
  const r = review(t, { files: { "src/data.bin": "a\0b", "docs/c.md": page("# C\n\n`src/data.bin`\n") } });
  r.pass(["minor"]);
  assert.match(r.settle([{ id: "F1", state: "fixed", reason: "x", changed_in: ["src/data.bin"] }]).error.detail, /is as it was/);
});

test("the report of a review is saved, and only its own earlier report is replaced", (t) => {
  const r = review(t);
  const out = join(r.folder, "report.md");
  assert.equal(r.command("report", "--out", out).json.report, out);
  r.pass();
  assert.equal(r.command("report", "--out", out).code, 0);
  assert.match(readFileSync(out, "utf8"), /Rounds: 1 of 5/);
  writeFileSync(out, "mine\n");
  assert.match(r.command("report", "--out", out).error.detail, /exists; name another file/);
  assert.equal(readFileSync(out, "utf8"), "mine\n");
});

test("a question to the owner lets the other rounds go on, and holds up only the end", (t) => {
  const r = review(t);
  r.pass(["important"]);
  r.settle([{ id: "F1", state: "ask", reason: "is this feature still planned?" }]);
  assert.equal(r.status().state, "read");
  for (let round = 0; round < 6 && r.status().state === "read"; round += 1) assert.equal(r.pass().code, 0);
  const step = r.status();
  assert.deepEqual([step.state, step.may_stop], ["ask", true]);
  assert.equal(r.close("go ahead").code, 3, "not while the question is open");
  assert.equal(r.command("report").code, 0, "the report can be saved while the owner is away");
  r.settle([{ id: "F1", state: "rejected", reason: "it is planned" }]);
  assert.equal(r.status().healthy, true);
});

test("a question at the end does not hide that documents changed since they were read", (t) => {
  const r = review(t, { rounds: 1 });
  r.pass(["important"]);
  r.settle([{ id: "F1", state: "ask", reason: "is it planned?" }]);
  put(r.root, { "docs/b.md": page("# B, changed\n") });
  const step = r.status();
  assert.deepEqual([step.state, step.healthy, step.not_read_since_change], ["ask", false, ["docs/b.md"]]);
  assert.match(step.next, /rounds are used, so tell them also which documents changed/);
  assert.match(r.command("status", "--format", "pretty").out, /changed since it was last read: docs\/b\.md/);
});
