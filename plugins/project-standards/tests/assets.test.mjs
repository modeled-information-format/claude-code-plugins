// The files meant for copying do what they say. Invented content only.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { audit } from "../skills/project-start/scripts/lib/audit.mjs";
import { goodFiles, repoOf } from "./support.mjs";

const skills = fileURLToPath(new URL("../skills/", import.meta.url));
const asset = (path) => readFileSync(join(skills, path), "utf8");
const work = mkdtempSync(join(tmpdir(), "project-standards-assets-"));
after(() => rmSync(work, { recursive: true, force: true }));

function notes(version, changelog) {
  mkdirSync(join(work, "scripts"), { recursive: true });
  cpSync(join(skills, "releases/assets/release-notes.sh"), join(work, "scripts/release-notes.sh"));
  writeFileSync(join(work, "CHANGELOG.md"), changelog);
  return spawnSync("bash", [join(work, "scripts/release-notes.sh"), ...version], { encoding: "utf8" });
}

const CHANGELOG = `# Changelog

## [Unreleased]

## [1.1.0] - 2026-02-01

### Added

- Neap tides.

## [1.0.0] - 2026-01-01

### Added

## [0.9.0] - 2025-12-01

- First tides.

[1.1.0]: https://example.org/1.1.0
`;

test("release notes are the version's own section", () => {
  const { status, stdout } = notes(["1.1.0"], CHANGELOG);
  assert.equal(status, 0);
  assert.match(stdout, /Neap tides/);
  assert.doesNotMatch(stdout, /First tides|1\.0\.0|example\.org/);
});

test("release notes fail for a version that is missing or has only headings", () => {
  for (const version of ["2.0.0", "1.0.0", "1.1"]) assert.equal(notes([version], CHANGELOG).status, 1, version);
  assert.equal(notes([], CHANGELOG).status, 2);
});

function pins(workflow) {
  const root = mkdtempSync(join(work, "pins-"));
  if (workflow !== undefined) {
    mkdirSync(join(root, ".github/workflows"), { recursive: true });
    writeFileSync(join(root, ".github/workflows/ci.yml"), workflow);
  }
  return spawnSync("bash", [join(skills, "ci-security/assets/check-pins.sh"), root], { encoding: "utf8" });
}

test("the pin check accepts full SHAs, digests, and local actions", () => {
  const sha = "0123456789abcdef0123456789abcdef01234567";
  const good = `x:\n  - uses: o/r@${sha} # v1.2.3\n  - uses: "./.github/actions/a"\n  - uses: docker://i@sha256:${"a".repeat(64)}\n    uses: >-\n      o/r/.github/workflows/w.yml@${sha}\n`;
  const { status, stderr } = pins(good);
  assert.equal(status, 0, stderr);
});

test("the pin check refuses a tag, a short SHA, no reference, and a folded branch", () => {
  for (const uses of ["o/r@v1 # v1.0.0", "'o/r@0123456'", "o/r", ">-\n      o/r@main", "docker://i:latest"]) {
    const { status, stderr } = pins(`x:\n  - uses: ${uses}\n`);
    assert.equal(status, 1, uses);
    assert.match(stderr, /ci\.yml:[23]: /);
  }
  assert.equal(pins().status, 4);
});

