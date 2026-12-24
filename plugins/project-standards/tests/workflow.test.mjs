// The release check reads a workflow as YAML that holds steps, and a step's
// script as shell commands. These tests hold it to that: what is a command
// counts, and what only looks like one does not.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { audit } from "../skills/project-start/scripts/lib/audit.mjs";
import { usesRefs } from "../skills/project-start/scripts/lib/checks.mjs";
import { commandFacts, parseYaml, releaseFacts, shellCommands, stepsOf } from "../skills/project-start/scripts/lib/workflow.mjs";
import { goodFiles, repoOf } from "./support.mjs";

const today = new Date("2026-12-24T00:00:00Z");
const SHA = "0".repeat(40);
const RELEASE = ".github/workflows/release.yml";
const ATTEST = `- uses: actions/attest-build-provenance@${SHA}`;
const VERIFY = "- run: gh attestation verify x --repo o/r";

/** A workflow with one job, whose steps are given as YAML list items. */
function workflow(steps, { on = "push:\n    tags: [v*]", head = "" } = {}) {
  const body = steps.flatMap((step) => step.split("\n")).map((line) => `      ${line}`);
  return ["permissions: {}", head, "on:", `  ${on}`, "jobs:", "  release:", "    runs-on: ubuntu-latest", "    steps:", ...body, ""].filter((line) => line !== "").join("\n");
}

/** The release findings for a repository that holds these extra files. */
function findings(files) {
  return audit(repoOf({ ...goodFiles(), ...files }), { today }).findings.filter((finding) => finding.check === "release-attest");
}
const messages = (...steps) => findings({ [RELEASE]: workflow(steps) }).map((finding) => finding.message);
const NO_ATTEST = [/no attestation step for it is visible/];
const NO_VERIFY = [/no verification step for it is visible/];
function expect(actual, patterns, label) {
  assert.equal(actual.length, patterns.length, `${label}: ${JSON.stringify(actual)}`);
  patterns.forEach((pattern, index) => assert.match(actual[index], pattern, label));
}

test("YAML: mappings, sequences, scalars, and comments", () => {
  const doc = parseYaml(
    [
      "---",
      "# a comment",
      'name: "Release: now" # trailing',
      "single: 'it''s'",
      "plain: a value # comment",
      "empty:",
      "on:",
      "  push:",
      "    tags: [v*]",
      "list:",
      "- one",
      "- 'two'",
      "nested:",
      "  - name: first",
      "    with:",
      "      key: value",
      "  - second",
      "  -",
      "    name: third",
      "long: first",
      "  second",
      'quoted: "first',
      '  second"',
      "flow: [a,",
      "  b]",
      "url: http://example.test/x",
    ].join("\n"),
  );
  assert.equal(doc.name, "Release: now");
  assert.equal(doc.single, "it's");
  assert.equal(doc.plain, "a value");
  assert.equal(doc.empty, null);
  assert.deepEqual(doc.on, { push: { tags: ["v*"] } });
  assert.deepEqual(doc.list, ["one", "two"]);
  assert.deepEqual(doc.nested, [{ name: "first", with: { key: "value" } }, "second", { name: "third" }]);
  assert.equal(doc.long, "first second");
  assert.equal(doc.quoted, "first second");
  assert.deepEqual(doc.flow, ["a", "b"]);
  assert.equal(doc.url, "http://example.test/x");
});

test("YAML: block scalars, literal and folded, with any header", () => {
  const doc = parseYaml(
    ["a: |", "  one # kept", "", "  two", "b: >-", "  one", "  two", "", "  three", "c: |2 # a comment", "  x", "d: |+", "  y", "", "e: |", "f: >", "  one", "    indented", "  two", 'g: "a \\"b\\" \\n c"', "h: \"unclosed", "i: 'unclosed"].join("\n"),
  );
  assert.equal(doc.a, "one # kept\n\ntwo");
  assert.equal(doc.b, "one two\n\nthree");
  assert.equal(doc.c, "x");
  assert.equal(doc.d, "y");
  assert.equal(doc.e, "");
  assert.equal(doc.f, "one\n  indented\ntwo");
  assert.equal(doc.g, 'a "b" \n c');
  assert.equal(doc.h, '"unclosed');
  assert.equal(doc.i, "'unclosed");
});

test("YAML: flow collections, and text that only looks like one", () => {
  const doc = parseYaml(
    [
      "with: { build-mode: none, languages: 'actions, more', \"k\": \"a: b\", bare, empty: , token: ${{ secrets.T }} } # note",
      "list: [a, [b, c], {d: e}, 'f # g', ~]",
      "none: []",
      "open: [a, b",
      "bad: {a: b] ",
      "junk: [a] b",
      "quote: ['never closed]",
      "late: {a",
      "hash: a#b 'c # d' # e",
      "script: |",
      "  printf '%s\\t%s' a b\tc",
    ].join("\n"),
  );
  assert.deepEqual(doc.with, { "build-mode": "none", languages: "actions, more", k: "a: b", bare: null, empty: null, token: "${{ secrets.T }}" });
  assert.deepEqual(doc.list, ["a", ["b", "c"], { d: "e" }, "f # g", null]);
  assert.deepEqual(doc.none, []);
  assert.equal(doc.open, "[a, b");
  assert.equal(doc.bad, "{a: b]");
  assert.equal(doc.junk, "[a] b");
  assert.equal(doc.quote, "['never closed]");
  assert.equal(doc.late, "{a");
  assert.equal(doc.hash, "a#b 'c # d'");
  assert.equal(doc.script, "printf '%s\\t%s' a b\tc");
});

