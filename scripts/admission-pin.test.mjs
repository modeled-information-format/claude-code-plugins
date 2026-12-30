// Catalog admission holds a pinned commit to the release that it verifies.
//
// The check itself lives in the shared action. This test gets the action at the commit
// that catalog-admission.yml pins, and runs it on invented catalogs with a stand-in for
// `gh`. So it also fails when the workflow pins a commit without the check. It treats the
// script inside the shared manifest review in the same way.
// It needs Python and an authenticated `gh`. Run: node --test scripts/admission-pin.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test, { after } from "node:test";

const ACTION = "modeled-information-format/.github/.github/actions/plugin-catalog-update";
const RELEASED = "1".repeat(40);
const OTHER = "2".repeat(40);

// The tags v1.2.3 and v1.2.4 exist, and point to the same commit. Each release has one
// attested artifact; the one of v1.2.4 was built from another commit.
const GH = `#!/bin/sh
args="$*"
case "$args" in
  "api repos/acme/widgets/commits/refs/tags/v1.2."[34]" "*) echo ${RELEASED} ;;
  "release download v1.2.3 "*" --dir "*) echo invented > "\${args##* --dir }/${RELEASED}" ;;
  "release download v1.2.4 "*" --dir "*) echo invented > "\${args##* --dir }/${OTHER}" ;;
  "attestation verify "*" --source-digest "*)
    wanted="\${args##* --source-digest }"
    [ "\${wanted%% *}" = "$(basename "$3")" ] && echo "[]" ;;
  "attestation verify "*) echo "[]" ;;
  *) echo "not found: $args" >&2; exit 1 ;;
esac
`;

const SOURCES = [
  { source: "github", repo: "acme/widgets" },
  { source: "url", url: "https://github.com/acme/widgets.git" },
  { source: "git-subdir", url: "https://github.com/acme/widgets.git", path: "plugin" },
];

const workflow = readFileSync(new URL("../.github/workflows/catalog-admission.yml", import.meta.url), "utf8");
const step = new RegExp(`uses: ${ACTION.replaceAll(".", "\\.")}@([0-9a-f]{40})\\b.*\\n +with:\\n +mode: verify\\n`);
const commit = step.exec(workflow)?.[1];
assert.ok(commit, "catalog-admission.yml does not run the action in verify mode at a full commit SHA");

const dir = mkdtempSync(join(tmpdir(), "admission-pin-"));
after(() => rmSync(dir, { recursive: true }));
const [owner, repo, ...path] = ACTION.split("/");
/** A file of the shared repository at a commit. */
const shared = (file, ref) => execFileSync("gh", [
  "api", "-H", "Accept: application/vnd.github.raw+json", `repos/${owner}/${repo}/contents/${file}?ref=${ref}`,
], { encoding: "utf8" });
const engine = join(dir, "catalog_update.py");
writeFileSync(engine, shared(`${path.join("/")}/catalog_update.py`, commit));
mkdirSync(join(dir, "bin"));
writeFileSync(join(dir, "bin", "gh"), GH, { mode: 0o755 });

// A Git hook sets GIT_DIR and GIT_INDEX_FILE, which would point Git at this repository.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
env.PATH = join(dir, "bin") + delimiter + env.PATH;
const git = (...args) => execFileSync("git", ["-C", dir, ...args], { env });
git("init", "--quiet"); // a marketplace is a Git checkout

/** Run admission on a catalog with this one entry. */
function admit(source, marketplace = "acme/marketplace") {
  const catalog = join(dir, "marketplace.json");
  writeFileSync(catalog, JSON.stringify({ plugins: [{ name: "widgets", source }] }));
  return spawnSync(
    "python3",
    [engine, "--mode", "verify", "--repo", marketplace, "--marketplace", catalog],
    { encoding: "utf8", env },
  );
}

