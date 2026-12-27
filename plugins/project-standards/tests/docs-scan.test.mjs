// The checks and the conversion of the project-docs skill.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { CHECKS } from "../skills/project-docs/scripts/lib/checks.mjs";
import { HELP } from "../skills/project-docs/scripts/lib/cli.mjs";
import { parse, sentencesOf } from "../skills/project-docs/scripts/lib/markdown.mjs";
import { kindOfCommit, rank } from "../skills/project-docs/scripts/lib/history.mjs";
import { fieldProblems, idFromSlug } from "../skills/project-docs/scripts/lib/mif.mjs";
import { frontMatter } from "../skills/project-docs/scripts/lib/markdown.mjs";
import { kindOf } from "../skills/project-docs/scripts/lib/repo.mjs";
import { commit, git, page, put, repository, run } from "./docs-support.mjs";

const skill = fileURLToPath(new URL("../skills/project-docs/", import.meta.url));
const scan = (root, ...more) => run("scan", root, "--no-schema", "--advice", ...more);
const of = (result, check) => [...result.json.required, ...result.json.advice].filter((finding) => finding.check === check).map(({ path, line, message }) => `${path}:${line} ${message}`);

test("the reference lists every check with its level, and no other", () => {
  const rows = [...readFileSync(join(skill, "references/checks.md"), "utf8").matchAll(/^\| `([a-z-]+)` \| (required|advice) \|/gm)];
  assert.deepEqual(rows.map((row) => `${row[1]} ${row[2]}`).sort(), CHECKS.map((check) => `${check.id} ${check.level}`).sort());
});

test("the skill needs nothing that only one assistant has", () => {
  for (const name of ["SKILL.md", "references/writing.md", "references/review.md", "references/record.md", "references/checks.md", "references/plain-language.md"]) {
    assert.doesNotMatch(readFileSync(join(skill, name), "utf8"), /CLAUDE_PLUGIN_ROOT|\bClaude\b|\/code-review|subagent_type|AskUserQuestion|disable-model-invocation/, name);
  }
});

test("the script runs by itself, and explains itself", () => {
  const said = execFileSync(process.execPath, [join(skill, "scripts/docs.mjs"), "--help"], { encoding: "utf8" });
  assert.equal(said, HELP);
});

test("a sound set of documents has nothing required", (t) => {
  const { root } = repository(t, {
    "README.md": "# tidepool\n\nSee [the documents](docs/README.md#pages), and run `just check`.\n",
    justfile: "check: lint\n    true\nlint:\n    true\n",
    "docs/README.md": page("# Documents\n\n## Pages\n\n- [Add a tide](how-to/add-a-tide.md)\n"),
    "docs/how-to/add-a-tide.md": page("# Add a tide\n\nOpen `src/tide.mjs`.\n", "relationships:\n  - type: relates-to\n    target: /README.md\n", "procedural"),
    "src/tide.mjs": "export const tide = 1;\n",
  });
  const result = scan(root);
  assert.deepEqual(result.json.required, []);
  assert.equal(result.code, 0);
  assert.equal(result.json.documents, 3);
});

test("links, headings, commands, and unfinished text are checked", (t) => {
  const { root } = repository(t, {
    "README.md": "# tidepool\n\n[gone](docs/gone.md) [part](docs/a.md#nowhere) [good](docs/a.md#two-words) [route](docs/A/) [web](https://example.org) [site](/docs/a/)\n\n```bash\n$ npm run build && npm run nothing\n```\n\nTODO: say more.\n",
    "package.json": '{ "scripts": { "build": "x" } }',
    "docs/a.md": page("# A\n\n### Two words\n\nText.\n"),
  });
  const result = scan(root);
  assert.equal(result.code, 1);
  assert.deepEqual(of(result, "link-target"), ["README.md:3 the link to 'docs/gone.md' opens nothing"]);
  assert.deepEqual(of(result, "link-anchor"), ["README.md:3 'docs/a.md#nowhere' names a heading that does not exist"]);
  assert.deepEqual(of(result, "command-missing"), ["README.md:6 'npm run nothing' is not defined in this repository"]);
  assert.deepEqual(of(result, "placeholder"), ['README.md:9 unfinished text: "TODO"']);
  assert.equal(of(result, "heading-order").length, 1);
  assert.deepEqual(result.json.not_checked, { external_links: 1, site_links: 1 });
});

test("a path is certainly wrong only when Git shows that it was removed", (t) => {
  const { root } = repository(t, { "src/old.mjs": "1\n", "src/new.mjs": "1\n", "README.md": "# t\n\n`src/old.mjs`, `src/never.mjs`, `src/X.Y.Z/a`, and `other/thing.mjs`.\n" });
  commit(root, { "src/old.mjs": null });
  const result = scan(root);
  assert.deepEqual(of(result, "path-removed"), ["README.md:3 'src/old.mjs' was removed from the repository"]);
  assert.deepEqual(of(result, "path-unknown"), ["README.md:3 'src/never.mjs' is not in the repository"]);
});