test("YAML: text that is not a document reads as nothing", () => {
  assert.equal(parseYaml(""), null);
  assert.equal(parseYaml("# only a comment\n"), null);
  assert.equal(parseYaml("a: 1\n    stray text under nothing\nb: 2\n: x\n"), null);
  assert.equal(parseYaml("just a word\n"), null);
  assert.deepEqual(parseYaml("- a\n- b\n"), ["a", "b"]);
  assert.deepEqual(parseYaml("a:\n\tb: 1\n"), { a: { b: "1" } });
});

test("shell: words, quotes, comments, and what ends a command", () => {
  assert.deepEqual(shellCommands("npm publish"), [["npm", "publish"]]);
  assert.deepEqual(shellCommands("a && b || c; d | e & f\ng"), [["a"], ["b"], ["c"], ["d"], ["e"], ["f"], ["g"]]);
  assert.deepEqual(shellCommands('gh release edit v1 --notes "fixes #3; see \\"x\\"" --draft=false # done'), [["gh", "release", "edit", "v1", "--notes", 'fixes #3; see "x"', "--draft=false"]]);
  assert.deepEqual(shellCommands("echo 'a && b' c\\ d e#f"), [["echo", "a && b", "c d", "e#f"]]);
  assert.deepEqual(shellCommands("npm publish \\\n  --provenance"), [["npm", "publish", "--provenance"]]);
  assert.deepEqual(shellCommands("npm publish ${{ inputs.dry && '--dry-run' || '' }}"), [["npm", "publish", "EXPRESSION"]]);
  assert.deepEqual(shellCommands("x=$(npm publish)"), [["x=$"], ["npm", "publish"]]);
  assert.deepEqual(shellCommands("echo 'never closed"), [["echo", "never closed"]]);
  assert.deepEqual(shellCommands("read -r -d '' f \"\" x"), [["read", "-r", "-d", "", "f", "", "x"]]);
  assert.deepEqual(shellCommands('echo "a \\$b \\n" \'c \\$d\''), [["echo", "a $b \\n", "c \\$d"]]);
  assert.deepEqual(shellCommands('echo "never closed \\'), [["echo", "never closed \\"]]);
  assert.deepEqual(shellCommands("a <<< word\nb < file"), [["a", "<<<", "word"], ["b", "<", "file"]]);
});

test("shell: the body of a here-document is data", () => {
  assert.deepEqual(shellCommands("cat <<EOF > notes\nnpm publish\nEOF\ntrue"), [["cat", ">", "notes"], ["true"]]);
  assert.deepEqual(shellCommands("cat <<-'END'\n\tgh release create v1\n\tEND\ntrue"), [["cat"], ["true"]]);
  assert.deepEqual(shellCommands("cat <<EOF\nnever ended"), [["cat"]]);
});

test("a release that attests, verifies, and publishes has no finding", () => {
  const central = "o/central/.github/workflows";
  for (const steps of [
    [ATTEST, VERIFY, "- run: gh release create v1"],
    [`- uses: sigstore/gh-action-sigstore-python@${SHA}`, "- run: cosign verify-blob x", "- run: python3 -m twine upload dist/*"],
    ["- run: cosign sign-blob x", "- run: cosign verify-blob x", "- run: uv publish"],
    ["- run: cosign attest --predicate p x", "- run: slsa-verifier verify-artifact x", "- run: docker push ghcr.io/o/r:1"],
    ["- run: npm publish --provenance", "- run: npm audit signatures"],
    [ATTEST, "- run: gh release verify-asset v1 x", "- run: gh release upload v1 x"],
    [ATTEST, "- run: gh release verify v1", "- run: gh release edit v1 --draft=false"],
  ]) {
    expect(messages(...steps), [], steps.join(" / "));
  }
  // Central workflows, called as jobs.
  const jobs = `permissions: {}\non: push\njobs:\n  a:\n    uses: ${central}/sign-and-attest.yml@${SHA}\n  v:\n    uses: ${central}/verify-attestation.yml@${SHA}\n  p:\n    steps:\n      - run: cargo publish\n`;
  assert.deepEqual(findings({ [RELEASE]: jobs }), []);
  const generator = `permissions: {}\non: [push]\njobs:\n  a:\n    uses: slsa-framework/slsa-github-generator/.github/workflows/generator_generic_slsa3.yml@${SHA}\n  p:\n    steps:\n      - run: slsa-verifier verify-artifact x\n      - uses: softprops/action-gh-release@${SHA}\n`;
  assert.deepEqual(findings({ [RELEASE]: generator }), []);
});

