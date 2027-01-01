// Holds the plugin's text to its own rules: links, names, lists, and wording.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { audit } from "../skills/project-start/scripts/lib/audit.mjs";
import { CHECKS, frontMatter, topKeys } from "../skills/project-start/scripts/lib/checks.mjs";
import { repoOf } from "./support.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");
const skills = readdirSync(join(root, "skills")).sort();
const textFiles = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(md|mjs|json|ya?ml|toml|sh)$|justfile$/.test(entry.name))
  .map((entry) => relative(root, join(entry.parentPath, entry.name)))
  .filter((path) => !path.startsWith("evals/results/"));
const markdown = textFiles.filter((path) => path.endsWith(".md"));

test("each skill is named after its folder and says when to use it", () => {
  for (const skill of skills) {
    const keys = topKeys(frontMatter(read(`skills/${skill}/SKILL.md`)));
    assert.equal(keys.get("name"), skill);
    assert.match(keys.get("description"), /\bUse (when|whenever|at|before)\b/, skill);
    assert.match(read(`skills/${skill}/SKILL.md`), /^argument-hint: ".*[<[].+[>\]]"$/m, `${skill}: no quoted argument-hint`);
    assert.ok(keys.get("description").length <= 1024, `${skill}: the description is over 1024 characters`);
    assert.ok(read(`skills/${skill}/SKILL.md`).split("\n").length <= 160, `${skill}: SKILL.md is too long`);
  }
});

test("the entry skill and the README name every skill, and no other", () => {
  const card = read("skills/project-start/SKILL.md").split("## The card")[1].split("\n## ")[0];
  const named = [...card.matchAll(/^\|.*\|([^|]+)\|$/gm)].flatMap((row) => [...row[1].matchAll(/`([a-z-]+)`/g)].map((found) => found[1]));
  assert.deepEqual([...new Set(named)].sort(), skills.filter((skill) => skill !== "project-start"));
  const table = read("README.md").split("| Area | Skills |")[1].split("\n\n")[0];
  assert.deepEqual([...table.matchAll(/`([a-z-]+)`/g)].map((found) => found[1]).sort(), skills);
});

test("the audit reference lists every check with its level, and no other", () => {
  const rows = [...read("skills/project-start/references/audit.md").matchAll(/^\| `([a-z-]+)` \| (required|advice) \|/gm)];
  assert.deepEqual(rows.map((row) => [row[1], row[2]]), CHECKS.map((check) => [check.id, check.level]));
});

test("the texts name the five markdownlint file names the audit accepts, and no wider rule", () => {
  const names = [".markdownlint.json", ".markdownlint.jsonc", ".markdownlint.yaml", ".markdownlint-cli2.jsonc", ".markdownlint-cli2.yaml"];
  for (const path of ["skills/repo-layout/SKILL.md", "skills/project-start/references/audit.md"]) {
    const row = read(path).split("\n").find((line) => /^\| (markdownlint configuration|`layout-markdownlint`) \|/.test(line)) ?? "";
    for (const name of names) assert.ok(row.includes(`\`${name}\``), `${path} does not name ${name}`);
    assert.doesNotMatch(row, /another name|any name/, path);
  }
  const { findings } = audit(repoOf({ ".markdownlintrc": "{}" }), { today: "2026-12-16", only: "layout-markdownlint" });
  assert.equal(findings.length, 1);
});

