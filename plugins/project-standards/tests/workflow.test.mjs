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
const NO_ATTEST = [/no attestation step is visible/];
const NO_VERIFY = [/no verification step is visible/];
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
    "- run: docker buildx build --push -t ghcr.io/o/r:1 .",
    "- run: docker build -t x . --output type=registry",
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
    `- uses: softprops/action-gh-release@${SHA}`,
    `- uses: ncipollo/release-action@${SHA}`,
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
    "- run: gh release view v1",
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
  ]) {
    expect(messages(...steps), NO_VERIFY, steps.join(" / "));
  }
  // Turned off, each is no attestation.
  expect(messages("- run: npm publish --provenance=false"), NO_ATTEST, "flag off");
  expect(messages("- run: NPM_CONFIG_PROVENANCE=false npm publish"), NO_ATTEST, "variable off");
  expect(messages("- run: npm publish\n  env:\n    NPM_CONFIG_PROVENANCE: false"), NO_ATTEST, "env off");
  expect(messages(`- uses: pypa/gh-action-pypi-publish@${SHA}\n  with:\n    attestations: false`), NO_ATTEST, "PyPI off");
  expect(messages("- run: docker buildx build --push --provenance=false -t x ."), NO_ATTEST, "BuildKit off");
});

test("provenance set for the job, the workflow, or the package counts", () => {
  const job = "permissions: {}\non: push\njobs:\n  p:\n    env:\n      NPM_CONFIG_PROVENANCE: true\n    steps:\n      - run: npm publish\n";
  expect(findings({ [RELEASE]: job }).map((finding) => finding.message), NO_VERIFY, "job env");
  const top = workflow(["- run: npm publish"], { head: "env:\n  npm_config_provenance: 'true'" });
  expect(findings({ [RELEASE]: top }).map((finding) => finding.message), NO_VERIFY, "workflow env");
  const pkg = { [RELEASE]: workflow(["- run: npm publish"]), "pkg/package.json": '{"publishConfig": {"provenance": true}}' };
  expect(findings(pkg).map((finding) => finding.message), NO_VERIFY, "package setting");
  // The package setting is npm's, so it says nothing about a crate.
  expect(findings({ ...pkg, [RELEASE]: workflow(["- run: cargo publish"]) }).map((finding) => finding.message), NO_ATTEST, "crate");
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
  // Two files that call each other end, and a missing one is nothing.
  const loop = { [RELEASE]: workflow(["- uses: ./.github/actions/a", "- uses: ./.github/actions/gone", "- run: npm publish"]), ".github/actions/a/action.yml": action(["- uses: ./.github/actions/a"]) };
  expect(findings(loop).map((finding) => finding.message), NO_ATTEST, "loop");
});

test("a release split across workflows is read as one", () => {
  const publish = ".github/workflows/publish.yml";
  const attested = workflow([ATTEST, VERIFY]);
  const paths = (files) => findings(files).map((finding) => finding.path);
  // Called by the workflow that attests: neither file has a finding.
  const caller = `permissions: {}\non: push\njobs:\n  a:\n    steps:\n      ${ATTEST}\n      ${VERIFY}\n  p:\n    uses: ./${publish}\n`;
  assert.deepEqual(paths({ [RELEASE]: caller, [publish]: workflow(["- run: npm publish"], { on: "workflow_call:" }) }), []);
  // Started by the release, or by the run, of an attested workflow.
  assert.deepEqual(paths({ [RELEASE]: attested, [publish]: workflow(["- run: npm publish"], { on: "release:\n    types: [published]" }) }), []);
  assert.deepEqual(paths({ [RELEASE]: attested, [publish]: workflow(["- run: npm publish"], { on: "workflow_run:\n    workflows: [Release]" }) }), []);
  // A publishing workflow that starts by itself stands alone.
  assert.deepEqual(paths({ [RELEASE]: attested, [publish]: workflow(["- run: npm publish"]) }), [publish]);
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
  assert.deepEqual(findings({ [RELEASE]: "permissions: {}\njobs:\n    stray\n  p: gh release create v1\n" }), []);
  // Shapes that hold no steps hold no facts.
  for (const text of ["- a\n", "jobs: none\n", "jobs:\n  a: text\n", "jobs:\n  a:\n    steps: none\n", "jobs:\n  a:\n    steps:\n      - text\n      - run:\n          nested: true\n", "runs:\n  steps: none\n"]) {
    assert.deepEqual({ ...releaseFacts("w.yml", () => text), triggers: [] }, { publishes: false, attests: false, verifies: false, npm: false, triggers: [] }, text);
  }
});

test("an action's inputs written on one line are read", () => {
  expect(messages(`- uses: docker/build-push-action@${SHA}\n  with: { push: true, provenance: false }`), NO_ATTEST, "flow inputs");
  expect(messages(`- uses: docker/build-push-action@${SHA}\n  with: { push: false }`), [], "flow, no push");
  assert.deepEqual(stepsOf(parseYaml("jobs:\n  a:\n    steps:\n      - {uses: x@1, with: {a: b}}\n")), [{ uses: "x@1", with: { a: "b" }, env: {} }]);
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
  assert.deepEqual(commandFacts([]), { publishes: false, attests: false, verifies: false, npm: false });
  assert.deepEqual(commandFacts(["FOO=1"]), { publishes: false, attests: false, verifies: false, npm: false });
  assert.deepEqual(commandFacts(["cosign"]), { publishes: false, attests: false, verifies: false, npm: false });
  assert.deepEqual(commandFacts(["gh", "release"]), { publishes: false, attests: false, verifies: false, npm: false });
});

test("the release check is advice, and never fails the audit", () => {
  const report = audit(repoOf({ ...goodFiles(), [RELEASE]: workflow(["- run: gh release create v1"]) }), { today });
  assert.equal(report.findings.filter((finding) => finding.check === "release-attest").length, 1);
  assert.equal(report.required, 0);
});
