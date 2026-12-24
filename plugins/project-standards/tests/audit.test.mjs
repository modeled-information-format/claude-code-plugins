// Exceptions, the command line, and reading a real folder.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { audit, EXCEPTIONS_FILE, readExceptions } from "../skills/project-start/scripts/lib/audit.mjs";
import { HELP, main } from "../skills/project-start/scripts/lib/cli.mjs";
import { goodFiles, repoOf } from "./support.mjs";

const SCRIPT = fileURLToPath(new URL("../skills/project-start/scripts/audit.mjs", import.meta.url));
const work = mkdtempSync(join(tmpdir(), "project-standards-"));
after(() => rmSync(work, { recursive: true, force: true }));

function folder(name, files, git = true) {
  const root = join(work, name);
  mkdirSync(root, { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  if (git) execFileSync("git", ["-C", root, "init", "--quiet"]);
  return root;
}

function run(args, { tty = false, cwd = work } = {}) {
  const written = { stdout: "", stderr: "" };
  const stream = (name) => ({ isTTY: tty, write: (text) => (written[name] += text) });
  const code = main(args, { stdout: stream("stdout"), stderr: stream("stderr"), cwd, today: "2026-12-16" });
  return { code, ...written };
}

/** A good repository without its CONTRIBUTING.md, and the exceptions given. */
function excepting(...exceptions) {
  const files = { ...goodFiles(), [EXCEPTIONS_FILE]: JSON.stringify({ exceptions }) };
  delete files["CONTRIBUTING.md"];
  return files;
}

test("an exception moves a finding out of the count and keeps its reason", () => {
  const report = audit(repoOf(excepting({ check: "layout-contributing", reason: "Inherited." })), { today: "2026-12-16" });
  assert.equal(report.required, 0);
  assert.equal(report.excepted[0].reason, "Inherited.");
});

test("an exception holds through its last day and then ends", () => {
  const repo = repoOf(excepting({ check: "layout-contributing", reason: "Inherited.", expires: "2026-12-16" }));
  assert.equal(audit(repo, { today: "2026-12-16" }).required, 0);
  assert.equal(audit(repo, { today: "2026-12-17" }).required, 1);
});

test("an exception for one path leaves the others", () => {
  const files = excepting({ check: "shell-strict", path: "a.sh", reason: "Old." });
  Object.assign(files, { "CONTRIBUTING.md": "# Contributing\n", "a.sh": "#!/bin/bash\n", "b.sh": "#!/bin/bash\n" });
  const report = audit(repoOf(files), { today: "2026-12-16" });
  assert.deepEqual(report.findings.map((finding) => finding.path), ["b.sh"]);
});

for (const [what, text, words] of [
  ["broken JSON", "{", /not valid JSON/],
  ["no list", "{}", /'exceptions' list/],
  ["an unknown top key", '{"exceptions":[],"x":1}', /unknown key 'x'/],
  ["an entry that is not an object", '{"exceptions":[null]}', /not an object/],
  ["an unknown key", '{"exceptions":[{"check":"ci-pins","reason":"r","until":"x"}]}', /'until'/],
  ["an unknown check", '{"exceptions":[{"check":"nope","reason":"r"}]}', /'nope'/],
  ["no reason", '{"exceptions":[{"check":"ci-pins"}]}', /no reason/],
  ["a path that is not text", '{"exceptions":[{"check":"ci-pins","reason":"r","path":1}]}', /path/],
  ["a date that does not exist", '{"exceptions":[{"check":"ci-pins","reason":"r","expires":"2026-02-31"}]}', /expires/],
]) {
  test(`an exceptions file with ${what} is refused`, () => {
    assert.throws(() => readExceptions(repoOf({ [EXCEPTIONS_FILE]: text })), words);
  });
}

test("the output is text on a terminal and JSON elsewhere", () => {
  const root = folder("plain", { "README.md": "# x\n" });
  const text = run([root], { tty: true });
  assert.equal(text.code, 1);
  assert.match(text.stdout, /^Required \(\d+\)/);
  assert.equal(text.stderr, "");
  assert.equal(JSON.parse(run([root]).stdout).version, 1);
  assert.equal(JSON.parse(run([root, "--format", "json"], { tty: true }).stdout).version, 1);
});

test("text output lists exceptions and line numbers", () => {
  const root = folder("excepted", {
    ...excepting({ check: "layout-contributing", reason: "Inherited." }),
    ".github/workflows/b.yml": "permissions: {}\nx:\n  uses: o/r@v1\n",
  });
  const { stdout } = run([root, "--format", "pretty"]);
  assert.match(stdout, /Excepted: layout-contributing CONTRIBUTING\.md \(Inherited\.\)/);
  assert.match(stdout, /b\.yml:3: 'o\/r@v1'/);
});

test("decision records are looked for in the folders other checks skip", () => {
  const root = folder("skipped-folders", {
    ...goodFiles(),
    "vendor/lib/docs/decisions/0001-x.md": "# x\n",
    ".venv/pkg/adr/notes.md": "# x\n",
    "docs/adr/vendor/notes.md": "# x\n",
    "docs/adr/dist/out.md": "# x\n",
    "node_modules/pkg/docs/decisions/0001-x.md": "# x\n",
    "dist/docs/decisions/0001-x.md": "# x\n",
    "vendor/lib/tests/decisions/0001-x.md": "# x\n",
  });
  const found = (only) => JSON.parse(run([root, "--only", only]).stdout).findings.map((finding) => finding.path);
  assert.deepEqual(found("adr-folder"), [".venv/pkg/adr", "vendor/lib/docs/decisions"]);
  assert.deepEqual(found("adr-name"), ["docs/adr/dist/out.md", "docs/adr/vendor/notes.md"]);
  // Every other check still leaves those folders alone.
  assert.equal(run([root, "--only", "docs-"]).code, 0);
});

test("samples are not the project: test data, a plugin's eval data, and a skill's files for copying", () => {
  const broken = "#!/bin/bash\necho no strict mode\n";
  const root = folder("samples", {
    ...goodFiles(),
    "tests/fixtures/broken/build.sh": broken,
    "crates/a/tests/data/fixtures/x.sh": broken,
    "src/__fixtures__/x.sh": broken,
    "tests/fixtures/app/tsconfig.json": '{ "compilerOptions": { "strict": false } }',
    "plugins/p/.claude-plugin/plugin.json": "{}",
    "plugins/p/evals/case/files/src/tideTable.ts": "",
    "plugins/p/evals/case/files/build.sh": broken,
    "plugins/p/skills/docker/SKILL.md": "---\nname: docker\ndescription: x\n---\n",
    "plugins/p/skills/docker/assets/Dockerfile": "FROM scratch\n",
    "skills/shell/SKILL.md": "---\nname: shell\ndescription: x\n---\n",
    "skills/shell/assets/script.sh": broken,
    "testdata/pyproject.toml": "",
  });
  assert.deepEqual(JSON.parse(run([root, "--format", "json"]).stdout).findings, []);
  // The same script outside a sample folder is still a finding.
  writeFileSync(join(root, "scripts/broken.sh"), broken);
  assert.deepEqual(JSON.parse(run([root, "--only", "shell-"]).stdout).findings.map((finding) => finding.path), ["scripts/broken.sh"]);
});

test("a folder that is only named like a sample is the project's own code", () => {
  const broken = "#!/bin/bash\necho no strict mode\n";
  const root = folder("own-fixtures", {
    ...goodFiles(),
    "src/fixtures/schedule.sh": broken,
    "fixtures/list.sh": broken,
    "src/skills/archery/assets/build.sh": broken,
  });
  assert.deepEqual(JSON.parse(run([root, "--only", "shell-"]).stdout).findings.map((finding) => finding.path), ["fixtures/list.sh", "src/fixtures/schedule.sh", "src/skills/archery/assets/build.sh"]);
});

test("a folder named evals that is not a plugin's is the project's own code", () => {
  const root = folder("own-evals", { ...goodFiles(), "src/evals/run.sh": "#!/bin/bash\necho no strict mode\n", "evals/score.sh": "#!/bin/bash\necho\n" });
  assert.deepEqual(JSON.parse(run([root, "--only", "shell-"]).stdout).findings.map((finding) => finding.path), ["evals/score.sh", "src/evals/run.sh"]);
});

test("an environment file is reported in a sample folder too, but not in other people's code", () => {
  const root = folder("sample-env", {
    ...goodFiles(),
    "tests/fixtures/app/.env.production": "X=1\n",
    "skills/x/SKILL.md": "---\nname: x\ndescription: x\n---\n",
    "skills/x/assets/.env.local": "X=1\n",
    "tests/fixtures/.env.example": "X=\n",
    "vendor/lib/.env.local": "X=1\n",
  });
  assert.deepEqual(JSON.parse(run([root, "--only", "layout-env"]).stdout).findings.map((finding) => finding.path), ["skills/x/assets/.env.local", "tests/fixtures/app/.env.production"]);
});

test("the audit finds nothing in this plugin's own templates and eval files", () => {
  const root = folder("own", goodFiles());
  cpSync(fileURLToPath(new URL("..", import.meta.url)), join(root, "plugins/project-standards"), { recursive: true });
  assert.deepEqual(JSON.parse(run([root, "--format", "json"]).stdout).findings, []);
});

test("the repository's own name comes from its origin remote", () => {
  const sha = "0".repeat(40);
  const release = `permissions: {}\non: push\njobs:\n  r:\n    steps:\n      - uses: actions/attest@${sha}\n      - run: gh attestation verify /tmp/yq --repo mikefarah/yq\n      - run: gh release create v1\n`;
  const root = folder("named", { ...goodFiles(), ".github/workflows/release.yml": release });
  const found = () => JSON.parse(run([root, "--only", "release-attest", "--format", "json"]).stdout).findings.length;
  // With no remote, the audit cannot tell whose file is verified.
  assert.equal(found(), 0);
  for (const url of ["host.test:acme/tool.git", "https://github.com/acme/tool", "ssh://host.test:22/acme/tool.git"]) {
    spawnSync("git", ["-C", root, "remote", "remove", "origin"]);
    execFileSync("git", ["-C", root, "remote", "add", "origin", url]);
    assert.equal(found(), 1, url);
  }
  execFileSync("git", ["-C", root, "remote", "set-url", "origin", "https://github.com/mikefarah/yq.git"]);
  assert.equal(found(), 0);
  execFileSync("git", ["-C", root, "remote", "set-url", "origin", "nowhere"]);
  assert.equal(found(), 0);
});

test("a good repository exits 0, read from the current folder", () => {
  assert.equal(run([], { cwd: folder("good", goodFiles()) }).code, 0);
});

test("help goes to standard output", () => {
  assert.deepEqual(run(["--help"]), { code: 0, stdout: HELP, stderr: "" });
});

for (const [what, args, words] of [
  ["an unknown option", ["--fix"], /--fix/],
  ["a missing value", ["--format"], /needs a value/],
  ["an unknown format", ["--format", "xml"], /pretty or json/],
  ["an unknown check", ["--only", "zzz"], /zzz/],
  ["two repositories", ["a", "b"], /'b'/],
]) {
  test(`${what} is a usage problem`, () => {
    const { code, stdout, stderr } = run(args);
    assert.equal(code, 2);
    assert.equal(stdout, "");
    const problem = JSON.parse(stderr);
    assert.match(problem.detail, words);
    assert.equal(problem.exit_code, 2);
  });
}

test("a folder that is missing or not a repository is an input problem", () => {
  const missing = run([join(work, "nowhere")], { tty: true });
  assert.equal(missing.code, 4);
  assert.match(missing.stderr, /^Error: .*\n {2}Fix: /);
  // Git searches upward, so this holds only outside any repository.
  assert.equal(run([folder("not-git", {}, false)]).code, 4);
});

test("an exceptions file that is not valid is an input problem", () => {
  assert.equal(run([folder("bad-exceptions", { [EXCEPTIONS_FILE]: "{" })]).code, 4);
});

test("an unexpected failure is an internal problem", () => {
  const io = { stdout: { write: () => { throw new Error("boom"); } }, stderr: { write() {} }, cwd: work, today: "2026-12-16" };
  assert.equal(main(["--help"], io), 70);
});

test("ignored and deleted files are not read, and links are not followed", () => {
  const root = folder("links", { ".gitignore": ".env\n", ".env": "X=1\n", "gone.sh": "#!/bin/bash\n", "secret.txt": "#!/bin/bash\n" });
  execFileSync("git", ["-C", root, "add", "."]);
  unlinkSync(join(root, "gone.sh"));
  symlinkSync(join(root, "secret.txt"), join(root, "link.sh"));
  const { findings } = JSON.parse(run([root]).stdout);
  assert.deepEqual(findings.filter((finding) => ["shell-strict", "layout-env-file"].includes(finding.check)), []);
});

test("a program named in the repository's Git settings is not run", () => {
  const root = folder("fsmonitor", { "README.md": "" });
  const marker = join(work, "ran");
  execFileSync("git", ["-C", root, "config", "core.fsmonitor", `touch ${marker}; echo`]);
  run([root]);
  assert.equal(existsSync(marker), false);
});

test("a tracked folder that became a file counts as deleted", () => {
  const root = folder("swapped", { "a/b.sh": "#!/bin/bash\n" });
  execFileSync("git", ["-C", root, "add", "."]);
  rmSync(join(root, "a"), { recursive: true });
  writeFileSync(join(root, "a"), "");
  assert.equal(run([root]).code, 1);
});

test("a file that cannot be read is an input problem", { skip: process.getuid?.() === 0 }, () => {
  const root = folder("locked", { "README.md": "", "CHANGELOG.md": "# Changelog\n" });
  chmodSync(join(root, "CHANGELOG.md"), 0o000);
  const { code, stderr } = run([root]);
  assert.equal(code, 4);
  assert.match(JSON.parse(stderr).detail, /'CHANGELOG\.md'/);
});

test("the script itself runs", () => {
  const { status, stdout } = spawnSync(process.execPath, [SCRIPT, folder("script", goodFiles())], { encoding: "utf8" });
  assert.equal(status, 0);
  assert.equal(JSON.parse(stdout).required, 0);
});
