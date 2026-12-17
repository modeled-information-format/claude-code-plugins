// Each check passes on a good repository and complains about a broken one. All
// content is invented.

import assert from "node:assert/strict";
import { test } from "node:test";

import { audit } from "../skills/project-start/scripts/lib/audit.mjs";
import { CHECKS, parseJsonc, usesRefs } from "../skills/project-start/scripts/lib/checks.mjs";
import { ADR, goodFiles, repoOf } from "./support.mjs";

const today = "2026-12-16";
const without = (path) => (files) => delete files[path];
const set = (path, text) => (files) => (files[path] = text);
const replace = (path, from, to) => (files) => {
  assert.ok(files[path].includes(from), `the good ${path} no longer contains '${from}'`);
  files[path] = files[path].replace(from, to);
};
const CI = ".github/workflows/ci.yml";
const RECORD = "docs/decisions/0001-one-file.md";

/** check id, what is broken, how to break it, and words the message must hold. */
const BROKEN = [
  ["layout-readme", "no README", without("README.md"), /no README/],
  ["layout-license", "no license", without("LICENSE"), /no LICENSE/],
  ["layout-license", "another license", set("LICENSE", "Apache License\n"), /not MIT/],
  ["layout-security", "no security policy", without("SECURITY.md"), /SECURITY/],
  ["layout-agents", "no agent rules", without("AGENTS.md"), /AGENTS/],
  ["layout-claude-import", "no CLAUDE.md", without("CLAUDE.md"), /no CLAUDE/],
  ["layout-claude-import", "separate rules in CLAUDE.md", set("CLAUDE.md", "See `@AGENTS.md` too.\n"), /does not import/],
  ["layout-gate", "no check command", (files) => {
    files.justfile = "coverage:\n    x --fail-under-lines 90\n";
    files["package.json"] = files["package.json"].replace('"check"', '"verify"');
  }, /single `check`/],
  ["layout-gitignore", "no ignore file", without(".gitignore"), /gitignore/],
  ["ci-install", "scripts with no install", set(".github/workflows/t.yml", "permissions: {}\nrun: npm test\n"), /npm ci/],
  ["ci-install", "npm install in place of npm ci", set(".github/workflows/t.yml", "permissions: {}\n# npm ci\nrun: npm install && npm test\n"), /npm ci/],
  ["tests-present", "no tests", without("tests/tide-table.test.ts"), /no tests/],
  ["layout-env-file", "an environment file", set("app/.env", "X=1\n"), /not ignored/],
  ["docs-changelog", "no changelog", without("CHANGELOG.md"), /no CHANGELOG/],
  ["docs-changelog", "no unreleased section", set("CHANGELOG.md", "## [1.0.0]\n"), /Unreleased/],
  ["docs-index", "no index", without("docs/README.md"), /index/],
  ["docs-mode-folders", "a plural folder", set("docs/tutorials/first.md", ""), /docs\/tutorial$/],
  ["docs-mode-declared", "no mode", set("docs/how-to/add-a-tide.md", "# Add\n"), /no diataxis_type/],
  ["docs-mode-declared", "no mode in a folder with the wrong name", set("docs/tutorials/first.md", "# First\n"), /diataxis_type: tutorial$/],
  ["docs-mode-declared", "the wrong mode", replace("docs/how-to/add-a-tide.md", "how-to", "reference"), /sits in how-to/],
  ["adr-folder", "records elsewhere", set("docs/adr/0001-x.md", ADR), /docs\/decisions/],
  ["adr-name", "a name with no number", set("docs/decisions/one-file.md", ADR), /NNNN/],
  ["adr-name", "a number used twice", set("docs/decisions/0001-other.md", ADR), /also used/],
  ["adr-form", "no front matter", set(RECORD, "# One file\n"), /front matter/],
  ["adr-form", "a missing field", replace(RECORD, "author: ana\n", ""), /author/],
  ["adr-form", "an unknown status", replace(RECORD, "accepted", "implemented"), /implemented/],
  ["adr-form", "a missing heading", replace(RECORD, "### Primary Decision Drivers\n", ""), /Primary/],
  ["adr-form", "a heading only inside a code block", replace(RECORD, "## Links\n", "```\n## Links\n```\n"), /## Links/],
  ["adr-form", "a long description", replace(RECORD, "One SQLite", "x".repeat(300)), /300/],
  ["ci-present", "no workflow", without(CI), /no workflow/],
  ["ci-pins", "a tag", replace(CI, /checkout@\w+/.exec(goodFiles()[CI])[0], "checkout@v7"), /checkout@v7/],
  ["ci-pins", "a folded branch", set(".github/workflows/b.yml", "permissions: {}\njobs:\n  a:\n    uses: >-\n      o/r/.github/workflows/x.yml@main\n"), /@main/],
  ["ci-permissions", "no permissions", replace(CI, "permissions:", "other:"), /permissions/],
  ["ci-actionlint", "no actionlint", replace(CI, "actionlint", "true"), /actionlint/],
  ["ci-actionlint", "actionlint only in a comment", replace(CI, "run: actionlint", "run: true # actionlint"), /actionlint/],
  ["ci-secret-scan", "no secret scan", replace(CI, "gitleaks git", "true"), /secrets/],
  ["ci-shellcheck", "no ShellCheck", replace(CI, "shellcheck", "true"), /ShellCheck/],
  ["ci-dependabot", "no Dependabot", without(".github/dependabot.yml"), /no Dependabot/],
  ["ci-dependabot", "an ecosystem left out", set("Dockerfile", ""), /docker/],
  ["ci-waiver-expiry", "a waiver with no date", replace("osv-scanner.toml", "ignoreUntil", "# ignoreUntil"), /GHSA-aaaa/],
  ["ci-sample-vex", "a sample statement", set(".vex/openvex.json", '"CVE-0000-00000"'), /sample/],
  ["ci-node-version", "a floating version", replace(CI, '"26"', "lts/*"), /floats/],
  ["release-trigger", "a late upload", set(".github/workflows/r.yml", "permissions: {}\non:\n  release:\n    types: [published]\nx: gh release upload\n"), /already|after/],
  ["hooks-present", "no hooks", without(".githooks/pre-commit"), /hooks/],
  ["rust-workspace", "a single package", replace("Cargo.toml", "[workspace]\n", "[package]\n"), /virtual workspace/],
  ["rust-workspace", "an old edition and no minimum version", (files) => {
    files["Cargo.toml"] = files["Cargo.toml"].replace("2024", "2021").replace("rust-version", "other");
  }, /edition|rust-version/],
  ["rust-lints", "unwrap allowed", replace("Cargo.toml", 'unwrap_used = "deny"\n', ""), /unwrap_used/],
  ["rust-lints", "unsafe allowed", replace("Cargo.toml", '"forbid"', '"warn"'), /unsafe_code/],
  ["rust-lints", "a crate outside the lints", set("crates/tidepool-core/Cargo.toml", "[package]\n"), /inherit/],
  ["rust-files", "no deny.toml", without("deny.toml"), /deny\.toml/],
  ["ts-strict", "a flag off", replace("tsconfig.json", '"noUnusedLocals": true,', ""), /noUnusedLocals/],
  ["ts-strict", "a flag turned off in an extending file", set("tsconfig.app.json", '{ "extends": "./tsconfig.json", "compilerOptions": { "strict": false } }'), /flags not on: strict$/],
  ["ts-strict", "a loose file with another name", set("tsconfig.app.json", "{}"), /strict/],
  ["ts-strict", "a broken file", set("tsconfig.json", "{"), /not valid JSON/],
  ["node-package", "a caret", replace("package.json", "4.0.0", "^4.0.0"), /vitest/],
  ["node-package", "CommonJS", replace("package.json", '"module"', '"commonjs"'), /module/],
  ["node-package", "no engines or lockfile", (files) => {
    files["package.json"] = files["package.json"].replace('"engines"', '"engine"');
    delete files["package-lock.json"];
  }, /engines|package-lock/],
  ["node-package", "a broken file", set("package.json", "{"), /not valid JSON/],
  ["ts-file-names", "camelCase", set("src/tideTable.ts", ""), /camelCase \(1\): src\/tideTable\.ts/],
  ["ts-file-names", "many in camelCase", (files) => {
    for (const name of "abcdef") files[`src/${name}Tide.ts`] = "";
  }, /\(6\).*and more/],
  ["ts-lint", "no linter", without("eslint.config.mjs"), /ESLint/],
  ["ci-dependency-scan", "no scan", replace(CI, "osv-scanner scan source .", "true"), /vulnerabilities/],
  ["python-tools", "no project file", without("pyproject.toml"), /no pyproject/],
  ["python-tools", "mypy not strict", replace("pyproject.toml", "strict = true", "strict = false"), /mypy/],
  ["python-tools", "strict set for another tool", replace("pyproject.toml", "strict = true", "\n[tool.other]\nstrict = true"), /mypy/],
  ["python-tools", "no ruff or lockfile", (files) => {
    files["pyproject.toml"] = files["pyproject.toml"].replace("[tool.ruff]", "[tool.other]");
    delete files["uv.lock"];
  }, /ruff|uv\.lock/],
  ["shell-strict", "no strict mode", set("scripts/build.sh", "#!/bin/bash\n"), /pipefail/],
  ["shell-strict", "no -e and no reason", set("scripts/build.sh", "#!/bin/bash\nset -uo pipefail\n"), /pipefail/],
  ["step-cannot-fail", "a hidden failure", replace(CI, "just check", "pytest || echo none"), /hides its own failure: - run: pytest/],
  ["coverage-threshold", "no threshold", replace("justfile", "--fail-under-lines 90", ""), /threshold/],
  ["plugin-overrides", "overrides in a plugin", (files) => {
    files[".claude-plugin/plugin.json"] = "{}";
    files["package.json"] = JSON.stringify({ ...JSON.parse(files["package.json"]), overrides: { a: "1.0.0" } });
  }, /skip installing/],
];

test("a repository that meets the standards has no findings", () => {
  const report = audit(repoOf(goodFiles()), { today });
  assert.deepEqual(report.findings, []);
  assert.equal(report.required, 0);
});

for (const [id, what, breakIt, words] of BROKEN) {
  test(`${id} finds ${what}`, () => {
    const files = goodFiles();
    breakIt(files);
    const { findings } = audit(repoOf(files), { today, only: id });
    assert.ok(findings.length > 0, "nothing was found");
    for (const finding of findings) assert.match(finding.message, words);
  });
}

test("every check has a case that breaks it", () => {
  const broken = new Set(BROKEN.map(([id]) => id));
  assert.deepEqual(CHECKS.map((check) => check.id).filter((id) => !broken.has(id)), []);
});

test("a check for a language stays silent where the language is absent", () => {
  const { checksRun } = audit(repoOf({ "README.md": "" }), { today });
  assert.ok(!checksRun.some((id) => /^(rust|ts|node|python|plugin)-/.test(id)));
});

test("a tool run by the task runner counts as run by CI", () => {
  const files = goodFiles();
  files[CI] = files[CI].replace("actionlint", "true");
  files.justfile += "\nscripts-lint:\n    actionlint\n";
  assert.equal(audit(repoOf(files), { today }).required, 0);
});

test("tests inside a Rust source file count", () => {
  const files = { ...goodFiles(), "crates/tidepool-core/src/lib.rs": "#[test]\nfn a() {}\n" };
  delete files["tests/tide-table.test.ts"];
  assert.equal(audit(repoOf(files), { today }).required, 0);
});

test("an example environment file is allowed", () => {
  assert.equal(audit(repoOf({ ...goodFiles(), ".env.example": "" }), { today }).required, 0);
});

test("a job named release is not a release trigger", () => {
  const text = "on:\n  push:\n    tags: [v*]\n\npermissions: {}\njobs:\n  release:\n    run: gh release upload\n";
  assert.equal(audit(repoOf({ ...goodFiles(), ".github/workflows/r.yml": text }), { today }).required, 0);
});

test("other ways to write strict mode count", () => {
  for (const line of ["set -Eeuo pipefail", "set -o errexit -o nounset -o pipefail", "# Without -e: it counts failures.\nset -uo pipefail", "set -eu\nset -o pipefail"]) {
    const files = { ...goodFiles(), "scripts/build.sh": `#!/bin/bash\n${line}\n` };
    assert.equal(audit(repoOf(files), { today }).required, 0, line);
  }
});

test("a shell test that may fail is not a hidden failure", () => {
  const files = goodFiles();
  files.justfile += "\nclean:\n    test -f x || true\n";
  assert.equal(audit(repoOf(files), { today }).required, 0);
});

test("a tsconfig that extends another is not judged by itself", () => {
  const files = { ...goodFiles(), "site/tsconfig.json": '{ "extends": "astro/tsconfigs/strict" }' };
  assert.equal(audit(repoOf(files), { today }).required, 0);
});

test("a step that hides its failure in a generated workflow is left alone", () => {
  const files = { ...goodFiles(), ".github/workflows/x.lock.yml": "permissions: {}\nrun: lint || true\n" };
  assert.equal(audit(repoOf(files), { today }).required, 0);
});

test("a reference reports the line it is on, folded or not", () => {
  assert.deepEqual(usesRefs('a:\n  - uses: "o/r@v1" # note\n  uses: >-\n    o/r@v2\n'), [
    { line: 2, ref: "o/r@v1" },
    { line: 4, ref: "o/r@v2" },
  ]);
});

test("comments and trailing commas leave text in a JSON file alone", () => {
  assert.deepEqual(parseJsonc('{ /* x */ "a": "b,] // c", "d": [1,], }'), { a: "b,] // c", d: [1] });
});
