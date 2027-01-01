// The report file of an audit, and what the command refuses.

import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { frontMatter } from "../skills/project-docs/scripts/lib/markdown.mjs";
import { fieldProblems } from "../skills/project-docs/scripts/lib/mif.mjs";
import { git, page, repository, run } from "./docs-support.mjs";

const NEED = "see a first tide";
const finding = { file: "docs/a.md", line: 3, severity: "important", summary: "The default is wrong.", evidence: "It prints 24", recommendation: "Write 24", checked: "confirmed", check: "Ran it" };
const good = {
  readers: [{ who: "a new user", needs: [NEED] }], read: [{ by: "separate agent", documents: ["README.md", "docs/a.md"] }],
  needs: [{ need: NEED, met: false, where: "README.md" }], findings: [finding, { ...finding, line: undefined, severity: "minor", checked: "no", check: "It is only wording" }], questions: ["Which one is right?"], not_checked: ["Windows"],
};

function audited(t, change = {}, ...more) {
  const { root, folder } = repository(t, { "README.md": "# tidepool\n\n[a](docs/a.md) [b](docs/b.md) [gone](docs/gone.md)\n", "docs/a.md": page("# A\n"), "docs/b.md": page("# B\n") });
  const results = join(folder, "results.json");
  writeFileSync(results, JSON.stringify({ ...good, ...change }));
  const report = join(folder, "audit.md");
  const go = (out = report) => run("audit", root, "--out", out, "--results", results, "--no-schema", ...more);
  return { root, folder, report, go, result: go() };
}