test("every way to publish is seen", () => {
  for (const step of [
    "- run: gh release create v1",
    "- run: gh --repo o/r release upload v1 x",
    "- run: gh release edit v1 --draft=false",
    "- run: npm publish",
    "- run: npm --workspace pkg publish",
    "- run: pnpm publish",
    "- run: yarn npm publish",
    "- run: cargo publish --workspace",
    "- run: uv publish",
    "- run: twine upload dist/*",
    "- run: python -m twine upload dist/*",
    "- run: sudo -E npm publish",
    "- run: NODE_AUTH_TOKEN=x npm publish",
    "- run: /usr/bin/docker push ghcr.io/o/r:1",
    "- run: docker image push ghcr.io/o/r:1",
    "- run: podman push ghcr.io/o/r:1",
    "- run: docker buildx build --push --provenance=false -t ghcr.io/o/r:1 .",
    "- run: docker build -t x . --provenance=false --output type=registry",
    "- run: echo y | npm publish",
    "- run: echo publishing && npm publish",
    "- run: if true; then npm publish; fi",
    "- run: (cd pkg && npm publish)",
    "- run: cargo publish $FLAGS --dry-run=false",
    "- run: npm publish ${{ inputs.dry && '--dry-run' || '' }}",
    "- run: |\n    echo start\n    cargo publish",
    "- run: | # the publish\n    npm publish",
    '- run: |\n    gh release edit v1 --notes "fixes #3" --draft=false',
    "- run: >\n    cargo publish --dry-run\n\n    cargo publish",
    "- run: gh release edit v1 --draft false",
    "- run: sudo -u deploy npm publish",
    "- run: timeout 60 npm publish",
    "- run: timeout -s KILL 5m env -u HOME npm publish",
    "- run: find . -name '*.tgz' | xargs -n 1 npm publish",
    "- run: nice -n 5 npx -y pnpm -r publish",
    "- run: pipx run twine upload dist/*",
    "- run: yarn workspace pkg npm publish",
    "- run: yarn publish",
    "- run: cargo +nightly publish -p crate",
    "- run: |\n    mask=$((1 << shift))\n    npm publish",
    "- run: docker compose -f c.yml push",
    "- run: docker --config c push x",
    "- run: docker manifest push x",
    "- run: docker buildx bake --push --provenance=false",
    "- run: docker build -o type=registry --provenance false -t x .",
    "- run: docker build --output=type=image,push=true --provenance=false -t x .",
    // A dry run or a draft that a variable or an input decides may be real.
    "- run: npm publish --dry-run=${{ inputs.dry_run }}",
    "- run: cargo publish --dry-run=$DRY",
    "- run: gh release create v1 --draft=${{ inputs.draft }}",
    `- uses: softprops/action-gh-release@${SHA}\n  with:\n    draft: \${{ inputs.draft }}`,
    // Tools run through a package manager, and their own actions.
    "- run: pnpm exec changeset publish",
    "- run: pnpm changeset publish",
    "- run: yarn changeset publish",
    "- run: pnpm dlx lerna publish",
    "- run: npm exec -- lerna publish",
    "- run: bunx changeset publish",
    "- run: uv run twine upload dist/*",
    "- run: uvx twine upload dist/*",
    "- run: uv tool run twine upload dist/*",
    "- run: poetry run twine upload dist/*",
    "- run: yarn workspaces foreach -A npm publish",
    "- run: bun publish",
    `- uses: goreleaser/goreleaser-action@${SHA}\n  with:\n    args: release --clean`,
    `- uses: changesets/action@${SHA}\n  with:\n    publish: pnpm changeset publish`,
    // A comment that ends with a backslash does not swallow the next line.
    "- run: |\n    # publish to the registry \\\n    npm publish",
    "- run: |\n    echo a\\\\\n    npm publish",
    '- run: |\n    echo "a \\\n    b"; npm \\\n    publish',
    "- run: poetry publish",
    "- run: hatch publish",
    "- run: maturin upload dist/*",
    "- run: gem push x.gem",
    "- run: helm push chart.tgz oci://r",
    "- run: goreleaser release --clean",
    "- run: npm publish --provenance false",
    "- run: gh release create v1\n  env:\n    NPM_CONFIG_PROVENANCE: true",
    "- run: cargo publish\n  env:\n    NPM_CONFIG_PROVENANCE: true",
    `- uses: softprops/action-gh-release@${SHA}`,
    `- uses: Softprops/Action-GH-Release@${SHA}`,
    `- uses: ncipollo/release-action@${SHA}`,
    `- uses: ncipollo/release-action@${SHA}\n  with:\n    draft: false`,
    `- uses: pypa/gh-action-pypi-publish@${SHA}\n  with:\n    password: \${{ secrets.PYPI_TOKEN }}`,
    `- uses: docker/build-push-action@${SHA}\n  with:\n    outputs: type=registry\n    provenance: false`,
    `- uses: docker/bake-action@${SHA}\n  with:\n    push: true\n    provenance: false`,
    `- uses: docker/build-push-action@${SHA}\n  with:\n    push: true\n    provenance: false`,
    `- uses: docker/build-push-action@${SHA}\n  with:\n    push: \${{ github.event_name != 'pull_request' }}\n    provenance: false`,
  ]) {
    expect(messages(step), NO_ATTEST, step);
  }
});