test("the MIF fields, ids, relationships, and review period of a page are checked", (t) => {
  const good = page("# A\n");
  const { root } = repository(t, {
    "README.md": "# t\n",
    "docs/a.md": good,
    "docs/same.md": good,
    "docs/bare.md": "# Bare\n",
    "docs/wrong.md": "---\nid: my-page\ntype: how-to\ncreated: soon\n---\n# W\n",
    "docs/none.md": "---\ntitle: None\n---\n# N\n",
    "docs/links.md": page("# L\n", "relationships:\n  - type: relates-to\n    target: urn:mif:7b3c1e90-5a2f-4c8d-9e10-000000000000\n  - target: /nowhere.md\n  - target: https://example.org\n"),
    "docs/reference/old.md": page("# O\n", "diataxis_type: how-to\ntemporal:\n  recordedAt: '2024-01-01T00:00:00Z'\n  ttl: P1Y\n"),
    "docs/adr/ADR-001-one.md": "---\ntype: adr\n---\n# One\n",
  });
  const result = scan(root);
  assert.deepEqual(of(result, "mif-fields"), [
    "docs/bare.md:1 there is no MIF front matter",
    "docs/none.md:1 id is missing", "docs/none.md:1 type is missing", "docs/none.md:1 created is missing",
    "docs/wrong.md:1 id 'my-page' is not a UUID", "docs/wrong.md:1 type 'how-to' is not semantic, episodic, procedural", "docs/wrong.md:1 created 'soon' is not a date, or a full date and time",
  ]);
  assert.equal(of(result, "mif-duplicate-id").length, 2);
  assert.equal(of(result, "mif-relationship").length, 2);
  assert.deepEqual(of(result, "review-overdue"), ["docs/reference/old.md:1 its own review period ended on 2025-01-01"]);
  assert.equal(of(result, "mode-mismatch").length, 1);
  assert.equal(of(result, "orphan-page").length, 7);
});

test("text that is hard to read is advice, never required", (t) => {
  const long = `${Array.from({ length: 31 }, (_, index) => `word${index}`).join(" ")}.`;
  const same = Array.from({ length: 26 }, (_, index) => `same${index}`).join(" ");
  const { root } = repository(t, {
    "README.md": `# t\n\n${long}\n\nUtilize the QXZ in order to win. Click [here](docs/a.md).\n\n${same}\n\nThe Quick Yard Zone (QYZ) helps. A QYZ is fine, and an API too.\n`,
    "docs/a.md": page(`# A\n\n${same}\n\n${`Short ${"short ".repeat(9)}end. `.repeat(13)}\n\n${"many words here.\n\n".repeat(160)}`),
    "CHANGELOG.md": `# Changelog\n\n${long}\n`,
  });
  const result = scan(root);
  assert.equal(result.code, 0);
  assert.equal(of(result, "long-sentence").length, 1);
  assert.deepEqual(of(result, "wordy-phrase"), ['README.md:5 write "use" for "Utilize"', 'README.md:5 write "to" for "in order to"']);
  assert.deepEqual(of(result, "unexplained-acronym"), ['README.md:5 "QXZ" is not spelled out']);
  assert.equal(of(result, "vague-link").length, 1);
  assert.equal(of(result, "long-paragraph").length, 1);
  assert.equal(of(result, "long-section").length, 1);
  assert.deepEqual(of(result, "duplicate-text"), ["README.md:7 the same paragraph is in docs/a.md:9"]);
});

test("new work is followed to pages that it did not touch", (t) => {
  const { root } = repository(t, {
    "README.md": "# tidepool\n\nNothing about it.\n",
    "CHANGELOG.md": "# Changelog\n",
    "docs/reference/flags.md": page("# Flags\n\nUse `--max-depth N`, and `--colour`.\n"),
    "docs/explanation/parts.md": page("# Parts\n\n`readTide` lives in `src/tide.mjs`.\n"),
    "docs/explanation/other.md": page("# Other\n\nUnrelated: run, config, check.\n"),
    "docs/adr/ADR-001-x.md": "---\ntype: adr\n---\n# X\n\n`--max-depth`\n",
    "src/tide.mjs": 'const HELP = `\n  --max-depth N   how deep\n`;\nexport function readTide() {\n  return 1;\n}\nexport function run() {}\n',
    "src/inner.mjs": "export const a = 1;\n",
  });
  git(root, "switch", "-qc", "feature");
  commit(root, { "src/tide.mjs": 'const HELP = `\n  --max-reach N   how far\n`;\nexport function readTide() {\n  return process.env.TIDE_HOME;\n}\nexport function run() { return 2; }\n' });
  put(root, { "src/inner.mjs": "export const a = 2;\n", "docs/how-to/new.md": page("# New\n") });
  const result = scan(root, "--base", "main");
  assert.deepEqual(result.json.change.affected.map((entry) => entry.path), ["docs/reference/flags.md", "docs/explanation/parts.md", "docs/how-to/new.md"], "the page with a wrong fact comes first");
  assert.match(result.json.change.affected[1].because.join(), /names src\/tide\.mjs.*names readTide/);
  assert.deepEqual(result.json.change.affected[2].because, ["it is new"]);
  assert.deepEqual(result.json.change.noted, [{ doc: "docs/reference/flags.md", lines: [9], name: "--max-depth", path: "src/tide.mjs" }]);
  assert.match(scan(root, "--base", "main", "--format", "pretty").out, /Names that are gone from the code \(1\)[^\n]*\n  docs\/reference\/flags\.md:9: --max-depth/);
  assert.deepEqual(of(result, "name-undocumented").map((line) => line.split("'")[1]).sort(), ["--max-reach", "TIDE_HOME"]);
  assert.equal(of(result, "changelog-unchanged").length, 1);
  assert.deepEqual(result.json.change.unmentioned, ["src/inner.mjs"]);
});

