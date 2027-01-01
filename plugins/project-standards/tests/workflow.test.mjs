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
const NO_ATTEST = [/no sign of attestation/];
const NO_VERIFY = [/no sign of verification/];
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
  assert.deepEqual(shellCommands("x=$(npm publish)"), [["npm", "publish"], ["x=$(npm publish)"]]);
  assert.deepEqual(shellCommands("echo 'never closed"), [["echo", "never closed"]]);
  assert.deepEqual(shellCommands("read -r -d '' f \"\" x"), [["read", "-r", "-d", "", "f", "", "x"]]);
  assert.deepEqual(shellCommands('echo "a \\$b \\n" \'c \\$d\''), [["echo", "a $b \\n", "c \\$d"]]);
  assert.deepEqual(shellCommands('echo "never closed \\'), [["echo", "never closed \\"]]);
  assert.deepEqual(shellCommands("a <<< word\nb < file"), [["a", "<<<", "word"], ["b", "<", "file"]]);
});

test("shell: the body of a here-document is data", () => {
  assert.deepEqual(shellCommands("cat <<EOF > notes\nnpm publish\nEOF\ntrue"), [["cat", ">", "notes"], ["true"]]);
  assert.deepEqual(shellCommands("cat <<-'END'\n\tgh release create v1\n\tEND\ntrue"), [["cat"], ["true"]]);
  // With no end in sight it was not a here-document, and what follows is read.
  assert.deepEqual(shellCommands("cat <<EOF\nnever ended"), [["cat"], ["never", "ended"]]);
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
    // A tool named with a version or by its package, and one whose name is also an option's value.
    "- run: npx lerna@8 publish",
    "- run: npx @changesets/cli publish",
    "- run: uvx twine@latest upload dist/*",
    "- run: pipx run twine==5.1 upload dist/*",
    "- run: uv run --with twine twine upload dist/*",
    // A flag of another tool's is not GoReleaser's.
    "- run: pnpm changeset publish --no-git-tag --snapshot",
    "- run: npm publish --skip publish",
    // BuildKit's switch set by an earlier step, or above a local action's use.
    // The bake action pushes through `set`.
    `- uses: docker/bake-action@${SHA}\n  with:\n    set: |\n      *.output=type=registry\n      *.attest=type=provenance,disabled=true\n    provenance: false`,
    // An option not listed here, with its value, before the subcommand.
    "- run: poetry -C packages/core publish",
    "- run: pnpm --reporter append-only publish",
    // More runners.
    "- run: lerna exec -- npm publish",
    "- run: pnpm recursive publish",
    "- run: pnpm -r multi publish",
    // npm's provenance setting is no sign for a crate, an image, or a release.
    '- run: echo "provenance=mode=max" >> "$GITHUB_OUTPUT"\n- run: cargo publish',
    "- run: gh release create v1\n  env:\n    NPM_CONFIG_PROVENANCE: true",
    "- run: npm config set provenance true\n- run: docker push x",
    // A group in an argument's place, and a `${ }` expansion, do not hide what follows.
    "- run: gh release create v1 --notes-file <(npm publish)",
    "- run: time (npm publish)",
    "- run: echo ${X:-$(npm publish)}",
    // GoReleaser given its subcommand by an expression, or redirected.
    `- uses: goreleaser/goreleaser-action@${SHA}\n  with:\n    args: \${{ startsWith(github.ref, 'refs/tags/') && 'release --clean' || 'build' }}`,
    "- run: goreleaser --clean 2>&1 | tee build.log",
    "- run: goreleaser > log",
    // A value joined to its short option is not another option.
    "- run: cargo publish -pnom",
    "- run: cargo publish -pn",
    "- run: cargo publish -q",
    "- run: cargo publish -Fnative",
    "- run: gh release create v1 -tdev",
    "- run: gh release create v1 -F notes.md -n draft",
    // Two subshells are not arithmetic.
    "- run: ((cd a && make) && (cd b && npm publish))",
    // More ways to push an image.
    "- run: docker-compose push",
    "- run: docker builder build --push --provenance=false -t x .",
    "- run: docker buildx b --push --provenance=false -t x .",
    "- run: docker buildx bake --provenance=false --set '*.output=type=registry'",
    "- run: docker buildx bake --provenance=false --set=app.output=type=registry",
    // A `$'...'` string with an escaped quote ends where the shell ends it.
    "- run: |\n    echo $'it\\'s'\n    npm publish",
    // Python's own options before `-m`.
    "- run: python -u -m twine upload dist/*",
    "- run: python3 -W ignore -X dev -m twine upload dist/*",
    // A script given to a shell whose output goes on down a pipe.
    "- run: |\n    bash <<EOF 2>&1 | tee log\n    npm publish\n    EOF",
    // YAML: a quoted value over two lines that holds a doubled quote.
    "- if: 'github.event_name == ''push'' &&\n    startsWith(github.ref, ''refs/tags/'')'\n  run: npm publish",
    // The changesets action with a package script, and GoReleaser with no subcommand.
    `- uses: changesets/action@${SHA}\n  with:\n    publish: pnpm release`,
    `- uses: changesets/action@${SHA}\n  with:\n    publish: npm run release`,
    "- run: goreleaser --clean",
    "- run: goreleaser",
    `- uses: goreleaser/goreleaser-action@${SHA}`,
    `- uses: goreleaser/goreleaser-action@${SHA}\n  with:\n    args: --clean`,
    // Parentheses that are not arithmetic.
    "- shell: pwsh\n  run: |\n    ((Get-Content package.json) -replace 'x','y') | Set-Content package.json\n    npm publish",
    "- run: out=$((npm publish) 2>&1)",
    "- run: |\n    x=$((1 +\n    npm publish",
    // A redirect joined to a word.
    "- run: npm publish>publish.log",
    "- run: npm publish 2>err.log>>out.log",
    "- run: npm publish</dev/null",
    // More ways to run a tool.
    "- run: find dist -name '*.tgz' -exec npm publish {} \\;",
    "- run: corepack pnpm publish",
    "- run: yarn run changeset publish",
    "- run: bun run changeset publish",
    "- run: uv run --group release twine upload dist/*",
    "- run: xargs --max-args 1 npm publish",
    // A script given to a shell by here-document.
    "- run: |\n    bash <<'EOF'\n    npm publish\n    EOF",
    "- run: |\n    sudo sh -s <<EOF\n    npm publish\n    EOF",
    // BuildKit's default turned off by its variable.
    "- run: docker buildx build --push -t x .\n  env:\n    BUILDX_NO_DEFAULT_ATTESTATIONS: 1",
    "- run: BUILDX_NO_DEFAULT_ATTESTATIONS=1 docker buildx build --push -t x .",
    "- run: |\n    export BUILDX_NO_DEFAULT_ATTESTATIONS=1\n    docker buildx build --push -t x .",
    "- run: bash -c 'docker buildx build --push -t x .'\n  env:\n    BUILDX_NO_DEFAULT_ATTESTATIONS: 1",
    `- uses: docker/build-push-action@${SHA}\n  with:\n    push: true\n  env:\n    BUILDX_NO_DEFAULT_ATTESTATIONS: 1`,
    // A command run inside a substitution, in or out of quotes.
    '- run: echo "url=$(gh release create v1 --generate-notes)" >> "$GITHUB_OUTPUT"',
    "- run: OUT=`npm publish`",
    '- run: echo "done: `npm publish`"',
    '- run: echo "$(echo "$(npm publish)")"',
    "- run: x=$(npm publish)",
    // A function in either spelling, eval, and a shell given a script.
    "- run: |\n    function rel { npm publish; }\n    rel",
    "- run: |\n    function rel() { npm publish; }\n    rel",
    "- run: |\n    rel() { npm publish; }\n    rel",
    "- run: eval npm publish",
    '- run: eval "true; npm publish"',
    "- run: bash -c 'npm publish'",
    '- run: sh -ec "cd pkg && npm publish"',
    "- run: pipx run --spec twine==5 twine upload dist/*",
    "- run: pipx run --python 3.12 twine upload dist/*",
    "- run: npm publish --tag $(node -p x)",
    "- run: goreleaser release --skip=sign --skip validate",
    // A command named like a property of every object does not stop the reading.
    "- run: npm publish\n- run: constructor x; toString; valueOf --x; __proto__ y",
    // YAML: a key that holds `#` or `:`, a directive, and a sequence in a sequence.
    "- run: npm publish\n  env:\n    a#b: 1\n    a:b: c",
    "- run: npm publish\n  with:\n    list:\n      - - x\n        - y",
    // A shift is not a here-document, with or without the dollar sign.
    "- run: |\n    (( mask = 1 << shift ))\n    npm publish",
    "- run: |\n    x=$(( 1<<EOF ))\n    npm publish",
    "- run: |\n    echo a <<NEVER\n    npm publish",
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
    `- uses: changesets/action@${SHA}`,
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

test("every sign of attestation is seen, and none of them verifies", () => {
  for (const steps of [
    [ATTEST, "- run: gh release create v1"],
    [`- uses: Actions/Attest@${SHA}`, "- run: gh release create v1"],
    ["- run: cosign sign x", "- run: docker push x"],
    ["- run: npm publish --provenance --access public"],
    ["- run: |\n    npm publish \\\n      --provenance"],
    ["- run: >-\n    npm publish\n    --provenance"],
    ["- run: NPM_CONFIG_PROVENANCE=true npm publish"],
    ["- run: npm publish\n  env:\n    NPM_CONFIG_PROVENANCE: true"],
    ["- run: |\n    export NPM_CONFIG_PROVENANCE=true\n    npm publish"],
    ['- run: echo "NPM_CONFIG_PROVENANCE=true" >> "$GITHUB_ENV"', "- run: npm publish"],
    ['- run: |\n    cat >> "$GITHUB_ENV" <<EOF\n    NPM_CONFIG_PROVENANCE=true\n    EOF', "- run: npm publish"],
    ["- run: echo NPM_CONFIG_PROVENANCE=true | tee -a $GITHUB_ENV", "- run: npm publish"],
    ["- run: echo 'provenance=true' >> .npmrc", "- run: npm publish"],
    ["- run: pnpm changeset publish\n  env:\n    NPM_CONFIG_PROVENANCE: true"],
    ["- run: npx lerna@8 publish --provenance"],
    [`- uses: changesets/action@${SHA}\n  with:\n    publish: npm publish --provenance`],
    [`- uses: changesets/action@${SHA}\n  with:\n    publish: pnpm changeset publish\n  env:\n    NPM_CONFIG_PROVENANCE: true`],
    // BuildKit attests an image it pushes unless told not to, by command or by action.
    ["- run: docker buildx build --push -t ghcr.io/o/r:1 ."],
    ["- run: docker build -t x . --output type=registry"],
    ["- run: docker buildx build --push --provenance=mode=max -t x ."],
    ["- run: docker buildx build --push --provenance=false --sbom=true -t x ."],
    ["- run: docker buildx build --push --provenance=false --attest type=sbom -t x ."],
    ["- run: docker buildx bake --push"],
    [`- uses: docker/build-push-action@${SHA}\n  with:\n    push: true`],
    [`- uses: docker/build-push-action@${SHA}\n  with:\n    push: true\n    provenance: false\n    sbom: true`],
    [`- uses: docker/build-push-action@${SHA}\n  with:\n    push: true\n    provenance: false\n    attests: type=sbom`],
    // An image built with provenance off, then attested by its own step.
    [`- uses: docker/build-push-action@${SHA}\n  with:\n    push: true\n    provenance: false`, ATTEST],
    ["- run: npm publish --provenance=false", ATTEST],
    [`- uses: pypa/gh-action-pypi-publish@${SHA}`],
  ]) {
    expect(messages(...steps), NO_VERIFY, steps.join(" / "));
  }
  // Turned off, each is no sign.
  for (const step of [
    "- run: npm publish --provenance=false",
    "- run: NPM_CONFIG_PROVENANCE=false npm publish",
    "- run: npm publish\n  env:\n    NPM_CONFIG_PROVENANCE: false",
    "- run: |\n    export NPM_CONFIG_PROVENANCE=false\n    npm publish",
    "- run: |\n    export OTHER=true\n    npm publish",
    "- run: docker buildx build --push --provenance=false -t x .",
    `- uses: pypa/gh-action-pypi-publish@${SHA}\n  with:\n    attestations: false`,
  ]) {
    expect(messages(step), NO_ATTEST, step);
  }
});

test("a flag after a substitution or a redirect is still read", () => {
  for (const step of [
    "- run: npm publish --dry-run>log",
    "- run: gh release create v1 --notes-file <(./notes.sh) --draft",
    "- run: npm publish --tag ${TAG//;/-} --dry-run",
    "- run: npm publish --tag ${TAG:-${OTHER:-'}'}} --dry-run",
    "- run: lerna run build",
    `- uses: goreleaser/goreleaser-action@${SHA}\n  with:\n    install-only: true`,
    "- run: cargo publish -nq",
    "- run: gh release create v1 -pd",
    "- run: python -u script.py -m twine upload",
    "- run: python -W ignore twine upload",
    "- run: |\n    B=$(cat <<EOF\n    1) npm publish is done by CI\n    EOF\n    )\n    echo $B",
    "- run: |\n    B=\"$(cat <<-EOF\n    1) npm publish is done by CI\n    EOF\n    )\"\n    echo $B",
    "- run: |\n    echo $(cat <<EOF)\n    never ended",
    "- run: goreleaser --version",
    "- run: goreleaser --snapshot",
    "- run: goreleaser check",
    "- run: find dist -name publish",
    "- run: yarn run build",
    "- run: |\n    cat <<EOF > notes\n    npm publish\n    EOF",
    // PowerShell joins lines with a backtick.
    "- shell: pwsh\n  run: |\n    gh release create $tag `\n      --draft",
    "- shell: powershell\n  run: |\n    npm publish `\n      --dry-run",
    "- run: gh release create v$(cat VERSION) --draft",
    "- run: npm publish --tag $(node -p x) --dry-run",
    "- run: npm publish 2>&1 --dry-run",
    "- run: npm publish &>log --dry-run",
    "- run: gh release create \"v$(cat VERSION)\" --draft",
    "- run: goreleaser release --skip=sign --skip=publish",
    "- run: goreleaser release --skip sign --skip publish",
    "- run: echo '$(npm publish)'",
  ]) {
    expect(messages(step), [], step);
  }
  expect(messages("- run: npm publish --tag $(node -p x) --provenance"), NO_VERIFY, "provenance after a substitution");
  expect(messages("- run: npm publish 2>&1 && echo done"), NO_ATTEST, "a list after a redirect");
  // Unclosed, each is read to the end.
  assert.deepEqual(shellCommands("a $(b"), [["b"], ["a", "$(b"]]);
  assert.deepEqual(shellCommands("a `b"), [["b"], ["a", "`b"]]);
  assert.deepEqual(shellCommands('a "$(b" c'), [["a", "$(b", "c"]]);
  assert.deepEqual(shellCommands('a "x $((1+1)) \\$(n) $(b \'q\' "r" (s))"'), [["b", "q", "r"], ["s"], ["a", "x $((1+1)) $(n) $(b 'q' \"r\" (s))"]]);
  assert.deepEqual(shellCommands("a $(b 'c"), [["b", "c"], ["a", "$(b 'c"]]);
  assert.deepEqual(parseYaml("%YAML 1.2\n---\na: 1\n"), { a: "1" });
  assert.deepEqual(parseYaml("a#b: 1\na:b: c\nd: e #f\n"), { "a#b": "1", "a:b": "c", d: "e" });
  assert.deepEqual(parseYaml("- - x\n  - y\n- z\n"), [["x", "y"], "z"]);
  assert.deepEqual(parseYaml("a: |2\n    deep\n  flat\n"), { a: "  deep\nflat" });
});

test("the shell of a step comes from the step, the job, the workflow, or the runner", () => {
  const draft = "      - run: |\n          gh release create v1 `\n            --draft\n";
  const job = (extra) => `permissions: {}\non: push\n${extra.top ?? ""}jobs:\n  r:\n${extra.job ?? ""}    steps:\n${draft}`;
  const count = (text) => findings({ [RELEASE]: text }).length;
  assert.equal(count(job({ job: "    defaults:\n      run:\n        shell: pwsh\n" })), 0);
  assert.equal(count(job({ top: "defaults:\n  run:\n    shell: pwsh\n" })), 0);
  assert.equal(count(job({ job: "    runs-on: windows-latest\n" })), 0);
  assert.equal(count(job({ job: "    runs-on: [self-hosted, Windows]\n" })), 0);
  // On a Windows runner with bash named, and on Linux, the backtick is a substitution.
  assert.equal(count(job({ job: "    runs-on: windows-latest\n    defaults:\n      run:\n        shell: bash\n" })), 1);
  assert.equal(count(job({ job: "    runs-on: ubuntu-latest\n" })), 1);
  // BuildKit's default, turned off and then asked for by flag, attests.
  expect(messages("- run: docker buildx build --push --provenance=true -t x .\n  env:\n    BUILDX_NO_DEFAULT_ATTESTATIONS: 1"), NO_VERIFY, "asked for by flag");
  expect(messages(`- uses: docker/build-push-action@${SHA}\n  with:\n    push: true\n    provenance: true\n  env:\n    BUILDX_NO_DEFAULT_ATTESTATIONS: 1`), NO_VERIFY, "asked for by input");
  expect(messages("- run: docker buildx build --push -t x .\n  env:\n    BUILDX_NO_DEFAULT_ATTESTATIONS: 0"), NO_VERIFY, "variable off");
});

test("a local action is read for each way it is reached, and a caller's chain counts", () => {
  const paths = (files) => findings(files).map((finding) => finding.path);
  const push = ".github/actions/push/action.yml";
  const nightly = ".github/workflows/nightly.yml";
  const action = "runs:\n  using: composite\n  steps:\n    - run: docker push x\n      shell: bash\n";
  const called = `permissions: {}\non: workflow_call\njobs:\n  n:\n    steps:\n      - uses: ./.github/actions/push\n`;
  // Reached first through a called workflow, then used directly: still this workflow's publish.
  const both = `permissions: {}\non: push\njobs:\n  a:\n    uses: ./${nightly}\n  b:\n    steps:\n      - uses: ./.github/actions/push\n`;
  assert.deepEqual(paths({ [RELEASE]: both, [nightly]: called, [push]: action }).sort(), [nightly, RELEASE]);
  // A verifier chained to the caller verifies what the called workflow publishes.
  const publish = ".github/workflows/publish.yml";
  const verify = ".github/workflows/verify.yml";
  const caller = `name: Release\npermissions: {}\non: push\njobs:\n  a:\n    steps:\n      ${ATTEST}\n  p:\n    uses: ./${publish}\n`;
  const files = { [RELEASE]: caller, [publish]: workflow(["- run: npm publish"], { on: "workflow_call:" }), [verify]: workflow([VERIFY], { on: "workflow_run:\n    workflows: [Release]" }) };
  assert.deepEqual(paths(files), []);
  delete files[verify];
  assert.deepEqual(paths(files), [publish]);
  // A caller of the caller counts too.
  const top = ".github/workflows/top.yml";
  const middle = `permissions: {}\non: workflow_call\njobs:\n  p:\n    uses: ./${publish}\n`;
  const outer = `permissions: {}\non: push\njobs:\n  a:\n    steps:\n      ${ATTEST}\n      ${VERIFY}\n  m:\n    uses: ./${RELEASE}\n`;
  assert.deepEqual(paths({ [top]: outer, [RELEASE]: middle, [publish]: workflow(["- run: npm publish"], { on: "workflow_call:" }) }), []);
});

test("what the reference page lists as not seen stays that way, and nearby forms are not guessed at", () => {
  // A registry named for a build cache is not a push.
  for (const step of [
    "- run: docker buildx bake --load --set '*.cache-to=type=registry,ref=ghcr.io/o/r:cache'",
    "- run: docker buildx bake --set=app.cache-from=type=registry,ref=ghcr.io/o/r:cache",
    `- uses: docker/bake-action@${SHA}\n  with:\n    push: false\n    set: |\n      *.cache-from=type=registry,ref=ghcr.io/o/r:cache\n      *.cache-to=type=registry,ref=ghcr.io/o/r:cache`,
  ]) {
    expect(messages(step), [], step);
  }
  // A word that only follows a runner or an option is not taken for the tool.
  for (const step of [
    "- run: pnpm exec echo npm publish",
    "- run: uv run python scripts/build.py --tool goreleaser",
    "- run: npm --silent run publish",
    "- run: npm -s run publish",
    "- run: cargo --quiet run publish",
    "- run: |\n    cat <<EOF > NOTES.md && bash scripts/build.sh\n    npm publish is done by CI\n    EOF",
    "- run: |\n    cat > install/sh <<EOF\n    npm publish\n    EOF",
  ]) {
    expect(messages(step), [], step);
  }
  expect(messages(ATTEST, "- run: poetry run python notify.py cosign verify", "- run: gh release create v1"), NO_VERIFY, "an argument is not a verification");
  // A group after a shell keyword is a subshell or a pattern, and what follows is read.
  for (const step of ['- run: case "$1" in (release) npm publish ;; esac', "- run: if (test -f dist/x.tgz) then npm publish; fi", "- run: time (npm publish)"]) {
    expect(messages(step), NO_ATTEST, step);
  }
  // BuildKit's switch on one step says nothing of another.
  const build = `- uses: docker/build-push-action@${SHA}\n  with:\n    push: true`;
  expect(messages("- run: BUILDX_NO_DEFAULT_ATTESTATIONS=1 docker buildx build --load -t t .", build), NO_VERIFY, "inline on another step");
  expect(messages("- run: docker buildx build --load -t t .\n  env:\n    BUILDX_NO_DEFAULT_ATTESTATIONS: 1", build), NO_VERIFY, "env of another step");
});

test("with a workflow that cannot be read, nothing is said of any", () => {
  const bad = "jobs:\n  a: 1\n b: 2\n";
  const release = workflow([ATTEST, "- run: npm publish"], { head: "name: Release" });
  assert.equal(findings({ [RELEASE]: release }).length, 1);
  assert.equal(findings({ [RELEASE]: release, ".github/workflows/verify.yml": bad }).length, 0);
});

test("a group that never closes does not stop the reading", () => {
  // Forty substitutions, each inside the quotes of the one before, are read at once.
  const nested = Array.from({ length: 40 }).reduce((inner) => `echo "$(${inner})"`, "npm publish");
  const started = Date.now();
  expect(messages(`- run: '${nested.replaceAll("'", "''")}'`), NO_ATTEST, "deep nesting");
  assert.ok(Date.now() - started < 2000, "deep nesting is slow");
  // Each of these once sent the reader round without end.
  assert.deepEqual(shellCommands("echo (x y"), [["echo"], ["x", "y"]]);
  expect(messages("- run: |\n    time (\n      # don't cache\n      npm ci\n    )\n    npm publish"), NO_ATTEST, "apostrophe in a comment");
  expect(messages('- shell: pwsh\n  run: |\n    echo (Join-Path $x "dist\\")\n    npm publish'), NO_ATTEST, "PowerShell path");
  expect(messages("- run: |\n    if (\n    npm publish"), NO_ATTEST, "unclosed after a keyword");
});

test("what sets provenance is a command, not a comment", () => {
  expect(messages("- run: npm pkg set publishConfig.provenance=true", "- run: npm publish"), NO_VERIFY, "npm pkg set");
  expect(messages("- run: echo ${UNCLOSED", "- run: rel () { npm publish; }\n- run: x=(a b)"), NO_ATTEST, "braces and parentheses that are not groups");
  expect(messages('- shell: pwsh\n  run: |\n    $env:NPM_CONFIG_PROVENANCE = "true"\n    npm publish'), NO_VERIFY, "PowerShell assignment");
  expect(messages('- shell: pwsh\n  run: |\n    $env:BUILDX_NO_DEFAULT_ATTESTATIONS = "1"\n    docker buildx build --push -t x .'), NO_ATTEST, "PowerShell turns BuildKit off");
  expect(messages("- run: npm config set provenance true", "- run: npm publish"), NO_VERIFY, "config set");
  expect(messages("- run: pnpm config set provenance", "- run: npm publish"), NO_VERIFY, "config set, no value");
  expect(messages("- run: npm config set provenance false", "- run: npm publish"), NO_ATTEST, "config set false");
  expect(messages("- run: npm config set registry https://r", "- run: npm publish"), NO_ATTEST, "another setting");
  expect(messages("- run: |\n    # TODO turn on provenance=true one day\n    npm publish"), NO_ATTEST, "comment line");
  expect(messages("- run: docker build --push --provenance=false -t x . # was provenance = true"), NO_ATTEST, "comment at the end");
});

test("every sign of verification is seen", () => {
  for (const step of [
    VERIFY,
    "- run: gh --repo o/r attestation verify x",
    "- run: gh release verify v1",
    "- run: gh release verify-asset v1 x",
    "- run: cosign verify ghcr.io/o/r@sha256:abc",
    "- run: cosign verify-blob --bundle x.bundle --certificate-identity https://example.test/w x",
    "- run: cosign verify-attestation --type slsaprovenance x",
    "- run: slsa-verifier verify-artifact x --source-uri github.com/o/r",
    "- run: npm audit signatures",
    `- uses: o/central/.github/workflows/verify-attestation.yml@${SHA}`,
    `- uses: O/Central/.github/workflows/reusable-verify-gates.yml@${SHA}`,
  ]) {
    expect(messages(ATTEST, step, "- run: gh release create v1"), [], step);
  }
  for (const step of ["- run: slsa-verifier version", "- run: cosign version", "- run: gh attestation download x", "- run: npm audit", '- run: echo "gh attestation verify x"']) {
    expect(messages(ATTEST, step, "- run: gh release create v1"), NO_VERIFY, step);
  }
});

test("provenance set in a package or an .npmrc file is a sign for an npm publish", () => {
  const on = '{"publishConfig": {"provenance": true}}';
  const message = (files) => findings(files).map((finding) => finding.message);
  expect(message({ [RELEASE]: workflow(["- run: npm publish"]), "package.json": on }), NO_VERIFY, "root package");
  expect(message({ [RELEASE]: workflow(["- run: pnpm -r publish"]), "packages/a/package.json": on }), NO_VERIFY, "workspace package");
  expect(message({ [RELEASE]: workflow(["- run: npm publish"]), ".npmrc": "registry=https://r\nprovenance=true\n" }), NO_VERIFY, "committed .npmrc");
  expect(message({ [RELEASE]: workflow(["- run: npm publish"]), "package.json": '{"publishConfig": {"provenance": false}}', ".npmrc": "provenance=false\n" }), NO_ATTEST, "set to off");
  // The setting is npm's, so it says nothing about a crate.
  expect(message({ [RELEASE]: workflow(["- run: cargo publish"]), "package.json": on }), NO_ATTEST, "crate");
  // A package.json that is not JSON does not stop the audit.
  expect(message({ [RELEASE]: workflow(["- run: npm publish"]), "package.json": '{ "name": "{{ n }}", }}', "pkg/package.json": "" }), NO_ATTEST, "bad package.json");
});

test("the check claims no more than a sign: it does not match an attestation to what is published", () => {
  // npm provenance beside an unattested image: a sign of attestation is in sight, so no finding.
  expect(messages("- run: npm publish --provenance", "- run: npm audit signatures", "- run: docker push ghcr.io/o/r:1"), [], "mixed");
  // A verification of somebody else's file is still a sign of verification.
  expect(messages(ATTEST, "- run: gh attestation verify /tmp/yq --repo mikefarah/yq", "- run: gh release create v1"), [], "other repository");
});

test("a name, a comment, or a description that mentions attesting proves nothing", () => {
  const named = "permissions: {}\non: push\njobs:\n  attest-release:\n    steps:\n      - run: true\n  sign-and-attest:\n    steps:\n      - name: gh attestation verify\n        run: true\n  publish:\n    needs: [attest-release, verify-attestation]\n    steps:\n      - run: gh release create v1\n";
  expect(findings({ [RELEASE]: named }).map((finding) => finding.message), NO_ATTEST, "names");
  expect(messages(`# uses: actions/attest@${SHA}`, "- run: gh release create v1 # then gh attestation verify"), NO_ATTEST, "comments");
});

test("local actions and local workflows are read as part of the workflow", () => {
  const action = (steps) => `runs:\n  using: composite\n  steps:\n${steps.map((step) => `    ${step}`).join("\n")}\n`;
  const message = (files) => findings(files).map((finding) => `${finding.path}: ${finding.message}`);
  // Attesting and verifying inside a local action.
  assert.deepEqual(findings({ [RELEASE]: workflow(["- uses: ./.github/actions/attest", "- run: gh release create v1"]), ".github/actions/attest/action.yml": action([ATTEST, VERIFY]) }), []);
  // Publishing inside a local action, with a trailing slash and the other file name.
  expect(message({ [RELEASE]: workflow(["- uses: ./.github/actions/publish/"]), ".github/actions/publish/action.yaml": action(["- run: npm publish", "  shell: bash"]) }), [/release\.yml: .*no sign of attestation/], "local publish");
  // A setting that a local action writes is a sign for the workflow that uses it.
  expect(message({ [RELEASE]: workflow(["- uses: ./.github/actions/setup", "- run: npm publish"]), ".github/actions/setup/action.yml": action(["- run: echo 'provenance=true' >> .npmrc"]) }), [/no sign of verification/], "local action sets provenance");
  // BuildKit's switch, set in the workflow, reaches the local action that builds.
  const builds = { ".github/actions/build/action.yml": action(["- run: docker buildx build --push -t x .", "  shell: bash"]) };
  expect(message({ [RELEASE]: workflow(["- uses: ./.github/actions/build"]), ...builds }), [/no sign of verification/], "BuildKit default");
  expect(message({ [RELEASE]: workflow(["- uses: ./.github/actions/build\n  env:\n    BUILDX_NO_DEFAULT_ATTESTATIONS: 1"]), ...builds }), [/no sign of attestation/], "BuildKit off above the action");
  // The repository's own root action.
  expect(message({ [RELEASE]: workflow(["- uses: ./"]), "action.yml": action(["- run: npm publish"]) }), [/no sign of attestation/], "root action");
  // A local workflow called as a job attests for its caller.
  const caller = "permissions: {}\non: push\njobs:\n  a:\n    uses: ./.github/workflows/attest.yml\n  p:\n    steps:\n      - run: gh release create v1\n";
  assert.deepEqual(findings({ [RELEASE]: caller, ".github/workflows/attest.yml": workflow([ATTEST, VERIFY], { on: "workflow_call:" }) }), []);
  // A publish inside a called workflow is reported once, on that workflow.
  const publish = ".github/workflows/publish.yml";
  const calls = `permissions: {}\non: push\njobs:\n  p:\n    uses: ./${publish}\n`;
  expect(message({ [RELEASE]: calls, [publish]: workflow(["- run: npm publish"], { on: "workflow_call:" }) }), [/publish\.yml: .*no sign of attestation/], "reported once");
  // Two files that call each other end, and a missing one is nothing.
  const loop = { [RELEASE]: workflow(["- uses: ./.github/actions/a", "- uses: ./.github/actions/gone", "- run: npm publish"]), ".github/actions/a/action.yml": action(["- uses: ./.github/actions/a"]) };
  expect(message(loop), [/no sign of attestation/], "loop");
});

test("a workflow is read with its callers and with the workflows its run is chained to", () => {
  const publish = ".github/workflows/publish.yml";
  const other = ".github/workflows/other.yml";
  const paths = (files) => findings(files).map((finding) => finding.path);
  const attested = workflow([ATTEST, VERIFY], { head: "name: Release" });
  const lone = workflow(["- run: npm publish"]);
  // Called by the workflow that attests.
  const caller = `permissions: {}\non: push\njobs:\n  a:\n    steps:\n      ${ATTEST}\n      ${VERIFY}\n  p:\n    uses: ./${publish}\n`;
  assert.deepEqual(paths({ [RELEASE]: caller, [publish]: workflow(["- run: npm publish"], { on: "workflow_call:" }) }), []);
  // Started by the run of an attested workflow, named by its name or its path.
  for (const name of ["Release", RELEASE]) {
    assert.deepEqual(paths({ [RELEASE]: attested, [publish]: workflow(["- run: npm publish"], { on: `workflow_run:\n    workflows: [${name}]` }) }), [], name);
  }
  assert.deepEqual(paths({ [RELEASE]: attested, [publish]: workflow(["- run: npm publish"], { on: "workflow_run:\n    workflows: Another" }) }), [publish]);
  // Verified by a workflow that its own run starts.
  const verifier = workflow([VERIFY], { on: "workflow_run:\n    workflows: [Release]" });
  assert.deepEqual(paths({ [RELEASE]: workflow([ATTEST, "- run: gh release create v1"], { head: "name: Release" }), [other]: verifier }), []);
  // A workflow that starts by itself stands alone, whatever sits beside it.
  assert.deepEqual(paths({ [RELEASE]: attested, [publish]: lone }), [publish]);
  // Two workflows that call the same third are not one release.
  const build = ".github/workflows/build.yml";
  const good = `permissions: {}\non: push\njobs:\n  b:\n    uses: ./${build}\n  r:\n    steps:\n      ${ATTEST}\n      ${VERIFY}\n      - run: gh release create v1\n`;
  const nightly = `permissions: {}\non: schedule\njobs:\n  b:\n    uses: ./${build}\n  r:\n    steps:\n      - run: gh release create nightly\n`;
  assert.deepEqual(paths({ [RELEASE]: good, [other]: nightly, [build]: workflow(["- run: make"], { on: "workflow_call:" }) }), [other]);
  // A release trigger joins nothing: a release made with the run's own token starts no workflow.
  const onRelease = (steps) => workflow(steps, { on: "release:\n    types: [published]" });
  assert.deepEqual(paths({ [RELEASE]: workflow([ATTEST, "- run: gh release create v1"]), [other]: onRelease([VERIFY]) }), [RELEASE]);
  assert.deepEqual(paths({ [RELEASE]: workflow([ATTEST, VERIFY, "- run: gh release create v1"]), [publish]: onRelease(["- run: npm publish"]) }), [publish]);
});

test("a local file that cannot be read leaves its caller alone", () => {
  const bad = "jobs:\n  a: 1\n b: 2\n";
  const count = (files) => findings(files).length;
  const calls = "permissions: {}\non: push\njobs:\n  a:\n    uses: ./.github/workflows/attest.yml\n  p:\n    steps:\n      - run: npm publish\n";
  assert.equal(count({ [RELEASE]: calls, ".github/workflows/attest.yml": bad }), 0);
  assert.equal(count({ [RELEASE]: workflow(["- uses: ./.github/actions/att", "- run: npm publish"]), ".github/actions/att/action.yml": bad }), 0);
  assert.equal(count({ [RELEASE]: workflow(["- uses: ./.github/actions/att", "- run: npm publish"]) }), 1);
});

test("a workflow that only other repositories call is left to its caller", () => {
  // Reached through a second workflow that only other repositories call.
  const middle = "permissions: {}\non: workflow_call\njobs:\n  p:\n    uses: ./.github/workflows/p.yml\n";
  const inner = { ".github/workflows/p.yml": workflow(["- run: npm publish"], { on: "workflow_call:" }) };
  assert.equal(findings({ ".github/workflows/m.yml": middle, ...inner }).length, 0);
  assert.equal(findings({ ".github/workflows/m.yml": middle.replace("workflow_call", "push"), ...inner }).length, 1);
  // One that also starts by itself is judged, whoever else calls it.
  const both = { ".github/workflows/p.yml": workflow(["- run: npm publish"], { on: "push:\n  workflow_call:" }) };
  assert.equal(findings({ ".github/workflows/m.yml": middle, ...both }).length, 1);
  const count = (files) => findings(files).length;
  const reusable = (on, steps = ["- run: npm publish"]) => ({ [RELEASE]: workflow(steps, { on }) });
  assert.equal(count(reusable("workflow_call:")), 0);
  // What it calls itself does not change that.
  assert.equal(count({ ...reusable("workflow_call:", ["- uses: ./.github/actions/build", "- run: npm publish"]), ".github/actions/build/action.yml": "runs:\n  steps:\n    - run: make\n" }), 0);
  // One that a person can start, or that starts by itself, is judged.
  assert.equal(count(reusable("workflow_call:\n  workflow_dispatch:")), 1);
  assert.equal(count(reusable("workflow_call:\n  push:")), 1);
  // One that a workflow here calls is judged with that caller.
  const calls = "permissions: {}\non: push\njobs:\n  p:\n    uses: ./.github/workflows/release.yml\n";
  assert.equal(count({ ...reusable("workflow_call:"), ".github/workflows/ci.yml": calls }), 1);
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
  assert.equal(releaseFacts("w.yml", () => long).publishes, true);
  assert.deepEqual(findings({ [RELEASE]: "permissions: {}\njobs:\n    stray\n  p: gh release create v1\n" }), []);
  // Shapes that hold no steps hold no facts.
  for (const text of ["- a\n", "jobs: none\n", "jobs:\n  a: text\n", "jobs:\n  a:\n    steps: none\n", "jobs:\n  a:\n    steps:\n      - text\n      - run:\n          nested: true\n", "runs:\n  steps: none\n"]) {
    assert.deepEqual(releaseFacts("w.yml", () => text), { publishes: false, npm: false, attests: false, verifies: false, provenance: false, name: "w.yml", triggers: [], runsAfter: [], calls: [] }, text);
  }
});

test("an action's inputs written on one line are read", () => {
  expect(messages(`- uses: docker/build-push-action@${SHA}\n  with: { push: true, provenance: false }`), NO_ATTEST, "flow inputs");
  expect(messages(`- uses: docker/build-push-action@${SHA}\n  with: { push: false }`), [], "flow, no push");
  assert.deepEqual(stepsOf(parseYaml("jobs:\n  a:\n    steps:\n      - {uses: x@1, with: {a: b}}\n")), [{ uses: "x@1", with: { a: "b" }, env: {}, shell: "" }]);
});

test("every workflow of this repository, and every workflow template, is read whole", () => {
  const here = import.meta.dirname;
  const folders = [join(here, "../../../.github/workflows"), join(here, "../skills/ci-security/assets"), join(here, "../../project-process/skills/releases/assets")];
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
  const NOTHING = { publishes: false, npm: false, attests: false, verifies: false, provenance: false };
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
