// Catalog admission holds a pinned commit to the release that it verifies.
//
// The check itself lives in the shared action. This test gets the action at the commit
// that catalog-admission.yml pins, and runs it on invented catalogs with a stand-in for
// `gh`. So it also fails when the workflow pins a commit without the check.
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

// Every release has one attested artifact. The tag v1.2.3 is the only one that exists.
const GH = `#!/bin/sh
args="$*"
case "$args" in
  "api repos/acme/widgets/commits/refs/tags/v1.2.3 "*) echo ${RELEASED} ;;
  "release download "*" --dir "*) echo invented > "\${args##* --dir }/widgets.tar.gz" ;;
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
const engine = join(dir, "catalog_update.py");
writeFileSync(engine, execFileSync("gh", [
  "api", "-H", "Accept: application/vnd.github.raw+json",
  `repos/${owner}/${repo}/contents/${path.join("/")}/catalog_update.py?ref=${commit}`,
]));
mkdirSync(join(dir, "bin"));
writeFileSync(join(dir, "bin", "gh"), GH, { mode: 0o755 });

/** Run admission on a catalog with this one entry. */
function admit(source) {
  const catalog = join(dir, "marketplace.json");
  writeFileSync(catalog, JSON.stringify({ plugins: [{ name: "widgets", source }] }));
  return spawnSync(
    "python3",
    [engine, "--mode", "verify", "--repo", "acme/marketplace", "--marketplace", catalog],
    { encoding: "utf8", env: { ...process.env, PATH: join(dir, "bin") + delimiter + process.env.PATH } },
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

test("a tag that does not exist is refused", () => {
  const run = admit({ ...SOURCES[0], ref: "v9.9.9", sha: RELEASED });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /could not read the commit of tag v9\.9\.9/);
});
