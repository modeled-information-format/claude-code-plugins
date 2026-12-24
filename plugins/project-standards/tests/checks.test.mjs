// Each check passes on a good repository and complains about a broken one. All
// content is invented.

import assert from "node:assert/strict";
import { test } from "node:test";

import { audit } from "../skills/project-start/scripts/lib/audit.mjs";
import { CHECKS, parseJsonc, readmeOpening, usesRefs } from "../skills/project-start/scripts/lib/checks.mjs";
import { ADR, README, goodFiles, repoOf } from "./support.mjs";

const today = "2026-12-16";
const without = (path) => (files) => delete files[path];
const set = (path, text) => (files) => (files[path] = text);
const replace = (path, from, to) => (files) => {
  assert.ok(files[path].includes(from), `the good ${path} no longer contains '${from}'`);
  files[path] = files[path].replace(from, to);
};
const CI = ".github/workflows/ci.yml";
const RECORD = "docs/adr/ADR-001-one-file.md";

/** check id, what is broken, how to break it, and words the message must hold. */
const BROKEN = [
  ["layout-readme", "no README", without("README.md"), /no README/],
  ["layout-license", "no license", without("LICENSE"), /no LICENSE/],
  ["layout-readme-opening", "no image", set("README.md", "# tidepool\n"), /does not open with/],
  ["layout-readme-opening", "another image", replace("README.md", ".github/social-preview.png", "docs/hero.png"), /is not \.github\/social-preview\.png/],
  ["layout-readme-opening", "no alt text", replace("README.md", /alt="[^"]*"/.exec(README)[0], 'alt=""'), /alt text/],
  ["layout-readme-opening", "text before the heading", replace("README.md", "# tidepool", "Tides.\n\n# tidepool"), /heading right after/],
  ["layout-readme-opening", "no badge row", replace("README.md", /^\[!\[.*\n/m.exec(README)[0], ""), /badge row/],
  ["layout-readme-opening", "an image that is not in the repository", without(".github/social-preview.png"), /not there/],
  ["layout-contributing", "no contributing guide", without("CONTRIBUTING.md"), /CONTRIBUTING/],
  ["layout-contributing", "a contributing guide outside the root", (files) => {
    files["docs/CONTRIBUTING.md"] = files["CONTRIBUTING.md"];
    delete files["CONTRIBUTING.md"];
  }, /at the root/],
  ["layout-editorconfig", "no editor settings", without(".editorconfig"), /editorconfig/],
  ["layout-markdownlint", "no markdownlint configuration", without(".markdownlint.json"), /markdownlint/],
  ["layout-security", "no security policy", without("SECURITY.md"), /SECURITY/],
  ["layout-security", "a security policy outside the root", (files) => {
    files[".github/SECURITY.md"] = files["SECURITY.md"];
    delete files["SECURITY.md"];
  }, /at the root/],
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
  ["docs-mode-folders", "a singular folder", set("docs/tutorial/first.md", ""), /docs\/tutorials$/],
  ["docs-mode-folders", "a folder of guides in a site", set("site/src/content/docs/guides/install.md", ""), /site\/src\/content\/docs\/how-to$/],
  ["docs-mode-folders", "a plural reference folder", set("docs/references/api.md", ""), /docs\/reference$/],
  ["docs-mode-declared", "no mode in a plural reference folder", set("docs/references/api.md", "# API\n"), /diataxis_type: reference$/],
  ["docs-mode-folders", "a folder that holds only a placeholder", set("docs/reference/.gitkeep", ""), /no document/],
  ["docs-mode-declared", "no mode", set("docs/how-to/add-a-tide.md", "# Add\n"), /no diataxis_type/],
  ["docs-mode-declared", "no mode in a folder with the wrong name", set("docs/tutorial/first.md", "# First\n"), /diataxis_type: tutorial$/],
  ["docs-mode-declared", "the wrong mode", replace("docs/how-to/add-a-tide.md", "how-to", "reference"), /sits in how-to/],
  ["adr-folder", "records in docs/decisions", set("docs/decisions/ADR-002-x.md", ADR), /docs\/adr$/],
  ["adr-folder", "records in a root folder", set("adr/ADR-002-x.md", ADR), /docs\/adr$/],
  ["adr-folder", "records in docs/adrs", set("docs/adrs/ADR-002-x.md", ADR), /docs\/adr$/],
  ["adr-name", "a name with no prefix", set("docs/adr/0002-one-file.md", ADR), /ADR-NNN/],
  ["adr-name", "four digits", set("docs/adr/ADR-0002-one-file.md", ADR), /ADR-NNN/],
  ["adr-name", "a lowercase prefix", set("docs/adr/adr-002-one-file.md", ADR), /ADR-NNN/],
  ["adr-name", "capitals in the title", set("docs/adr/ADR-002-One-File.md", ADR), /ADR-NNN/],
  ["adr-name", "another file beside the records", set("docs/adr/index.md", "# Index\n"), /only README\.md/],
  ["adr-name", "a number used twice", set("docs/adr/ADR-001-other.md", ADR), /also used/],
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
  ["release-attest", "a publish with no attestation", set(".github/workflows/r.yml", "permissions: {}\non:\n  push:\n    tags: [v*]\njobs:\n  publish:\n    run: gh release create v1\n"), /no attestation step is visible/],
  ["release-attest", "an attestation that nothing verifies", set(".github/workflows/r.yml", `permissions: {}\njobs:\n  attest:\n    uses: actions/attest@${"0".repeat(40)}\n  publish:\n    run: npm publish\n`), /no verification step is visible/],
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

test("a license that is already there is left alone, MIT or not", () => {
  assert.equal(audit(repoOf({ ...goodFiles(), LICENSE: "Apache License\n" }), { today }).required, 0);
});

test("a README may open with comments before the image and between its parts", () => {
  const text = `<!-- diataxis_type: explanation -->\n\n${README.replace("# tidepool", "<!-- name -->\n# tidepool")}`;
  assert.equal(readmeOpening(text), null);
  assert.equal(readmeOpening(README.replace('src=".github/', 'src="./.github/')), null);
});

test("a folder named for decisions is not a set of records when it holds only code, tests, or a skill", () => {
  const files = {
    ...goodFiles(),
    "src/decisions/engine.ts": "",
    "src/adrenaline/notes.md": "",
    "tests/fixtures/decisions/0001-sample.md": "",
    "evals/record/files/docs/decisions/0001-sample.md": "",
    "skills/adr/SKILL.md": "",
  };
  assert.deepEqual(audit(repoOf(files), { today, only: "adr-" }).findings, []);
});

test("a folder of records is reported once, however many it holds", () => {
  const files = { ...goodFiles(), "plugins/a/docs/Decisions/one.md": "", "plugins/a/docs/Decisions/two.mdx": "" };
  const { findings } = audit(repoOf(files), { today, only: "adr-folder" });
  assert.deepEqual(findings.map((finding) => finding.path), ["plugins/a/docs/Decisions"]);
});

test("the four folders, and any other folder, pass with a document in them", () => {
  const files = { ...goodFiles(), "docs/tutorials/first.md": "---\ndiataxis_type: tutorial\n---\n", "docs/runbooks/.gitkeep": "", "docs/guides.md": "" };
  assert.deepEqual(audit(repoOf(files), { today }).findings, []);
});

test("a rule the style guide does not state is advice, and never fails the audit", () => {
  const advice = ["layout-agents", "layout-claude-import", "layout-gate", "docs-index", "docs-mode-declared", "adr-form"];
  for (const id of advice) assert.equal(CHECKS.find((check) => check.id === id).level, "advice", id);
  const files = goodFiles();
  for (const path of ["AGENTS.md", "CLAUDE.md", "docs/README.md"]) delete files[path];
  files.justfile = "coverage:\n    x --fail-under-lines 90\n";
  files["package.json"] = files["package.json"].replace('"check"', '"verify"');
  files["docs/how-to/add-a-tide.md"] = "# Add\n";
  files[RECORD] = `---\ntitle: x\ndescription: ${"x".repeat(400)}\nstatus: implemented\n---\n# ADR-001: x\n`;
  const report = audit(repoOf(files), { today });
  assert.equal(report.required, 0, JSON.stringify(report.findings.filter((finding) => finding.level === "required")));
  assert.deepEqual([...new Set(report.findings.map((finding) => finding.check))].sort(), [...advice].sort());
});

test("plans and specs both sit beside the four folders", () => {
  const files = { ...goodFiles(), "docs/specs/tides/requirements.md": "", "docs/specs/tides/design.md": "", "docs/specs/tides/tasks.md": "", "docs/plans/tides/prd.md": "", "docs/plans/tides/tasks.md": "" };
  assert.deepEqual(audit(repoOf(files), { today }).findings, []);
});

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
  const { findings } = audit(repoOf({ ...goodFiles(), ".github/workflows/r.yml": text }), { today });
  assert.deepEqual(findings.filter((finding) => finding.check === "release-trigger"), []);
});

const RELEASE = ".github/workflows/release.yml";
const releaseFindings = (text) =>
  audit(repoOf({ ...goodFiles(), [RELEASE]: `permissions: {}\n${text}` }), { today }).findings.filter((finding) => finding.check === "release-attest");

test("a release that attests, verifies, then publishes passes", () => {
  const sha = "0".repeat(40);
  for (const text of [
    `jobs:\n  a:\n    uses: actions/attest-build-provenance@${sha}\n  v:\n    run: gh attestation verify x --repo o/r\n  p:\n    run: gh release create v1\n`,
    `jobs:\n  a:\n    uses: o/central/.github/workflows/sign-and-attest.yml@${sha}\n  v:\n    uses: o/central/.github/workflows/verify-attestation.yml@${sha}\n  p:\n    run: cargo publish\n`,
    "jobs:\n  a:\n    run: cosign sign-blob x\n  v:\n    run: cosign verify-blob x\n  p:\n    run: gh release upload v1 x\n",
  ]) {
    assert.deepEqual(releaseFindings(text), [], text);
  }
});

test("npm's own provenance counts as attesting, wrapped or not", () => {
  for (const run of ["run: npm publish --provenance --access public", "run: |\n      npm publish \\\n        --provenance --access public", "run: >-\n      npm publish\n      --provenance"]) {
    assert.match(releaseFindings(`jobs:\n  p:\n    ${run}\n`)[0].message, /no verification step/, run);
  }
});

test("a dry run, an echo, a step name, and an input's description publish nothing", () => {
  for (const line of [
    "run: cargo publish --workspace --dry-run",
    "run: npm publish --dry-run",
    'run: echo "then run npm publish"',
    "name: gh release create",
    "description: Whether to run npm publish afterwards",
    "env:\n      NOTE: gh release create v1",
  ]) {
    assert.deepEqual(releaseFindings(`jobs:\n  p:\n    ${line}\n`), [], line);
  }
});

test("a real publish beside an echo, or with a dry run that an input decides, is seen", () => {
  for (const line of ["run: echo publishing && npm publish", "run: npm publish ${{ inputs.dry && '--dry-run' || '' }}", "run: |\n      echo start\n      cargo publish"]) {
    assert.match(releaseFindings(`jobs:\n  p:\n    ${line}\n`)[0]?.message ?? "", /no attestation step/, line);
  }
});

test("every common way to publish is seen", () => {
  const sha = "0".repeat(40);
  for (const line of [
    "run: pnpm publish",
    "run: yarn publish",
    "run: npm  --silent publish",
    "run: uv publish",
    "run: twine upload dist/*",
    "run: docker push ghcr.io/o/r:1",
    "run: docker buildx build --push -t ghcr.io/o/r:1 .",
    "run: docker build -t x . --push",
    "run: gh release edit v1 --draft=false",
    `uses: docker/build-push-action@${sha}\n    with:\n      push: true`,
    `uses: ncipollo/release-action@${sha}`,
    `uses: softprops/action-gh-release@${sha}`,
  ]) {
    assert.match(releaseFindings(`jobs:\n  p:\n    ${line}\n`)[0]?.message ?? "", /no attestation step/, line);
  }
  // An image that is built and not pushed is not published.
  assert.deepEqual(releaseFindings(`jobs:\n  p:\n    uses: docker/build-push-action@${sha}\n    with:\n      push: false\n`), []);
});

test("attesters outside this plugin's own templates are known", () => {
  const sha = "0".repeat(40);
  const generator = `jobs:\n  a:\n    uses: slsa-framework/slsa-github-generator/.github/workflows/generator_generic_slsa3.yml@${sha}\n  v:\n    run: slsa-verifier verify-artifact x\n  p:\n    run: gh release create v1\n`;
  assert.deepEqual(releaseFindings(generator), []);
  // The PyPI action attests what it uploads; nothing here verifies it.
  assert.match(releaseFindings(`jobs:\n  p:\n    uses: pypa/gh-action-pypi-publish@${sha}\n`)[0].message, /no verification step/);
});

test("a job or a step named like an attestation proves nothing", () => {
  const text = "jobs:\n  attest-release:\n    run: true\n  sign-and-attest:\n    run: true\n  verify-gates:\n    name: gh attestation verify\n    needs: [attest-release, verify-attestation]\n    run: true\n  publish:\n    run: gh release create v1\n";
  assert.match(releaseFindings(text)[0].message, /no attestation step/);
});

test("a release split across workflows and local actions is read as one", () => {
  const sha = "0".repeat(40);
  const found = (all) => audit(repoOf({ ...goodFiles(), ...all }), { today }).findings.filter((finding) => finding.check === "release-attest").map((finding) => finding.path);
  const attested = `jobs:\n  a:\n    uses: actions/attest@${sha}\n  v:\n    run: gh attestation verify x --repo o/r\n`;
  const publish = ".github/workflows/publish.yml";
  // Called by the workflow that attests.
  assert.deepEqual(found({ [RELEASE]: `permissions: {}\non:\n  push:\n    tags: [v*]\n${attested}  p:\n    uses: ./${publish}\n`, [publish]: "permissions: {}\non:\n  workflow_call:\njobs:\n  p:\n    run: npm publish\n" }), []);
  // Started by the release that an attested workflow made.
  assert.deepEqual(found({ [RELEASE]: `permissions: {}\n${attested}`, [publish]: "permissions: {}\non:\n  release:\n    types: [published]\njobs:\n  p:\n    run: npm publish\n" }), []);
  // Calls a local workflow, or a local action, that attests and verifies.
  assert.deepEqual(found({ [RELEASE]: "permissions: {}\njobs:\n  a:\n    uses: ./.github/workflows/attest.yml\n  p:\n    run: gh release create v1\n", ".github/workflows/attest.yml": `permissions: {}\non:\n  workflow_call:\n${attested}` }), []);
  assert.deepEqual(found({ [RELEASE]: "permissions: {}\njobs:\n  p:\n    steps:\n      - uses: ./.github/actions/attest\n      - run: gh release create v1\n", ".github/actions/attest/action.yml": `runs:\n  steps:\n    - uses: actions/attest@${sha}\n    - run: gh attestation verify x --repo o/r\n` }), []);
  // A publishing workflow that starts by itself, and calls nothing, stands alone.
  assert.deepEqual(found({ [RELEASE]: `permissions: {}\n${attested}`, [publish]: "permissions: {}\non:\n  push:\n    tags: [v*]\njobs:\n  p:\n    run: npm publish\n" }), [publish]);
});

test("a release check that can only guess never fails the audit", () => {
  const report = audit(repoOf({ ...goodFiles(), [RELEASE]: "permissions: {}\njobs:\n  p:\n    run: gh release create v1\n" }), { today });
  assert.equal(report.required, 0);
  assert.equal(report.advice, 1);
});

test("an attestation step in a comment does not count", () => {
  const found = releaseFindings("jobs:\n  p:\n    # uses: actions/attest@x, then gh attestation verify\n    run: gh release create v1\n");
  assert.match(found[0].message, /no attestation step/);
});

test("a workflow that publishes nothing needs no attestation", () => {
  assert.deepEqual(releaseFindings("jobs:\n  build:\n    run: npm run build\n"), []);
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