test("what only names a publish, publishes nothing", () => {
  for (const step of [
    "- run: cargo publish --workspace --dry-run",
    "- run: cargo publish -n",
    "- run: npm publish --dry-run",
    '- run: echo "then run npm publish"',
    "- run: printf 'gh release create v1'",
    "- run: npm run publish",
    "- run: npm install publish",
    "- run: gh release create v1 --draft",
    "- run: gh release create v1 -d --generate-notes",
    "- run: gh release edit v1 --draft",
    "- run: gh release edit v1 --notes x",
    "- run: gh release view v1",
    "- run: cargo build --features publish",
    "- run: cargo check -p publish",
    "- run: uv pip install publish",
    "- run: npm pack publish",
    "- run: yarn add publish",
    "- run: docker build --label push=true .",
    "- run: docker buildx bake",
    "- run: goreleaser release --snapshot",
    "- run: goreleaser release --skip=publish --clean",
    "- run: goreleaser release --skip validate,publish",
    "- run: gh release create v1 -dp",
    "- run: npm publish --dry-run=true",
    "- run: pnpm exec",
    "- run: pnpm run changeset",
    "- run: uv run",
    `- uses: goreleaser/goreleaser-action@${SHA}\n  with:\n    args: release --snapshot`,
    `- uses: goreleaser/goreleaser-action@${SHA}`,
    `- uses: changesets/action@${SHA}`,
    `- uses: changesets/action@${SHA}\n  with:\n    publish: pnpm run build`,
    // A here-document ends at its tag alone, not at an indented copy of it.
    "- run: |\n    cat <<EOF\n    x\n      EOF\n    npm publish\n    EOF",
    "- run: |\n    cat <<-EOF\n    \tnpm publish\n    \tEOF",
    "- run: poetry publish --dry-run",
    "- run: |\n    cat <<\\EOF > NOTES.md\n    npm publish\n    EOF",
    "- run: timeout 60",
    `- uses: softprops/action-gh-release@${SHA}\n  with:\n    draft: true`,
    `- uses: ncipollo/release-action@${SHA}\n  with:\n    draft: true`,
    "- run: docker build -t x .",
    "- run: 'true # npm publish'",
    "- run: |\n    # npm publish\n    true",
    "- run: |\n    cat <<EOF > notes.md\n    npm publish\n    EOF",
    "- name: gh release create\n  run: true",
    "- run: true\n  env:\n    NOTE: gh release create v1",
    `- uses: docker/build-push-action@${SHA}\n  with:\n    push: false`,
    `- uses: docker/build-push-action@${SHA}`,
    `- uses: actions/checkout@${SHA}\n  with:\n    ref: npm publish`,
  ]) {
    expect(messages(step), [], step);
  }
  const described = "permissions: {}\non:\n  workflow_dispatch:\n    inputs:\n      go:\n        description: Whether to run npm publish afterwards\njobs:\n  test:\n    steps:\n      - run: npm test\n";
  assert.deepEqual(findings({ [RELEASE]: described }), []);
});

test("every way to attest is seen, and none of them verifies", () => {
  for (const steps of [
    [ATTEST, "- run: gh release create v1"],
    ["- run: cosign sign x", "- run: docker push x"],
    ["- run: npm publish --provenance --access public"],
    ["- run: |\n    npm publish \\\n      --provenance"],
    ["- run: >-\n    npm publish\n    --provenance"],
    ["- run: NPM_CONFIG_PROVENANCE=true npm publish"],
    ["- run: npm publish\n  env:\n    NPM_CONFIG_PROVENANCE: true"],
    ["- run: docker buildx build --push --provenance=mode=max -t x ."],
    ["- run: docker buildx build --push --sbom=true -t x ."],
    ["- run: docker buildx build --push --attest type=sbom -t x ."],
    [`- uses: docker/build-push-action@${SHA}\n  with:\n    push: true`],
    [`- uses: docker/build-push-action@${SHA}\n  with:\n    push: true\n    provenance: mode=max\n    sbom: true`],
    [`- uses: docker/build-push-action@${SHA}\n  with:\n    push: true\n    provenance: false\n    sbom: true`],
    [`- uses: pypa/gh-action-pypi-publish@${SHA}`],
    [`- uses: Actions/Attest@${SHA}`, "- run: gh release create v1"],
    // BuildKit attests an image it pushes unless told not to, by command or by action.
    ["- run: docker buildx build --push -t ghcr.io/o/r:1 ."],
    ["- run: docker build -t x . --output type=registry"],
    // npm provenance, switched on by any means that reaches the publish.
    ['- run: |\n    { echo "NPM_CONFIG_PROVENANCE=true"; } >> "$GITHUB_ENV"', "- run: npm publish"],
    ['- run: |\n    cat >> "$GITHUB_ENV" <<EOF\n    NPM_CONFIG_PROVENANCE=true\n    EOF', "- run: npm publish"],
    ["- run: echo NPM_CONFIG_PROVENANCE=true | tee -a $GITHUB_ENV", "- run: npm publish"],
    ["- run: echo 'provenance=true' >> .npmrc", "- run: npm publish"],
    ["- run: |\n    echo 'provenance=true' >> ~/.npmrc\n    npm publish"],
    [`- uses: changesets/action@${SHA}\n  with:\n    publish: pnpm changeset publish\n  env:\n    NPM_CONFIG_PROVENANCE: true`],
    ["- run: |\n    export NPM_CONFIG_PROVENANCE=true\n    npm publish"],
    ["- run: |\n    NPM_CONFIG_PROVENANCE=true\n    npm publish"],
    ['- run: echo "NPM_CONFIG_PROVENANCE=true" >> "$GITHUB_ENV"', "- run: npm publish"],
    ["- run: docker buildx bake --push --sbom=true"],
    [`- uses: docker/build-push-action@${SHA}\n  with:\n    push: true\n    provenance: false\n    attests: type=sbom`],
  ]) {
    expect(messages(...steps), NO_VERIFY, steps.join(" / "));
  }
  // Turned off, each is no attestation.
  expect(messages("- run: npm publish --provenance=false"), NO_ATTEST, "flag off");
  expect(messages("- run: NPM_CONFIG_PROVENANCE=false npm publish"), NO_ATTEST, "variable off");
  expect(messages("- run: npm publish\n  env:\n    NPM_CONFIG_PROVENANCE: false"), NO_ATTEST, "env off");
  expect(messages(`- uses: pypa/gh-action-pypi-publish@${SHA}\n  with:\n    attestations: false`), NO_ATTEST, "PyPI off");
  expect(messages("- run: docker buildx build --push --provenance=false -t x ."), NO_ATTEST, "BuildKit off");
  expect(messages("- run: |\n    export NPM_CONFIG_PROVENANCE=false\n    npm publish"), NO_ATTEST, "exported off");
  expect(messages("- run: |\n    export OTHER=true PATH=x\n    npm publish"), NO_ATTEST, "another variable");
  expect(messages('- run: echo "OTHER=1" >> "$GITHUB_ENV"', "- run: npm publish"), NO_ATTEST, "another variable left");
  // The step's own env wins over what an earlier step left.
  expect(messages('- run: echo "NPM_CONFIG_PROVENANCE=true" >> "$GITHUB_ENV"', "- run: npm publish\n  env:\n    NPM_CONFIG_PROVENANCE: false"), NO_ATTEST, "step env wins");
  // And what a step left wins over the job's env.
  const leftWins = 'permissions: {}\non: push\njobs:\n  a:\n    env:\n      NPM_CONFIG_PROVENANCE: false\n    steps:\n      - run: echo "NPM_CONFIG_PROVENANCE=true" >> "$GITHUB_ENV"\n      - run: npm publish\n';
  expect(findings({ [RELEASE]: leftWins }).map((finding) => finding.message), NO_VERIFY, "left wins over job env");
  // A setting left for later steps reaches only the steps of its own job.
  const jobs = 'permissions: {}\non: push\njobs:\n  a:\n    steps:\n      - run: echo "NPM_CONFIG_PROVENANCE=true" >> "$GITHUB_ENV"\n  b:\n    steps:\n      - run: npm publish\n';
  expect(findings({ [RELEASE]: jobs }).map((finding) => finding.message), NO_ATTEST, "another job");
});