test("each hook runs the global hook of its name once, before its own checks", () => {
  const root = mkdtempSync(join(work, "hooks-"));
  mkdirSync(join(root, "global"));
  mkdirSync(join(root, "bin"));
  const script = (path, text) => writeFileSync(join(root, path), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  script("bin/just", 'echo "just $*"');
  script("bin/npm", 'echo "npm $*"');
  writeFileSync(join(root, "gitconfig"), `[core]\n\thooksPath = ${join(root, "global")}\n`);
  const env = { ...process.env, PATH: `${join(root, "bin")}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: join(root, "gitconfig") };
  for (const [hook, own, node] of [
    ["pre-commit", "just check", "npm run check"],
    ["pre-merge-commit", "just check", "npm run check"],
  ]) {
    rmSync(join(root, "justfile"), { force: true });
    const path = join(skills, "testing/assets/githooks", hook);
    script(`global/${hook}`, "echo global");
    const ran = spawnSync(path, [], { encoding: "utf8", env, cwd: root });
    assert.equal(ran.stdout, `global\n${node}\n`, ran.stderr);
    writeFileSync(join(root, "justfile"), "");
    assert.equal(spawnSync(path, [], { encoding: "utf8", env, cwd: root }).stdout, `global\n${own}\n`);
    script(`global/${hook}`, "exit 1");
    assert.equal(spawnSync(path, [], { encoding: "utf8", env, cwd: root }).stdout, "", "a failing global hook must stop the commit");
  }
});

test("tests that use Git in a hook do not touch the repository that is being committed to", () => {
  const root = mkdtempSync(join(work, "worktree-"));
  const env = Object.fromEntries(Object.entries({ ...process.env, GIT_CONFIG_GLOBAL: join(root, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" }).filter(([name]) => !/^GIT_(DIR|INDEX_FILE|WORK_TREE|PREFIX)$/.test(name)));
  writeFileSync(join(root, "gitconfig"), "[user]\n\tname = Marlin\n\temail = marlin\n[commit]\n\tgpgsign = false\n");
  const git = (cwd, ...args) => {
    const ran = spawnSync("git", args, { cwd, env, encoding: "utf8" });
    assert.equal(ran.status, 0, ran.stderr);
    return ran.stdout.trim();
  };
  const main = join(root, "main");
  const linked = join(root, "linked");
  mkdirSync(join(main, ".githooks"), { recursive: true });
  for (const hook of ["pre-commit", "pre-merge-commit"]) cpSync(join(skills, "testing/assets/githooks", hook), join(main, ".githooks", hook));
  // A project whose tests make a repository of their own, as many do.
  writeFileSync(join(main, "check.sh"), 'set -e\nd="$(mktemp -d "$1/other-XXXX")"\ncd "$d"\ngit init -q .\necho stray > stray.txt\ngit add stray.txt\ngit commit -q --no-verify -m stray\n');
  writeFileSync(join(main, "package.json"), JSON.stringify({ private: true, scripts: { check: `bash check.sh "${root}"` } }));
  git(main, "init", "-q", "-b", "main");
  git(main, "add", ".");
  git(main, "commit", "-q", "-m", "first");
  git(main, "config", "core.hooksPath", ".githooks");
  git(main, "worktree", "add", "-q", "-b", "work", linked);
  writeFileSync(join(linked, "tide.txt"), "low\n");
  git(linked, "add", "tide.txt");
  git(linked, "commit", "-q", "-m", "second");
  assert.equal(git(linked, "log", "--format=%s"), "second\nfirst");
  assert.doesNotMatch(git(linked, "ls-files"), /stray/);
  // The same for a merge.
  writeFileSync(join(main, "harbor.txt"), "open\n");
  git(main, "add", "harbor.txt");
  git(main, "commit", "-q", "-m", "third");
  git(linked, "merge", "-q", "--no-edit", "main");
  assert.doesNotMatch(git(linked, "log", "--format=%s"), /stray/);
  assert.doesNotMatch(git(linked, "ls-files"), /stray/);
});

test("only the release level builds, tests, or measures coverage, and it builds once", () => {
  const { scripts } = JSON.parse(asset("typescript/assets/package.json"));
  const steps = (level) => scripts[level].replace("node scripts/steps.mjs ", "").split(" ");
  const recipe = (language, level) => asset(`${language}/assets/justfile`).match(new RegExp(`^${level}: (.*)$`, "m"))[1].split(" ");
  const heavy = /^(test|test:coverage|coverage|build|doc-build|msrv)$/;
  for (const [language, level] of [["typescript", steps], ...["rust", "python"].map((name) => [name, (of) => recipe(name, of)])]) {
    const release = level("release");
    for (const step of [...level("check"), ...level("gate")]) {
      assert.doesNotMatch(step, heavy, language);
      assert.ok(release.includes(step), `${language}: release lacks ${step}`);
    }
    // The coverage step runs the tests, so `release` does not run them twice.
    assert.equal(release.filter((step) => /coverage/.test(step)).length, 1, language);
    assert.ok(!release.includes("test"), language);
    assert.equal(release.filter((step) => step === "build").length, language === "python" ? 0 : 1, language);
  }
  // Clippy compiles, so a pull request does not wait for it.
  assert.ok(!recipe("rust", "gate").includes("lint"));
  assert.equal(asset("rust/assets/justfile").match(/cargo build/g).length, 1);
  assert.match(asset("ci-security/assets/ci.yml"), /run: just --time gate$/m);
  assert.equal(asset("releases/assets/release.yml").match(/run: just --time release$/gm).length, 1);
});

test("no Rust step can rewrite the lock file, and the binary ships without every feature", () => {
  const commands = asset("rust/assets/justfile").match(/^ {4}.*\bcargo (?:\+\S+ )?(?:test|llvm-cov|clippy|doc|check|build|deny)\b.*$/gm);
  assert.equal(commands.length, 8);
  for (const command of commands) assert.match(command, / --locked\b/, command);
  assert.doesNotMatch(commands.find((command) => command.includes("cargo build")), /--all-features/);
});

test("the Python release level names the two versions that it tests", () => {
  const justfile = asset("python/assets/justfile");
  const version = (recipe) => justfile.match(new RegExp(`^${recipe}:\\n {4}uv run --isolated --python 3\\.(\\d+) pytest`, "m"))?.[1];
  assert.equal(`>=3.${version("test-floor")}`, asset("python/assets/pyproject.toml").match(/^requires-python = "(.*)"$/m)[1]);
  assert.ok(Number(version("coverage")) > Number(version("test-floor")));
});

test("the CI template runs tests for Dependabot only", () => {
  const jobs = asset("ci-security/assets/ci.yml").split(/^ {2}(?=[\w-]+:$)/m);
  const tested = jobs.filter((job) => /run: just test$/m.test(job));
  assert.equal(tested.length, 1);
  assert.match(tested[0], /^dependabot-tests:\n {4}if: .*user\.login == 'dependabot\[bot\]'/);
});

test("the npm steps show their times, and stop at the first that fails", () => {
  const root = mkdtempSync(join(work, "steps-"));
  const scripts = { good: 'node -e "0"', bad: 'node -e "process.exit(3)"', last: 'node -e "0"' };
  writeFileSync(join(root, "package.json"), JSON.stringify({ private: true, scripts }));
  const run = (...steps) => spawnSync(process.execPath, [join(skills, "typescript/assets/steps.mjs"), ...steps], { cwd: root, encoding: "utf8" });
  const passed = run("good", "last");
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stderr, /passed  good  \d+\.\d s\n[^]*passed  last  \d+\.\d s\nall passed in/);
  const failed = run("good", "bad", "last");
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /FAILED  bad  \d+\.\d s\nnot run: last/);
  assert.doesNotMatch(failed.stderr, /passed  last/);
  assert.equal(run().status, 2);
  const env = { ...process.env, PATH: root };
  delete env.npm_execpath;
  const missing = spawnSync(process.execPath, [join(skills, "typescript/assets/steps.mjs"), "good"], { cwd: root, encoding: "utf8", env });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /could not run npm: .*ENOENT/);
});

test("the manifest version is read from each kind of project", () => {
  const cargo = '[workspace.package] # shared\nedition = "2024"\nversion = "1.2.3"\n\n[workspace.dependencies.core]\nversion = "9.9.9"\n';
  for (const [name, text, version] of [
    ["Cargo.toml", cargo, "1.2.3"],
    ["Cargo.toml", '[dependencies.x]\nversion = "9.9.9"\n\n[package]\nversion = "0.1.0-rc.1"\n', "0.1.0-rc.1"],
    ["package.json", '{ "version": "2.0.0" }', "2.0.0"],
    ["pyproject.toml", '[tool.x]\nversion = "9.9.9"\n[project]\nversion = "3.1.0"\n', "3.1.0"],
    ["Cargo.toml", "[workspace]\n", null],
    ["README.md", "", null],
  ]) {
    const root = mkdtempSync(join(work, "version-"));
    mkdirSync(join(root, "scripts"));
    cpSync(join(skills, "releases/assets/manifest-version.sh"), join(root, "scripts/v.sh"));
    writeFileSync(join(root, name), text);
    const { status, stdout } = spawnSync("bash", [join(root, "scripts/v.sh")], { encoding: "utf8" });
    assert.deepEqual([status, stdout], version === null ? [4, ""] : [0, `${version}\n`], text);
  }
});

test("a release run by hand from a tag cannot publish", () => {
  const jobs = asset("releases/assets/release.yml").split(/^ {2}(?=\w+:$)/m);
  const job = (name) => jobs.find((text) => text.startsWith(`${name}:`));
  assert.match(job("attest"), /if: github\.event_name == 'push' && startsWith/);
  assert.match(job("verify"), /needs: attest/);
  assert.match(job("publish"), /needs: verify/);
});

test("the record validator is given only the records, not the README beside them", () => {
  // The action's default pattern is every Markdown file, so it would read
  // docs/adr/README.md as a record and fail it for having no front matter.
  for (const path of ["ci-security/assets/ci.yml", "decision-records/SKILL.md"]) {
    const step = /structured-madr@[^\n]*\n\s+with:\n((?:\s+\S[^\n]*\n)+)/.exec(asset(path))?.[1] ?? "";
    assert.match(step, /^\s+path: docs\/adr$/m, path);
    assert.match(step, /^\s+pattern: "ADR-\*\.md"$/m, path);
  }
});

test("a Node and a Python repository built from the templates pass the audit", () => {
  const sha = "0123456789abcdef0123456789abcdef01234567";
  const ci = asset("ci-security/assets/ci.yml").replaceAll("<full-sha>", sha);
  const good = goodFiles();
  const keep = (pattern) => Object.fromEntries(Object.entries(good).filter(([path]) => !pattern.test(path)));
  const node = {
    ...keep(/Cargo|\.py$|pyproject|uv\.lock|justfile|crates|clippy|rustfmt|deny/),
    ".github/workflows/ci.yml": ci.replace("just --time gate", "npm ci && npm run gate"),
    "package.json": asset("typescript/assets/package.json"),
    "vitest.config.ts": asset("typescript/assets/vitest.config.ts"),
    "tsconfig.json": asset("typescript/assets/tsconfig.app.json"),
  };
  const python = {
    ...keep(/Cargo|package|tsconfig|eslint|\.ts$|crates|clippy|rustfmt|deny/),
    ".github/workflows/ci.yml": ci,
    justfile: asset("python/assets/justfile"),
    "pyproject.toml": asset("python/assets/pyproject.toml"),
    "tests/test_tides.py": "",
  };
  for (const files of [node, python]) assert.deepEqual(audit(repoOf(files), { today: "2026-12-16" }).findings, []);
});

test("a repository built from the templates passes the audit", () => {
  const sha = "0123456789abcdef0123456789abcdef01234567";
  const fill = (text) => text.replaceAll("<full-sha>", sha);
  const files = {
    ...goodFiles(),
    "Cargo.toml": asset("rust/assets/Cargo.toml"),
    "crates/tidepool-core/Cargo.toml": asset("rust/assets/member.Cargo.toml"),
    justfile: asset("rust/assets/justfile"),
    "tsconfig.json": asset("typescript/assets/tsconfig.app.json"),
    "packages/server/tsconfig.json": asset("typescript/assets/tsconfig.node.json"),
    "pyproject.toml": asset("python/assets/pyproject.toml"),
    "scripts/build.sh": asset("shell/assets/script.sh"),
    "docs/adr/ADR-001-one-file.md": asset("decision-records/assets/ADR-000-template.md"),
    ".githooks/pre-commit": asset("testing/assets/githooks/pre-commit"),
    ".github/workflows/ci.yml": fill(asset("ci-security/assets/ci.yml")),
    ".github/workflows/release.yml": fill(asset("releases/assets/release.yml")),
    "AGENTS.md": asset("repo-layout/assets/AGENTS.md"),
    "SECURITY.md": asset("repo-layout/assets/SECURITY.md"),
  };
  assert.deepEqual(audit(repoOf(files), { today: "2026-12-16" }).findings, []);
});