test("a renamed file is followed, and a flag kept under another spelling is not called removed", (t) => {
  const { root } = repository(t, {
    "docs/a.md": page("# A\n\nSee `src/before.mjs`, and `--dry-run`.\n"),
    "src/before.mjs": `${"const same = 1;\n".repeat(20)}/*\n  --dry-run   try it\n*/\n`,
  });
  git(root, "mv", "src/before.mjs", "src/after.mjs");
  commit(root, { "src/after.mjs": `${"const same = 1;\n".repeat(20)}export const dry_run = true;\n` });
  const result = scan(root, "--base", "HEAD~1");
  assert.match(result.json.change.affected[0].because[0], /names src\/before\.mjs, which was renamed/);
  assert.equal(of(result, "path-removed").length, 1);
  assert.equal(of(result, "name-removed").length, 0);
});

test("a flag of one word is gone when only prose still has the word", (t) => {
  const { root } = repository(t, { "docs/a.md": page("# A\n\nUse `--hours` or `--depth`.\n"), "src/t.mjs": "/*\n  --hours N   how many hours\n  --depth N   how deep\n*/\n" });
  commit(root, { "src/t.mjs": "// prints hours\nconst options = { depth: 1 };\n" });
  assert.deepEqual(of(scan(root, "--base", "HEAD~1"), "name-noted").map((line) => line.split("'")[1]), ["--hours"]);
});

test("a user's Git settings do not change what a change is", (t) => {
  const { root } = repository(t, { "docs/a.md": page("# A\n\n`readTide`\n"), "src/t.mjs": "export function readTide() {}\n" });
  commit(root, { "src/t.mjs": "export function readTide() { return 1; }\n" });
  git(root, "config", "diff.noprefix", "true");
  git(root, "config", "diff.mnemonicPrefix", "true");
  assert.equal(scan(root, "--base", "HEAD~1").json.change.affected.length, 1);
});

test("an accepted exception is listed with its reason, and a bad one is an error", (t) => {
  const entry = { check: "link-target", path: "README.md", text: "gone.md", reason: "it is an example" };
  const { root } = repository(t, { "README.md": "# t\n\n[x](gone.md)\n", ".config/project-docs/exceptions.json": JSON.stringify([entry]) });
  const result = scan(root);
  assert.equal(result.code, 0);
  assert.deepEqual(result.json.excepted, [{ check: "link-target", path: "README.md", reason: "it is an example" }]);
  for (const text of ["{", "{}", JSON.stringify([{ ...entry, check: "no" }]), JSON.stringify([{ ...entry, reason: "" }])]) {
    put(root, { ".config/project-docs/exceptions.json": text });
    assert.equal(scan(root).code, 4);
  }
});

test("convert plans first, writes when told, and leaves nothing to do the second time", (t) => {
  const { root } = repository(t, {
    "README.md": "# t\n",
    "docs/how-to/add.md": "# Add `a` tide\n\nText.\n",
    "docs/reference/list.md": "---\r\nid: tide-list\r\ntitle: List\r\ntype: semantic\r\ncreated: 2026-01-01\r\n---\r\n# List\r\n",
    "docs/links.md": page("# L\n", "relationships:\n  - target: urn:mif:tide-list\n"),
    "docs/notes.md": "# Notes\n",
    "docs/adr/ADR-001-x.md": "# X\n",
  });
  const plan = run("convert", root);
  assert.equal(plan.code, 1);
  assert.deepEqual(plan.json.changes.map((change) => change.path), ["docs/how-to/add.md", "docs/links.md", "docs/notes.md", "docs/reference/list.md"]);
  assert.deepEqual(plan.json.undecided, [{ path: "docs/notes.md", field: "type", reason: "neither its folder nor diataxis_type settles it" }]);
  assert.equal(git(root, "status", "--porcelain"), "");

  run("convert", root, "--write");
  const added = readFileSync(join(root, "docs/how-to/add.md"), "utf8");
  assert.match(added, /^---\nid: [0-9a-f-]{36}\ntype: procedural\ncreated: '\d{4}-.*'\ntitle: "Add a tide"\n---\n\n# Add `a` tide\n\nText\.\n$/);
  assert.equal(readFileSync(join(root, "docs/reference/list.md"), "utf8"), `---\r\nid: ${idFromSlug("tide-list")}\r\ntitle: List\r\ntype: semantic\r\ncreated: 2026-01-01\r\n---\r\n# List\r\n`);
  assert.match(readFileSync(join(root, "docs/links.md"), "utf8"), new RegExp(`urn:mif:${idFromSlug("tide-list")}`));
  assert.equal(run("convert", root, "--write").json.changes.length, 0);
  assert.deepEqual(of(scan(root), "mif-fields"), ["docs/notes.md:1 type is missing"]);
});

test("an older id becomes the one that MIF's own migration gives", () => {
  // Worked out with Python: uuid5(uuid5(NAMESPACE_URL, "https://mif-spec.dev"), "how-to-add-a-plugin-to-catalog")
  assert.equal(idFromSlug("how-to-add-a-plugin-to-catalog"), "e75af46e-8b3e-5bad-b9dd-12bd6522687a");
});

test("the full schema is checked where mif-cli is installed", (t) => {
  const { root, folder } = repository(t, { "docs/a.md": page("# A\n"), "docs/b.md": page("# B\n"), "docs/c.md": page("# C\n") });
  const bin = join(folder, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "mif-cli"), '#!/bin/sh\n[ "$1" = "--version" ] && echo "mif-cli 9.9.9" && exit 0\ncase "$4" in\n*a.md) echo \'{"detail":"namespace is wrong"}\' >&2; exit 2;;\n*b.md) echo "plain words" >&2; exit 2;;\nesac\n');
  chmodSync(join(bin, "mif-cli"), 0o755);
  const before = process.env.PATH;
  t.after(() => (process.env.PATH = before));
  process.env.PATH = `${bin}${delimiter}${before}`;
  const result = run("scan", root, "--advice");
  assert.equal(result.json.mif_schema, "mif-cli 9.9.9");
  assert.deepEqual(of(result, "mif-schema"), ["docs/a.md:1 namespace is wrong", "docs/b.md:1 plain words"]);
});