test("provenance set for the job, the workflow, or the package counts", () => {
  const job = "permissions: {}\non: push\njobs:\n  p:\n    env:\n      NPM_CONFIG_PROVENANCE: true\n    steps:\n      - run: npm publish\n";
  expect(findings({ [RELEASE]: job }).map((finding) => finding.message), NO_VERIFY, "job env");
  const top = workflow(["- run: npm publish"], { head: "env:\n  npm_config_provenance: 'true'" });
  expect(findings({ [RELEASE]: top }).map((finding) => finding.message), NO_VERIFY, "workflow env");
  // The job's env reaches the steps of a local action.
  const viaAction = { [RELEASE]: "permissions: {}\non: push\njobs:\n  p:\n    env:\n      NPM_CONFIG_PROVENANCE: true\n    steps:\n      - uses: ./.github/actions/pub\n", ".github/actions/pub/action.yml": "runs:\n  steps:\n    - run: npm publish\n      shell: bash\n" };
  expect(findings(viaAction).map((finding) => finding.message), NO_VERIFY, "env reaches a local action");
  const left = { ...viaAction, [RELEASE]: 'permissions: {}\non: push\njobs:\n  p:\n    steps:\n      - run: echo "NPM_CONFIG_PROVENANCE=true" >> "$GITHUB_ENV"\n      - uses: ./.github/actions/pub\n' };
  expect(findings(left).map((finding) => finding.message), NO_VERIFY, "a left setting reaches a local action");
});

test("a package's own provenance setting covers publishes from its folder", () => {
  const on = '{"publishConfig": {"provenance": true}}';
  const message = (files) => findings(files).map((finding) => finding.message);
  expect(message({ [RELEASE]: workflow(["- run: npm publish"]), "package.json": on }), NO_VERIFY, "root package");
  expect(message({ [RELEASE]: workflow(["- run: npm publish\n  working-directory: ./pkg/"]), "pkg/package.json": on }), NO_VERIFY, "step folder");
  const defaults = "permissions: {}\non: push\ndefaults:\n  run:\n    working-directory: other\njobs:\n  p:\n    defaults:\n      run:\n        working-directory: pkg\n    steps:\n      - run: npm publish\n";
  expect(message({ [RELEASE]: defaults, "pkg/package.json": on }), NO_VERIFY, "job default folder");
  expect(message({ [RELEASE]: workflow(["- run: npm publish"]), ".npmrc": "registry=https://r\nprovenance=true\n" }), NO_VERIFY, "committed .npmrc");
  // A package elsewhere says nothing about this publish.
  expect(message({ [RELEASE]: workflow(["- run: npm publish"]), "docs/package.json": on }), NO_ATTEST, "another package");
  // The command's own switch wins over the package.
  expect(message({ [RELEASE]: workflow(["- run: npm publish --provenance=false", "- run: npm audit signatures"]), "package.json": on }), NO_ATTEST, "switched off");
  // The setting is npm's, so it says nothing about a crate.
  expect(message({ [RELEASE]: workflow(["- run: cargo publish"]), "package.json": on }), NO_ATTEST, "crate");
});

