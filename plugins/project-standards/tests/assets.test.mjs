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
  assert.equal(pins().status, 2);
});

test("each hook runs the global hook of its name once, before its own checks", () => {
  const root = mkdtempSync(join(work, "hooks-"));
  mkdirSync(join(root, "global"));
  mkdirSync(join(root, "bin"));
  const script = (path, text) => writeFileSync(join(root, path), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  script("bin/just", 'echo "just $*"');
  writeFileSync(join(root, "gitconfig"), `[core]\n\thooksPath = ${join(root, "global")}\n`);
  const env = { ...process.env, PATH: `${join(root, "bin")}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: join(root, "gitconfig") };
  for (const [hook, own] of [["pre-commit", "just fmt-check lint"], ["pre-merge-commit", "just check"], ["pre-push", "just check"]]) {
    const path = join(skills, "testing/assets/githooks", hook);
    script(`global/${hook}`, "echo global");
    const ran = spawnSync(path, [], { encoding: "utf8", env, cwd: root });
    assert.equal(ran.stdout, `global\n${own}\n`, ran.stderr);
    script(`global/${hook}`, "exit 1");
    assert.equal(spawnSync(path, [], { encoding: "utf8", env, cwd: root }).stdout, "", "a failing global hook must stop the commit");
  }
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
    "docs/decisions/0001-one-file.md": asset("decision-records/assets/0000-template.md"),
    ".githooks/pre-commit": asset("testing/assets/githooks/pre-commit"),
    ".github/workflows/ci.yml": fill(asset("ci-security/assets/ci.yml")),
    ".github/workflows/release.yml": fill(asset("releases/assets/release.yml")),
    "AGENTS.md": asset("repo-layout/assets/AGENTS.md"),
    "SECURITY.md": asset("repo-layout/assets/SECURITY.md"),
  };
  assert.deepEqual(audit(repoOf(files), { today: "2026-12-16" }).findings, []);
});