test("each file has the kind that decides its checks", () => {
  const kinds = { "README.md": "root", "AGENTS.md": "agent", "CHANGELOG.md": "history", "docs/a.mdx": "page", "src/content/docs/x.md": "page", "docs/adr/ADR-001-x.md": "decision", "docs/specs/x/design.md": "plan", "crates/a/README.md": "root", "crates/a/notes.md": null, "docs/a.txt": null, "tests/README.md": null, ".github/docs/a.md": null };
  for (const [path, kind] of Object.entries(kinds)) assert.equal(kindOf(path), kind, path);
});

test("Markdown is read as a reader sees it", () => {
  const doc = parse("# A\n\n<!-- [no](x.md) -->\n<!--\n[no](y.md)\n-->\n\n~~~\n[no](z.md)\n~~~\n\nOne `[no](q.md)` two.\nThree. Four [yes](<a b.md>)!\n\n[ref]: r.md\n\n## Same\n## Same\n## Own {#mine}\n<a id=\"spot\"></a>\n| t | [cell](c.md) |\n");
  assert.deepEqual(doc.links.map((link) => link.target), ["a b.md", "r.md", "c.md"]);
  assert.deepEqual([...doc.anchors], ["a", "same", "same-1", "mine", "spot"]);
  assert.deepEqual(sentencesOf(doc.blocks[0]).map(({ text, line }) => `${line} ${text}`), ["12 One CODE two.", "13 Three.", "13 Four yes!"]);
});

test("output is short unless asked, and people get text", (t) => {
  const { root } = repository(t, { "README.md": "# t\n\nUtilize [x](gone.md).\n", "src/a.mjs": "1\n", ".config/project-docs/exceptions.json": "[]" });
  commit(root, { "src/a.mjs": "2\n", "README.md": "# t\n\nUtilize [x](gone.md)!\n" });
  const short = run("scan", root, "--no-schema");
  assert.deepEqual(short.json.advice, { total: 1, by_check: { "wordy-phrase": 1 }, by_document: { "README.md": 1 } });
  assert.match(run("scan", root, "--no-schema", "--base", "HEAD~1", "--format", "pretty").out, /README\.md: it changed\n\nChanged files that no document names \(1\)\n {2}src\/a\.mjs\n\nLook here first\n {2}README\.md: the script found 1 place to check\n\nRequired \(1\)[\s\S]*Advice \(1\); add --advice/);
  assert.match(run("scan", root, "--no-schema", "--advice", "--format", "pretty").out, /Advice \(1\)\n {2}README\.md:3/);
  assert.equal(run("scan", root, "--no-schema", "--only", "wordy-phrase").code, 0);
  assert.match(run("convert", root, "--format", "pretty").out, /0 documents to change/);
  assert.equal(run("scan", root, "--no-schema", "--path", "README.md").json.documents, 1);
});