test("an attestation covers the thing it is made for, and no other", () => {
  // npm provenance does not attest the image pushed beside it.
  const mixed = messages("- run: npm publish --provenance", "- run: npm audit signatures", "- run: docker push ghcr.io/o/r:1");
  expect(mixed, [/publishes an image, and no attestation step for it/], "npm does not cover an image");
  // Checking npm's signatures does not verify a GitHub release.
  expect(messages(ATTEST, "- run: npm audit signatures", "- run: gh release create v1"), [/attests a GitHub release, and no verification step for it/], "npm verify does not cover a release");
  // A step that attests files covers each thing published; a verification of files covers each too.
  expect(messages(ATTEST, VERIFY, "- run: npm publish", "- run: docker push x", "- run: gh release create v1", "- run: cargo publish"), [], "generic covers all");
  // Each kind that lacks one is named, once.
  expect(messages("- run: npm publish", "- run: npm publish", "- run: docker push x"), [/publishes an npm package and an image, and/], "kinds named");
  // An image built with attestation off is not covered by a step that attests other files.
  expect(messages(ATTEST, VERIFY, "- run: docker buildx build --push --provenance=false -t x ."), [/publishes an image/], "off stays off");
});

test("a verification of somebody else's file does not verify the release", () => {
  const own = "acme/tool";
  const message = (...steps) => audit(repoOf({ ...goodFiles(), [RELEASE]: workflow(steps) }, own), { today }).findings.filter((finding) => finding.check === "release-attest").map((finding) => finding.message);
  const release = [ATTEST, "- run: gh release create v1"];
  for (const step of [
    "- run: gh attestation verify /tmp/yq --repo mikefarah/yq",
    "- run: gh attestation verify /tmp/yq -R mikefarah/yq",
    "- run: gh attestation verify /tmp/x --owner sigstore",
    "- run: gh release verify v1 --repo cli/cli",
    "- run: cosign verify gcr.io/distroless/base",
    "- run: slsa-verifier verify-artifact x --source-uri github.com/other/thing",
    "- run: slsa-verifier version",
  ]) {
    expect(message(...release, step), NO_VERIFY, step);
  }
  for (const step of [
    "- run: gh attestation verify x --repo acme/tool",
    "- run: gh attestation verify x --repo ACME/Tool",
    "- run: gh attestation verify x --owner acme",
    "- run: gh attestation verify x --repo=$GITHUB_REPOSITORY",
    "- run: gh attestation verify x --repo ${{ github.repository }}",
    "- run: gh attestation verify x",
    "- run: gh release verify v1",
    "- run: cosign verify ghcr.io/acme/tool@sha256:abc",
    "- run: cosign verify-blob --signature x.sig x",
    '- run: cosign verify "$IMAGE"',
    "- run: slsa-verifier verify-artifact x --source-uri github.com/acme/tool",
    "- run: slsa-verifier verify-image x",
  ]) {
    expect(message(...release, step), [], step);
  }
  // With no remote to tell this repository's name, any verification counts.
  expect(messages(...release, "- run: gh attestation verify /tmp/yq --repo mikefarah/yq"), [], "name unknown");
});

test("a name, a comment, or a description that mentions attesting proves nothing", () => {
  const named = "permissions: {}\non: push\njobs:\n  attest-release:\n    steps:\n      - run: true\n  sign-and-attest:\n    steps:\n      - name: gh attestation verify\n        run: true\n  publish:\n    needs: [attest-release, verify-attestation]\n    steps:\n      - run: gh release create v1\n";
  expect(findings({ [RELEASE]: named }).map((finding) => finding.message), NO_ATTEST, "names");
  expect(messages(`# uses: actions/attest@${SHA}`, "- run: gh release create v1 # then gh attestation verify"), NO_ATTEST, "comments");
  expect(messages(ATTEST, '- run: echo "gh attestation verify x"', "- run: gh release create v1"), NO_VERIFY, "echo");
});

test("local actions and local workflows are read as part of the workflow", () => {
  const action = (steps) => `runs:\n  using: composite\n  steps:\n${steps.map((step) => `    ${step}`).join("\n")}\n`;
  // Attesting and verifying inside a local action.
  assert.deepEqual(findings({ [RELEASE]: workflow(["- uses: ./.github/actions/attest", "- run: gh release create v1"]), ".github/actions/attest/action.yml": action([ATTEST, VERIFY]) }), []);
  // Publishing inside a local action, with a trailing slash and the other file name.
  expect(findings({ [RELEASE]: workflow(["- uses: ./.github/actions/publish/"]), ".github/actions/publish/action.yaml": action(["- run: npm publish", "  shell: bash"]) }).map((finding) => finding.message), NO_ATTEST, "local publish");
  // A local workflow called as a job.
  const caller = "permissions: {}\non: push\njobs:\n  a:\n    uses: ./.github/workflows/attest.yml\n  p:\n    steps:\n      - run: gh release create v1\n";
  const called = workflow([ATTEST, VERIFY], { on: "workflow_call:" });
  assert.deepEqual(findings({ [RELEASE]: caller, ".github/workflows/attest.yml": called }), []);
  // The repository's own root action.
  expect(findings({ [RELEASE]: workflow(["- uses: ./"]), "action.yml": action(["- run: npm publish"]) }).map((finding) => finding.message), NO_ATTEST, "root action");
  // Two files that call each other end, and a missing one is nothing.
  const loop = { [RELEASE]: workflow(["- uses: ./.github/actions/a", "- uses: ./.github/actions/gone", "- run: npm publish"]), ".github/actions/a/action.yml": action(["- uses: ./.github/actions/a"]) };
  expect(findings(loop).map((finding) => finding.message), NO_ATTEST, "loop");
});