test("an audit leaves a report that says who read, what was checked, and what nobody read", (t) => {
  const { root, report, result } = audited(t);
  assert.equal(result.code, 0, result.err);
  assert.deepEqual([result.json.report, result.json.unread, result.json.separate_readers, result.json.not_confirmed], [report, ["docs/b.md"], 1, 1]);
  const text = readFileSync(report, "utf8");
  assert.deepEqual(fieldProblems(frontMatter(text).fields ?? frontMatter(text)), []);
  assert.doesNotMatch(text, /undefined|null|NaN/);
  for (const part of [/readers can do 0 of the 1 thing that they need\. The readers' work gave 1 important finding and 1 minor finding\. The script found 1 wrong fact, such as a broken link, and 0 wrong or missing MIF fields\./, /\| 1 \| The default is wrong\. \| `docs\/a\.md` \|/, /A separate agent: 2 documents/, /Nobody read 1 document: `docs\/b\.md`/, /Checked again: Confirmed\. Ran it/, /Checked again: Not checked\. It is only wording/, /`link-target` \| 1 \|/, /1\. Which one is right\?/, /- Windows/, /\| a new user \| see a first tide \| No \| README\.md \|/]) assert.match(text, part);
  assert.equal(git(root, "status", "--porcelain"), "", "the project is as it was");
});

test("reading in the same session is reported as that", (t) => {
  const { report, result } = audited(t, { read: [{ by: "same session", documents: ["README.md", "docs/a.md", "docs/b.md"] }], findings: [], questions: undefined, not_checked: undefined }, "--path", ".");
  assert.equal(result.json.separate_readers, 0);
  assert.match(readFileSync(report, "utf8"), /The assistant that wrote this report: 3 documents[\s\S]*Every document was read/);
});

test("results that leave out who read, or whether a finding was checked, make no report", (t) => {
  const cases = [
    [{ read: [] }, /who read which documents/], [{ read: "me" }, /'read', a list/], [{ read: [{ by: "an expert", documents: ["README.md"] }] }, /whichever is true/],
    [{ read: [{ by: "separate agent", documents: [] }] }, /read no document/], [{ read: [{ by: "separate agent", documents: ["docs/none.md"] }] }, /not a file of this project/],
    [{ findings: [{ ...finding, checked: undefined }] }, /use confirmed, partly, or no/], [{ findings: [{ ...finding, check: "" }] }, /how you checked it yourself/],
    [{ findings: [{ ...finding, severity: "high" }] }, /use important or minor/], [{ findings: [{ ...finding, need: "fly" }] }, /no reader has/],
    [{ needs: [] }, /must say whether a reader can do this/], [{ needs: [{ need: "fly", met: true, where: "x" }] }, /is not one that a reader has/], [{ needs: [{ need: NEED, met: "yes", where: "x" }] }, /needs 'met'/],
    [{ not_checked: [1] }, /hold sentences/],
  ];
  for (const [change, message] of cases) {
    const { report, result } = audited(t, change);
    assert.equal(result.code, 4, JSON.stringify(change));
    assert.match(result.error.detail, message);
    assert.equal(existsSync(report), false);
  }
});

test("a report is never written into the project, or over another file", (t) => {
  const { root, report, go } = audited(t);
  assert.match(go().error.detail, /exists; name another file/);
  assert.match(go(join(root, "audit.md")).error.detail, /would be committed/);
  assert.match(readFileSync(report, "utf8"), /^---\nid: /);
});

test("a file that is not a document can be read too, and the report bears the project's own name", (t) => {
  const { result } = audited(t, { read: [{ by: "separate agent", documents: ["README.md", "docs/a.md", "docs/b.md", ".github/template.md"] }] });
  assert.equal(result.code, 4, "a file that does not exist is refused");
  const { root: other, folder } = repository(t, { "README.md": "# tidepool\n", ".github/template.md": "# What changed\n" });
  git(other, "remote", "add", "origin", "https://github.com/example/tidepool.git");
  const results = join(folder, "r.json");
  writeFileSync(results, JSON.stringify({ ...good, read: [{ by: "separate agent", documents: ["README.md", ".github/template.md"] }], findings: [] }));
  const again = run("audit", other, "--out", join(folder, "o.md"), "--results", results, "--no-schema");
  assert.equal(again.code, 0, again.err);
  assert.deepEqual([again.json.documents, again.json.read, again.json.other_files_read], [1, 1, 1]);
  const text = readFileSync(join(folder, "o.md"), "utf8");
  assert.match(text, /^# Documentation audit of example\/tidepool$/m);
  assert.match(text, /Also read in full: 1 other file: `\.github\/template\.md`/);
  assert.doesNotMatch(text, /in short/);
});

test("a folder, a file with 'id: null', and a need answered twice are refused", (t) => {
  const { folder, go, report } = audited(t);
  assert.match(go(folder).error.detail, /is a folder; name a file in it/);
  writeFileSync(join(folder, "mine.md"), "---\nid: null\n---\n");
  assert.match(go(join(folder, "mine.md")).error.detail, /exists; name another file/);
  assert.ok(existsSync(report));
  assert.match(audited(t, { needs: [good.needs[0], { ...good.needs[0], met: true }] }).result.error.detail, /answers this twice/);
});

test("a remote that is a folder on this computer gives no name to the project", (t) => {
  const { root, folder } = audited(t);
  git(root, "remote", "add", "origin", "/srv/ana/work/origin.git");
  const out = join(folder, "again.md");
  assert.equal(run("audit", root, "--out", out, "--results", join(folder, "results.json"), "--no-schema").code, 0);
  assert.match(readFileSync(out, "utf8"), /^# Documentation audit of tidepool$/m);
  for (const [index, remote] of ["host:ana/pools.git", "git@example.invalid:ana/pools.git", "https://example.invalid/ana/pools"].entries()) {
    git(root, "remote", "set-url", "origin", remote);
    const named = join(folder, `named${index}.md`);
    assert.equal(run("audit", root, "--out", named, "--results", join(folder, "results.json"), "--no-schema").code, 0);
    assert.match(readFileSync(named, "utf8"), /^# Documentation audit of ana\/pools$/m, remote);
  }
});