test("a wrong command says what to do instead", (t) => {
  const { root, folder } = repository(t, { "README.md": "# t\n" });
  symlinkSync(join(root, "README.md"), join(root, "LINK.md"));
  assert.equal(scan(root).json.documents, 1);
  for (const [args, code, words] of [
    [["walk"], 2, /unknown command 'walk'/], [[], 2, /unknown command/], [["scan", root, "two"], 2, /unexpected argument/], [["scan", root, "--write"], 2, /no option/], [["scan", root, "--path"], 2, /needs a value/],
    [["scan", root, "--base", "a", "--base", "b"], 2, /given twice/], [["status"], 2, /needs a record/], [["init", root], 2, /needs --out/], [["init", root, "--out", "x", "--readers", "y", "--rounds", "0"], 2, /whole number/],
    [["scan", root, "--format", "xml"], 2, /unknown format/], [["scan", root, "--only", "no"], 2, /unknown check/], [["close", "r", "--repo", root, "--decision", "maybe", "--words", "x"], 2, /unknown decision/],
    [["close", "r", "--repo", root, "--decision", "more rounds", "--words", "x"], 2, /needs --rounds/],
    [["scan", join(folder, "none")], 4, /does not exist/], [["scan", folder], 4, /Git failed/], [["scan", root, "--base", "nowhere"], 4, /Git failed/], [["scan", root, "--path", "nowhere"], 4, /holds no file/], [["status", join(folder, "none"), "--repo", root], 4, /cannot be read/],
  ]) {
    const result = run(...args);
    assert.equal(result.code, code, args.join(" "));
    assert.match(result.error.detail, words);
    assert.equal(result.error.exit_code, code);
  }
  assert.match(run("walk", "--format", "pretty").err, /^Error: .*\n {2}Fix: /);
  assert.equal(run("--help").code, 0);
});

test("history puts the page whose code moved on before the page that was cared for", (t) => {
  const { root } = repository(t, {
    "README.md": "# t\n\nNo code here.\n",
    "docs/a-fresh.md": page("# Fresh\n\nSee `src/fresh.mjs`.\n"),
    "docs/b-stale.md": page("# Stale\n\n`readTide` gives a tide.\n"),
    "src/fresh.mjs": "export const a = 1;\n", "src/stale.mjs": "export function readTide() {}\n", "src/quiet.mjs": "export const q = 0;\n",
  });
  const say = (subject, files) => {
    put(root, files);
    git(root, "add", "-A");
    git(root, "commit", "-qm", subject);
  };
  say("feat!: tides in metres", { "src/stale.mjs": "export function readTide() { return 1; }\n", "src/fresh.mjs": "export const a = 2;\n" });
  say("fix: a wrong tide", { "src/stale.mjs": "export function readTide() { return 2; }\n" });
  say("docs: fresh again", { "docs/a-fresh.md": page("# Fresh\n\nNow see `src/fresh.mjs`.\n") });
  say("style: every file", { "docs/b-stale.md": page("# Stale\n\n`readTide` gives a tide!\n"), "src/fresh.mjs": "export const a = 2 ;\n" });
  for (const number of [1, 2, 3]) say(`feat: quiet ${number}`, { "src/quiet.mjs": `export const q = ${number};\n` });
  const { focus } = scan(root).json;
  assert.deepEqual(focus.first.map(({ path, score }) => [path, score]), [["docs/b-stale.md", 7]]);
  assert.match(focus.first[0].why[0], /^2 commits changed what it describes since its last edit on \d{4}-\d\d-\d\d, with 1 breaking change, 1 fix: src\/stale\.mjs$/);
  assert.deepEqual(focus.not_ranked, ["README.md"]);
  assert.deepEqual(focus.busy_undescribed, [{ path: "src/quiet.mjs", commits: 4 }]);
  assert.equal(focus.shallow, false);
  assert.match(scan(root, "--format", "pretty").out, /Code that changes often and that no document describes\n {2}src\/quiet\.mjs: 4 commits/);
});

test("a commit's subject says how much it matters to readers", () => {
  const kinds = { "feat(x)!: a": "breaking", "BREAKING: a": "breaking", "feat: a": "feature", "fix(x): a": "fix", "chore(deps): a": "upkeep", "docs: a": "upkeep", "Say more": "other", "Build the export command": "other", "Test for empty input": "other", "ci(x): a": "upkeep" };
  for (const [subject, kind] of Object.entries(kinds)) assert.equal(kindOfCommit(subject), kind, subject);
});

test("a shallow copy says that its history is short", (t) => {
  const { root, folder } = repository(t, { "README.md": "# t\n" });
  commit(root, { "README.md": "# t2\n" });
  execFileSync("git", ["clone", "-q", "--depth", "1", `file://${root}`, join(folder, "copy")], { stdio: "ignore" });
  const result = run("scan", join(folder, "copy"), "--format", "pretty");
  assert.match(result.out, /1 commits read, from a shallow copy/);
});

test("a page that leads to a deleted or renamed page is affected", (t) => {
  const { root } = repository(t, {
    "README.md": "# t\n\n[go](docs/gone.md)\n", "docs/route.md": page("# R\n\n[go](../moved/)\n"), "docs/rel.md": page("# L\n", "relationships:\n  - target: /gone.md\n"), "docs/other.md": page("# O\n"),
    "docs/gone.md": page("# Gone\n"), "docs/moved.md": page(`# Moved\n\n${"Same text here.\n".repeat(20)}`),
  });
  git(root, "mv", "docs/moved.md", "docs/new.md");
  commit(root, { "docs/gone.md": null });
  const result = scan(root, "--base", "HEAD~1");
  assert.deepEqual(result.json.change.affected.map((entry) => entry.path).sort(), ["README.md", "docs/new.md", "docs/rel.md", "docs/route.md"]);
  assert.equal(of(result, "link-target").length, 2);
});