test("workflows that are parts of one release are judged together", () => {
  const publish = ".github/workflows/publish.yml";
  const other = ".github/workflows/other.yml";
  const paths = (files) => findings(files).map((finding) => finding.path);
  const attested = workflow([ATTEST, VERIFY], { head: "name: Release" });
  // Called by the workflow that attests: neither file has a finding.
  const caller = `permissions: {}\non: push\njobs:\n  a:\n    steps:\n      ${ATTEST}\n      ${VERIFY}\n  p:\n    uses: ./${publish}\n`;
  assert.deepEqual(paths({ [RELEASE]: caller, [publish]: workflow(["- run: npm publish"], { on: "workflow_call:" }) }), []);
  // Started by the run of an attested workflow, named by its name or its path.
  for (const name of ["Release", RELEASE]) {
    assert.deepEqual(paths({ [RELEASE]: attested, [publish]: workflow(["- run: npm publish"], { on: `workflow_run:\n    workflows: [${name}]` }) }), [], name);
  }
  assert.deepEqual(paths({ [RELEASE]: attested, [publish]: workflow(["- run: npm publish"], { on: "workflow_run:\n    workflows: Another" }) }), [publish]);
  // A chain: one calls a second, whose run starts a third.
  const chain = { [RELEASE]: `permissions: {}\nname: Release\non: push\njobs:\n  r:\n    uses: ./${other}\n`, [other]: workflow([ATTEST, VERIFY], { on: "workflow_call:" }), [publish]: workflow(["- run: npm publish"], { on: "workflow_run:\n    workflows: [Release]" }) };
  assert.deepEqual(paths(chain), []);
  // A publishing workflow that starts by itself stands alone.
  assert.deepEqual(paths({ [RELEASE]: attested, [publish]: workflow(["- run: npm publish"]) }), [publish]);
});

test("a release trigger joins no workflows", () => {
  const publish = ".github/workflows/publish.yml";
  const other = ".github/workflows/other.yml";
  const paths = (files) => findings(files).map((finding) => finding.path);
  const onRelease = (steps) => workflow(steps, { on: "release:\n    types: [published]" });
  // A release made with the run's own token starts no workflow, so a
  // verification that waits for one may never run.
  assert.deepEqual(paths({ [RELEASE]: workflow([ATTEST, "- run: gh release create v1"]), [other]: onRelease([VERIFY]) }), [RELEASE]);
  // An unattested release is not cleared by an attested one beside it.
  const files = { [RELEASE]: workflow([ATTEST, VERIFY, "- run: gh release create v1"]), [publish]: workflow(["- run: gh release create nightly"]), [other]: onRelease(["- run: echo hi"]) };
  assert.deepEqual(paths(files), [publish]);
  // A publish on a published release is judged by its own steps.
  assert.deepEqual(paths({ [RELEASE]: workflow([ATTEST, VERIFY, "- run: gh release create v1"]), [publish]: onRelease(["- run: npm publish"]) }), [publish]);
  assert.deepEqual(paths({ [publish]: onRelease(["- run: npm publish --provenance", "- run: npm audit signatures"]) }), []);
});

test("a workflow that only other repositories call is left to its caller", () => {
  const reusable = (on) => findings({ [RELEASE]: workflow(["- run: npm publish"], { on }) }).length;
  assert.equal(reusable("workflow_call:"), 0);
  assert.equal(reusable("workflow_call:\n  workflow_dispatch:"), 0);
  // One that also starts by itself is judged.
  assert.equal(reusable("workflow_call:\n  push:"), 1);
});

test("a package.json that cannot be read does not stop the audit", () => {
  const files = { [RELEASE]: workflow(["- run: npm publish"]), "package.json": '{ "name": "{{ n }}", }}', "pkg/package.json": "" };
  expect(findings({ ...files, [RELEASE]: workflow(["- run: npm publish\n  working-directory: pkg"]) }).map((finding) => finding.message), NO_ATTEST, "empty package.json");
  expect(findings(files).map((finding) => finding.message), NO_ATTEST, "bad package.json");
});

test("YAML: anchors, aliases, merges, and values on the line after the key", () => {
  const doc = parseYaml(
    [
      "base: &base",
      "  a: 1",
      "  b: 2",
      "copy: *base # the same",
      "merged:",
      "  b: 3",
      "  <<: *base",
      "  c: 4",
      "both:",
      "  <<: [*base, {d: 5}]",
      "steps: &s",
      "  - &first",
      "    run: one",
      "  - &second run: two",
      "again: *s",
      "one: *first",
      "two: *second",
      "name: &n value",
      "same: *n",
      "missing: *nothing",
      "run:",
      "  npm publish",
      "  --provenance",
      "matrix:",
      "  os: [",
      "    a, # first",
      "    b",
      "  ]",
      "  map: {",
      "    k: v",
      "  }",
      "quoted:",
      '  "on the next line"',
      "items:",
      "  -",
      "  - b",
      "last:",
      "para: first",
      "",
      "  second",
      "  third",
      'spaced: "one',
      "",
      '  two"',
      'closed: "done"',
      "after: 1",
    ].join("\n"),
  );
  assert.equal(doc.para, "first\nsecond third");
  assert.equal(doc.spaced, "one\ntwo");
  assert.equal(doc.closed, "done");
  assert.equal(doc.after, "1");
  assert.deepEqual(doc.copy, { a: "1", b: "2" });
  assert.deepEqual(doc.merged, { b: "3", a: "1", c: "4" });
  assert.deepEqual(doc.both, { a: "1", b: "2", d: "5" });
  assert.deepEqual(doc.again, [{ run: "one" }, { run: "two" }]);
  assert.deepEqual(doc.one, { run: "one" });
  assert.deepEqual(doc.two, { run: "two" });
  assert.equal(doc.same, "value");
  assert.equal(doc.missing, null);
  assert.equal(doc.run, "npm publish --provenance");
  assert.deepEqual(doc.matrix, { os: ["a", "b"], map: { k: "v" } });
  assert.equal(doc.quoted, "on the next line");
  assert.deepEqual(doc.items, [null, "b"]);
  assert.equal(doc.last, null);
});