test("the skills accept a plan in docs/specs or in docs/plans", () => {
  for (const skill of ["planning", "documentation", "repo-layout"]) {
    const text = read(`skills/${skill}/SKILL.md`);
    assert.match(text, /docs\/specs\/|^ {2}specs\//m, `${skill}: docs/specs`);
    assert.match(text, /docs\/plans\/|^ {2}plans\//m, `${skill}: docs/plans`);
  }
  const planning = read("skills/planning/SKILL.md");
  for (const name of ["requirements.md", "design.md", "tasks.md", "prd.md"]) assert.ok(planning.includes(`\`${name}\``), name);
});

test("each check points at a skill that exists", () => {
  for (const check of CHECKS) assert.ok(skills.includes(check.skill), `${check.id} names ${check.skill}`);
});

test("every relative link opens a file", () => {
  for (const path of markdown) {
    for (const [, target] of read(path).matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)) {
      assert.ok(existsSync(join(root, dirname(path), target)), `${path} links to ${target}`);
    }
  }
});

test("the text follows its own prose rules", () => {
  for (const path of textFiles) {
    const found = /[\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u2190-\u21ff]|\p{Extended_Pictographic}/u.exec(read(path));
    assert.equal(found, null, `${path} contains '${found?.[0]}'`);
  }
});

test("nothing names a home folder or an email address", () => {
  for (const path of textFiles) {
    if (path === "tests/plugin.test.mjs") continue;
    assert.doesNotMatch(read(path), /\/Users\/|\/home\/(?!ana\/)|[\w.+-]+@[\w-]+\.(com|org|net)\b/, path);
  }
});

test("the AGENTS.md template has the code navigation section that the skills tell an agent to offer", () => {
  const section = read("skills/repo-layout/assets/AGENTS.md").split("## Code navigation (LSP)\n")[1].split("\n## ")[0];
  assert.equal(section.match(/^- /gm).length, 4);
  assert.match(section, /ToolSearch with "select:LSP"/);
  for (const skill of ["repo-layout", "project-start"]) assert.ok(read(`skills/${skill}/SKILL.md`).includes('"Code navigation (LSP)"'), skill);
  // Nothing is added to a user's files unasked.
  assert.match(read("skills/repo-layout/SKILL.md"), /Get the user's consent first/);
  assert.match(read("skills/project-start/SKILL.md"), /only with the user's consent/);
  // Setting up a new project is itself the request for its AGENTS.md.
  assert.match(read("skills/repo-layout/SKILL.md"), /request to set up a new project already covers its `AGENTS\.md`/);
});

test("the rust skill states the nesting limit that clippy.toml holds", () => {
  const [, limit] = read("skills/rust/assets/clippy.toml").match(/^excessive-nesting-threshold = (\d+)$/m);
  const words = ["none", "one", "two", "three", "four", "five", "six"];
  assert.match(read("skills/rust/SKILL.md"), new RegExp(`Nest at most ${words[limit]} levels`));
});

test("a review of a repository asks the owner's two questions about its workload", () => {
  const page = read("skills/project-start/references/workload.md");
  assert.match(page, /Does it build the binary more often than it must\?/);
  assert.match(page, /Does it try to do too many things\?/);
  for (const path of ["skills/project-start/SKILL.md", "skills/project-start/references/audit.md", "skills/ci-security/SKILL.md"]) assert.match(read(path), /workload\.md\)/, path);
});

test("the full checks come before the release pull request is pushed, and before the tag", () => {
  const steps = read("skills/releases/SKILL.md").split("## The tag is the release")[1].split("\n## ")[0];
  const order = [/Run the `release` level/, /Push, and open a pull request/, /push one signed, annotated tag/, /runs the `release` level again, then attests/].map((step) => steps.search(step));
  assert.ok(!order.includes(-1), String(order));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test("the release runbook runs the full checks before the push, and no command publishes by hand", () => {
  const runbook = read("skills/releases/assets/release-runbook.md");
  const order = ["just --time release\n", "git push -u origin", "git tag -s", "gh release download"].map((step) => runbook.indexOf(step));
  assert.ok(!order.includes(-1), String(order));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  const commands = [...runbook.matchAll(/```bash\n([^]*?)```/g)].map((block) => block[1]).join("");
  assert.doesNotMatch(commands, /gh release create/);
  assert.match(read("skills/releases/SKILL.md"), /\]\(assets\/release-runbook\.md\)/);
});