test("correct links, commands, and headings are not called wrong", (t) => {
  const { root } = repository(t, {
    "README.md": ["# t", "", "[^1]: See the notes.", "", "[a](docs/a.md#scan-repo) [b](docs/a.md#under-lined) [c](docs/a.md#second) [d](docs/a.md#after-the-example) [e](docs/a.md#caf%C3%A9) [f](docs/a.md#top) [g](CLAUDE.md) [h](linked/x.txt) [i](docs/a.md#init)", "", "```npm ci``` installs it, and [gone](no.md).", "", "`just build`, `just mod::x`, `make PREFIX=/usr install`, `make test-unit`, `make PREFIX=/usr`, `just nothing`, `make nothing`", ""].join("\n"),
    "docs/a.md": page("# A\n\n## `scan <repo>`\n\nUnder *lined*\n===\n\nSecond\n---\n\nA comment starts with `<!--` here.\n\n## After the example\n\n## Café\n\n## __init__\n\n- item\n---\n"),
    justfile: 'set shell := ["bash"]\nmode := "a:b"\nbuild target="debug" *rest: lint\n    true\nlint:\n    true\n',
    Makefile: "install: all\n\ttrue\nall:\n\ttrue\ntest-%:\n\ttrue\n",
    "AGENTS.md": "# Rules\n", "real/x.txt": "x\n",
  });
  symlinkSync("AGENTS.md", join(root, "CLAUDE.md"));
  symlinkSync("real", join(root, "linked"));
  commit(root);
  const result = scan(root);
  assert.deepEqual(result.json.required.map((finding) => finding.message), ["the link to 'no.md' opens nothing", "'just nothing' is not defined in this repository", "'make nothing' is not defined in this repository"]);
});

test("a relationship may leave out the ending, or name a part", (t) => {
  const { root } = repository(t, { "docs/how-to/x.md": page("# X\n"), "docs/a.md": page("# A\n", "relationships:\n  - target: /how-to/x\n  - target: /how-to/x.md#part\n  - target: how-to/x.md#part\n  - target: /how-to/y\n") });
  assert.equal(of(scan(root), "mif-relationship").length, 1);
});

test("the basic fields are held to what the MIF schema accepts", () => {
  const id = "7b3c1e90-5a2f-4c8d-9e10-2f6a4b8c1d11";
  const problems = (one, created) => fieldProblems({ present: true, keys: new Map([["id", one], ["type", "semantic"], ["created", created]]) }).length;
  // Each compared with mif-cli 0.20.0.
  for (const good of ["2026-01-15", "2026-01-15T10:00:00Z", "2026-01-15 10:00:00Z", "2026-01-15T10:00:00.5+02:00"]) assert.equal(problems(id, good), 0, good);
  for (const bad of ["2026-01-15 10:00", "2026-01-15T10:00:00", "2026-01-15T10:00Z"]) assert.equal(problems(id, bad), 1, bad);
  assert.equal(problems(`urn:mif:${id}`, "2026-01-15"), 1);
});