test("steps written with an anchor, or after a multi-line list, are read", () => {
  const anchored = "permissions: {}\non: push\njobs:\n  a:\n    steps: &s\n      - run: npm publish\n  b:\n    steps: *s\n";
  expect(findings({ [RELEASE]: anchored }).map((finding) => finding.message), NO_ATTEST, "anchor");
  const matrix = "permissions: {}\non: push\njobs:\n  a:\n    strategy:\n      matrix:\n        os: [\n          a,\n          b\n        ]\n    steps:\n      - run:\n          npm publish\n";
  expect(findings({ [RELEASE]: matrix }).map((finding) => finding.message), NO_ATTEST, "multi-line list");
});

test("triggers are read in each form YAML allows", () => {
  const read = (text) => releaseFacts("w.yml", () => text).triggers;
  assert.deepEqual(read("on: push\njobs: {}\n"), ["push"]);
  assert.deepEqual(read("on: [push, workflow_call]\njobs: {}\n"), ["push", "workflow_call"]);
  assert.deepEqual(read("on:\n  - push\n  - release\n"), ["push", "release"]);
  assert.deepEqual(read("on:\n  release:\n    types: [published]\n"), ["release"]);
  assert.deepEqual(read('"on":\n  push:\n'), ["push"]);
  assert.deepEqual(read("jobs:\n  a:\n    steps:\n      - run: true\n"), []);
});

test("a workflow that cannot be read is left alone", () => {
  assert.equal(releaseFacts("w.yml", () => ""), null);
  assert.equal(releaseFacts("w.yml", () => { throw new Error("unreadable"); }), null);
  // A very long script is read, not a crash.
  const long = `jobs:\n  a:\n    steps:\n      - run: |\n${"          true\n".repeat(200000)}          npm publish\n`;
  assert.equal(releaseFacts("w.yml", () => long).publishes.length, 1);
  assert.deepEqual(findings({ [RELEASE]: "permissions: {}\njobs:\n    stray\n  p: gh release create v1\n" }), []);
  // Shapes that hold no steps hold no facts.
  for (const text of ["- a\n", "jobs: none\n", "jobs:\n  a: text\n", "jobs:\n  a:\n    steps: none\n", "jobs:\n  a:\n    steps:\n      - text\n      - run:\n          nested: true\n", "runs:\n  steps: none\n"]) {
    assert.deepEqual(releaseFacts("w.yml", () => text), { publishes: [], attests: false, verifies: [], releases: false, name: "w.yml", triggers: [], runsAfter: [], calls: [] }, text);
  }
});

test("an action's inputs written on one line are read", () => {
  expect(messages(`- uses: docker/build-push-action@${SHA}\n  with: { push: true, provenance: false }`), NO_ATTEST, "flow inputs");
  expect(messages(`- uses: docker/build-push-action@${SHA}\n  with: { push: false }`), [], "flow, no push");
  assert.deepEqual(stepsOf(parseYaml("jobs:\n  a:\n    steps:\n      - {uses: x@1, with: {a: b}}\n")), [{ uses: "x@1", with: { a: "b" }, outer: {}, own: {}, job: "a", dir: "" }]);
});

test("every workflow of this repository, and every workflow template, is read whole", () => {
  const here = import.meta.dirname;
  const folders = [join(here, "../../../.github/workflows"), join(here, "../skills/ci-security/assets"), join(here, "../skills/releases/assets")];
  const files = folders.flatMap((folder) => readdirSync(folder).filter((name) => /\.ya?ml$/.test(name)).map((name) => join(folder, name)));
  assert.ok(files.length > 5);
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const doc = parseYaml(text);
    assert.notEqual(doc, null, file);
    if (doc.jobs === undefined) continue;
    // The line-by-line reader the pin check uses finds the same references.
    const read = stepsOf(doc).map((step) => step.uses).filter(Boolean).sort();
    assert.deepEqual(read, usesRefs(text.replace(/^\s*#.*$/gm, "")).map(({ ref }) => ref).sort(), file);
    assert.ok(stepsOf(doc).length > 0, file);
  }
});

test("a command with nothing to run is nothing", () => {
  const NOTHING = { publish: null, attests: false, verifies: null, releases: false };
  assert.deepEqual(commandFacts([]), NOTHING);
  assert.deepEqual(commandFacts(["FOO=1"]), NOTHING);
  assert.deepEqual(commandFacts(["cosign"]), NOTHING);
  assert.deepEqual(commandFacts(["gh", "release"]), NOTHING);
});

test("the release check is advice, and never fails the audit", () => {
  const report = audit(repoOf({ ...goodFiles(), [RELEASE]: workflow(["- run: gh release create v1"]) }), { today });
  assert.equal(report.findings.filter((finding) => finding.check === "release-attest").length, 1);
  assert.equal(report.required, 0);
});