for (const source of SOURCES) {
  test(`${source.source}: the commit of the release is admitted`, () => {
    const run = admit({ ...source, ref: "v1.2.3", sha: RELEASED });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /acme\/widgets@v1\.2\.3 attestations verified/);
  });

  test(`${source.source}: another commit is refused`, () => {
    const run = admit({ ...source, ref: "v1.2.3", sha: OTHER });
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, new RegExp(`points to ${RELEASED}, but the entry pins ${OTHER}`));
  });
}

test("an artifact built from another commit is refused", () => {
  const run = admit({ ...SOURCES[0], ref: "v1.2.4", sha: RELEASED });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /failed verification/);
});

test("an entry for the marketplace's own repository is held to its release", () => {
  const refused = admit({ ...SOURCES[0], ref: "v1.2.3", sha: OTHER }, "acme/widgets");
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  const admitted = admit({ ...SOURCES[0], ref: "v1.2.3", sha: RELEASED }, "acme/widgets");
  assert.equal(admitted.status, 0, admitted.stdout + admitted.stderr);
  assert.match(admitted.stdout, /attestations verified/);
});

test("a repo and a url of different repositories are refused", () => {
  for (const url of ["https://github.com/acme/other.git", "https://git.example/acme/widgets.git"]) {
    const run = admit({ source: "url", repo: "acme/widgets", url, ref: "v1.2.3", sha: RELEASED });
    assert.equal(run.status, 1, run.stdout + run.stderr);
  }
});

test("a source type that cannot be verified is refused", () => {
  for (const source of [{ source: "npm", package: "widgets" }, { source: "archive", url: "https://files.example/w.zip" },
    { source: "command", command: "widgets path" }, { source: "invented" }]) {
    const run = admit(source);
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, /cannot be verified/);
  }
});

test("a plugin stored in the marketplace is admitted", () => {
  const run = admit("./plugins/widgets");
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test("a plugin stored in a marketplace with a submodule is refused", () => {
  git("update-index", "--add", "--cacheinfo", `160000,${OTHER},elsewhere`);
  try {
    const local = admit("./plugins/widgets");
    assert.equal(local.status, 1, local.stdout + local.stderr);
    assert.match(local.stdout, /has the submodule elsewhere/);
    const external = admit({ ...SOURCES[0], ref: "v1.2.3", sha: RELEASED });
    assert.equal(external.status, 0, external.stdout + external.stderr);
  } finally {
    git("update-index", "--force-remove", "elsewhere");
  }
});

for (const name of ["quality-gates.yml", "release.yml"]) {
  test(`${name}: the manifest review reports a source type that cannot be verified`, () => {
    const caller = readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8");
    const file = ".github/workflows/reusable-manifest-review.yml";
    const pin = new RegExp(`uses: ${owner}/${repo}/${file}@([0-9a-f]{40})\\b`.replaceAll(".", "\\.")).exec(caller)?.[1];
    assert.ok(pin, `${name} does not call the manifest review at a full commit SHA`);
    const script = /<<'PY'\n([^]*?)\n +PY\n/.exec(shared(file, pin))[1].replace(/^ {10}/gm, "");
    writeFileSync(join(dir, "review.py"), script);
    const root = join(dir, "review");
    mkdirSync(join(root, ".claude-plugin"), { recursive: true });
    writeFileSync(join(root, ".claude-plugin", "marketplace.json"), JSON.stringify({
      name: "m", owner: { name: "o" },
      plugins: [{ name: "local", source: "./plugins/local" }, ...["npm", "archive", "command"].map((source) => ({ name: source, source: { source } }))],
    }));
    const run = spawnSync("python3", [join(dir, "review.py"), root], { encoding: "utf8", env });
    assert.equal(run.status, 0, run.stderr);
    const findings = JSON.parse(run.stdout).runs[0].results.map((result) => result.message.text);
    assert.deepEqual(findings.map((text) => /source type '(\w+)'/.exec(text)?.[1]), ["npm", "archive", "command"]);
  });
}

test("a tag that does not exist is refused", () => {
  const run = admit({ ...SOURCES[0], ref: "v9.9.9", sha: RELEASED });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /could not read the commit of tag v9\.9\.9/);
});