test("convert keeps the body as it is, whatever its line endings", (t) => {
  const id = "7b3c1e90-5a2f-4c8d-9e10-2f6a4b8c1d99";
  const { root } = repository(t, {
    "docs/reference/mixed.md": `---\nid: urn:mif:${id}\ncreated: 2026-01-01\ntitle: M\n---\n# M\nid: not this\r\nend\n`,
    "docs/reference/empty.md": "---\n---\n# E\n\n---\n\nend\n",
  });
  run("convert", root, "--write");
  assert.equal(readFileSync(join(root, "docs/reference/mixed.md"), "utf8"), `---\ntype: semantic\nid: ${id}\ncreated: 2026-01-01\ntitle: M\n---\n# M\nid: not this\r\nend\n`);
  const empty = readFileSync(join(root, "docs/reference/empty.md"), "utf8");
  assert.match(empty, /^---\nid: .*\ntype: semantic\ncreated: .*\ntitle: "E"\n---\n# E\n\n---\n\nend\n$/);
  assert.equal(frontMatter(empty).keys.size, 4);
});

test("a project with no commit yet can be checked and converted", (t) => {
  const { folder } = repository(t, { "README.md": "# t\n" });
  const root = join(folder, "new");
  put(root, { "docs/how-to/a.md": "# A\n\n`docs/none.md`\n" });
  git(dirname(root), "init", "-q", root);
  assert.equal(run("convert", root, "--write").code, 0);
  assert.equal(scan(root).code, 0);
});

test("a word that the whole project uses, or a missing MIF field, puts no page first", (t) => {
  const pages = Object.fromEntries([1, 2, 3, 4, 5, 6].map((number) => [`docs/p${number}.md`, "# P\n\n`conceptType`, and `readTide" + number + "`\n"]));
  const { root } = repository(t, { ...pages, "src/a.mjs": "const conceptType = 1;\nconst readTide3 = 1;\n" });
  commit(root, { "src/a.mjs": "const conceptType = 2;\nconst readTide3 = 2;\n" });
  assert.deepEqual(scan(root).json.focus.first.map(({ path, score }) => [path, score]), [["docs/p3.md", 1]]);
});

test("a decision record is not called out of date because the code moved on", (t) => {
  const { root } = repository(t, { "docs/adr/ADR-001-a.md": "---\ntype: adr\n---\n# A\n\n`src/a.mjs`\n", "src/a.mjs": "1\n" });
  commit(root, { "src/a.mjs": "2\n" });
  const { focus } = scan(root).json;
  assert.deepEqual([focus.first, focus.not_ranked], [[], []]);
});

test("a page that no commit in reach has edited is ranked, and one edited just now is not", (t) => {
  const { root } = repository(t, { "docs/a.md": page("# A\n\n`src/a.mjs`\n"), "docs/b.md": page("# B\n\n`src/a.mjs`\n"), "src/a.mjs": "1\n" });
  commit(root, { "src/a.mjs": "2\n" });
  put(root, { "docs/b.md": page("# B\n\nNow `src/a.mjs`.\n") });
  assert.deepEqual(scan(root).json.focus.first.map((entry) => entry.path), ["docs/a.md"]);
  const commits = [{ files: new Set(["src/a.mjs"]) }];
  const repo = { hasCommits: () => true, uncommitted: () => new Set(), committed: () => null, known: new Set(["src/a.mjs"]), git: (name) => (name === "log" ? "\x012026-01-01\x02feat: a\x02src/a.mjs\0" : "false") };
  assert.match(rank(repo, ["docs/a.md"], new Map([["docs/a.md", [...commits[0].files]]]), new Map(), () => true).first[0].why[0], /^1 commit changed what it describes among the last 1, and none of those edited it, with 1 feature/);
});

test("busy code that only an old record names is still not described", (t) => {
  const { root } = repository(t, { "CHANGELOG.md": "# C\n\n`src/a.mjs`\n", "src/a.mjs": "0\n" });
  for (const number of [1, 2, 3]) commit(root, { "src/a.mjs": `${number}\n` });
  assert.deepEqual(scan(root).json.focus.busy_undescribed.map((entry) => entry.path), ["src/a.mjs"]);
});

test("a symbolic link given as the path is refused, not passed with nothing checked", (t) => {
  const { root } = repository(t, { "docs/a.md": page("# A\n") });
  symlinkSync("docs", join(root, "linked"));
  commit(root);
  assert.match(scan(root, "--path", "linked").error.detail, /holds no file/);
});

test("only pages that really lead to a removed page are affected", (t) => {
  const { root } = repository(t, {
    "README.md": "# Old\n", "docs/README.md": page("# D\n"), "docs/start.md": page("# S\n\n[home](/index.md) and `docs/README.md`\n"),
    "docs/deep/er/rel.md": page("# R\n", "relationships:\n  - target: ../../x.md\n"), "docs/x.md": page("# X\n"), "src/a.mjs": "1\n",
  });
  commit(root, { "README.md": null, "docs/x.md": null, "src/a.mjs": "2\n" });
  assert.deepEqual(scan(root, "--base", "HEAD~1").json.change.affected.map((entry) => entry.path), ["docs/deep/er/rel.md"]);
});

test("a rule after a quote is no heading, and #l10n is no line number", (t) => {
  assert.equal(parse("> quote\n---\n").headings.length, 0);
  const { root } = repository(t, { "README.md": "# t\n\n[a](docs/a.md#l10n-setup) [b](docs/a.md#L10)\n", "docs/a.md": page("# A\n") });
  assert.equal(of(scan(root), "link-anchor").length, 1);
});

test("a removed page is found behind a link from the root, or a full address of this project", (t) => {
  const { root } = repository(t, {
    "docs/index.md": page("# I\n"), "docs/old.md": page("# O\n"), "docs/deep/README.md": page("# D\n"),
    "docs/a.md": page("# A\n\n[home](/index.md)\n"), "docs/b.md": page("# B\n\n[old](https://github.com/ana/tidepool/blob/main/docs/old.md)\n"),
    "docs/c.md": page("# C\n\n[theirs](https://github.com/other/thing/blob/main/docs/old.md)\n"), "docs/d.md": page("# D\n\n[readme](/README.md)\n"),
  });
  git(root, "remote", "add", "origin", "https://github.com/ana/tidepool.git");
  commit(root, { "docs/index.md": null, "docs/old.md": null, "docs/deep/README.md": null });
  assert.deepEqual(scan(root, "--base", "HEAD~1").json.change.affected.map((entry) => entry.path), ["docs/a.md", "docs/b.md"]);
});

test("adding front matter does not make a stale page look cared for", (t) => {
  const { root } = repository(t, { "docs/how-to/a.md": "# A\n\n`src/a.mjs`\n", "src/a.mjs": "1\n" });
  commit(root, { "src/a.mjs": "2\n" });
  run("convert", root, "--write");
  assert.deepEqual(scan(root).json.focus.first.map((entry) => entry.path), ["docs/how-to/a.md"]);
});

test("a full address counts only when it is this project's, in the ways that hosts write it", (t) => {
  const link = (address) => page(`# P\n\n[old](https://${address})\n`);
  const { root } = repository(t, {
    "docs/old.md": page("# O\n"),
    "docs/case.md": link("github.com/Ana/Tidepool/blob/main/docs/old.md"), "docs/branch.md": link("github.com/ana/tidepool/blob/release/1.0/docs/old.md"),
    "docs/gitlab.md": link("gitlab.com/ana/tidepool/-/blob/main/docs/old.md"), "docs/joana.md": link("github.com/joana/tidepool/blob/main/docs/old.md"),
    "docs/folder.md": link("github.com/ana/tidepool/blob/main/other/docs/old.md"),
  });
  git(root, "remote", "add", "origin", "https://github.com/ana/tidepool.git");
  commit(root, { "docs/old.md": null });
  assert.deepEqual(scan(root, "--base", "HEAD~1").json.change.affected.map((entry) => entry.path).sort(), ["docs/branch.md", "docs/case.md", "docs/gitlab.md"]);
});

test("a page that names a file by its new case does not lead to the old one", (t) => {
  const { root } = repository(t, { "docs/Setup.md": page("# S\n"), "docs/a.md": page("# A\n\nSee `docs/setup.md`.\n") });
  git(root, "mv", "docs/Setup.md", "docs/x.md");
  git(root, "mv", "docs/x.md", "docs/setup.md");
  commit(root);
  assert.doesNotMatch(JSON.stringify(scan(root, "--base", "HEAD~1").json.change.affected), /docs\/a\.md/);
});

test("other line endings with new front matter do not make a stale page look cared for", (t) => {
  const { root } = repository(t, { "docs/a.md": "# A\n\n`src/a.mjs`\n", "src/a.mjs": "1\n" });
  commit(root, { "src/a.mjs": "2\n" });
  put(root, { "docs/a.md": page("# A\n\n`src/a.mjs`\n").replaceAll("\n", "\r\n") });
  assert.deepEqual(scan(root).json.focus.first.map((entry) => entry.path), ["docs/a.md"]);
});

test("a removed flag in a sentence is for a person to judge, and in a command to copy it is wrong", (t) => {
  const note = "If you used `--max-depth`, change it. The program ignores `--max-depth`.\n";
  const { root } = repository(t, { "docs/a.md": page("# A\n"), "docs/b.md": page("# B\n"), "src/a.mjs": "const HELP = `\n  --max-depth N   how deep\n`;\n" });
  commit(root, { "src/a.mjs": "const HELP = `\n  --reach N   how far\n`;\n", "docs/a.md": page(`# A\n\n${note}`), "docs/b.md": page(`# B\n\n${note}\n\`\`\`bash\nnode a.mjs --max-depth 3\n\`\`\`\n`) });
  const result = scan(root, "--base", "HEAD~1");
  assert.deepEqual(of(result, "name-noted").map((line) => line.split(":")[0]), ["docs/a.md"]);
  assert.deepEqual(of(result, "name-removed").map((line) => line.split(" ")[0]), ["docs/b.md:12"]);
});

test("only what a reader would run counts as a command, and every other place is listed", (t) => {
  const text = "# A\n\n`--max-depth` was removed.\n\n```bash\n# --max-depth was removed\nnode a.mjs --reach 3\n```\n\n```console\n$ node a.mjs \\\n  --reach 3\nwarning: --max-depth is gone\n```\n\nPass `--max-depth` to set the depth.\n";
  const { root } = repository(t, { "docs/a.md": page("# A\n"), "docs/b.md": page("# B\n"), "docs/c.md": page("# C\n"), "src/a.mjs": "const HELP = `\n  --max-depth N   how deep\n`;\n" });
  commit(root, { "src/a.mjs": "const HELP = `\n  --reach N   how far\n`;\n", "docs/a.md": page(text), "docs/b.md": page("# B\n\n```console\n$ node a.mjs \\\n  --max-depth 3\n0: 1.2 m\n```\n"), "docs/c.md": page("# C\n\n```console\n$ cat x |\n> node a.mjs --max-depth 3\n```\n") });
  const result = scan(root, "--base", "HEAD~1");
  assert.deepEqual(result.json.change.noted.map(({ doc, lines }) => [doc, lines]), [["docs/a.md", [9, 12, 19, 22]]]);
  assert.match(of(result, "name-noted")[0], /^docs\/a\.md:9 .*on lines 9, 12, 19, 22: correct each place/);
  assert.deepEqual(of(result, "name-removed").map((line) => line.split(" ")[0]), ["docs/b.md:11", "docs/c.md:11"]);
  assert.deepEqual(scan(root, "--base", "HEAD~1", "--path", "docs/b.md").json.change?.noted ?? [], [], "nothing outside the folder that was asked for");
});

test("output and comments beside a command are not commands", (t) => {
  const { root } = repository(t, { "docs/a.md": page("# A\n"), "src/a.mjs": "const HELP = `\n  --max-depth N   how deep\n`;\n" });
  commit(root, { "src/a.mjs": "const HELP = `\n  --reach N   how far\n`;\n", "docs/a.md": page("# A\n\n```console\n$ npm run build\n> pools@1.0.0 build\n> node a.mjs --max-depth 3\n```\n\n```bash\ncat x |\n# not --max-depth\n  node a.mjs --reach 3\n```\n") });
  const result = scan(root, "--base", "HEAD~1");
  assert.deepEqual(of(result, "name-removed"), []);
  assert.deepEqual(result.json.change.noted.map(({ lines }) => lines), [[12, 17]]);
});
