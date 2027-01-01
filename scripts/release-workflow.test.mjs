// Only the push of a version tag signs or publishes a release. A run of release.yml
// that somebody starts by hand is a dry run on every ref, on a version tag too.
//
// No workflow is started: the test reads the conditions and evaluates them for each
// event. It ignores `needs`, so each job and step has to be guarded by itself.
// Run: node --test scripts/release-workflow.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workflow = readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8");

// Everything that a run by hand may do. Add a job or step here only if it does not
// publish, push, sign, attest, change a release, or start a workflow that does.
const DRY_RUN = [
  "meta: Checkout repository",
  "meta: Resolve artifact name and version",
  "full-checks: Checkout repository",
  "full-checks: Set up Node.js",
  "full-checks: Get gh-stack",
  "full-checks: Install Claude Code CLI (pinned)",
  "full-checks: Install dependencies",
  "full-checks: Run the full checks",
  "build: Checkout repository",
  "build: Build marketplace tarball",
  "build: Record subject (name + digest) for the seam",
  "build: Upload build artifact",
  "sbom: Checkout repository",
  "sbom: Download build artifacts",
  "sbom: Generate CycloneDX SBOM",
  "sbom: Upload SBOM artifact",
  "gate-sast",
  "gate-sca",
  "gate-trivy",
  "gate-shellcheck",
  "gate-semgrep",
  "gate-secrets",
  "gate-manifest",
];

const GUARD = /^ +if: github\.event_name == 'push' && startsWith\(github\.ref, 'refs\/tags\/'\)\n/gm;

/** The blocks of a list or mapping whose first lines match this pattern. */
const blocks = (text, start) => text.split(new RegExp(`^(?=${start})`, "m")).slice(1);

/** Whether a condition holds. Its operators and texts mean the same in JavaScript;
 *  a condition that uses anything else throws, which fails the test. */
function holds(condition = "true", github) {
  const evaluate = new Function("github", "startsWith", `"use strict"; return (${condition});`);
  return Boolean(evaluate(github, (text, start) => text.startsWith(start)));
}

/** Each step, and each job that calls another workflow, that runs for this event. */
function running(text, github) {
  const code = text.replace(/^\s*#.*\n/gm, "");
  return blocks(code.slice(code.search(/^jobs:$/m)), " {2}[\\w-]+:").flatMap((job) => {
    const name = /^ {2}([\w-]+):/.exec(job)[1];
    const [head, steps] = job.split(/^ {4}steps:$/m);
    if (!holds(/^ {4}if: (.+)$/m.exec(head)?.[1], github)) return [];
    if (steps === undefined) return [name];
    return blocks(steps, " {6}- ")
      .filter((step) => holds(/^(?: {6}- | {8})if: (.+)$/m.exec(step)?.[1], github))
      .map((step) => `${name}: ${/^(?: {6}- | {8})name: (.+)$/m.exec(step)?.[1] ?? step.trim()}`);
  });
}

const tag = { ref: "refs/tags/v1.2.3" };
const pushed = { event_name: "push", ...tag };
const byHand = { event_name: "workflow_dispatch", ...tag };

test("a pushed version tag starts the workflow and runs every job and step", () => {
  assert.match(workflow, /^ {2}push:\n {4}tags:\n {6}- "v\*\.\*\.\*"\n/m);
  const everything = running(workflow.replace(/^ +if: .*\n/gm, ""), pushed);
  assert.deepEqual(running(workflow, pushed), everything);
  assert.deepEqual(everything.filter((place) => !DRY_RUN.includes(place)), [
    "build: Attest build provenance",
    "sbom: Attest SBOM",
    "attest-sast",
    "attest-sca",
    "attest-iac-license",
    "attest-shellcheck",
    "attest-semgrep",
    "attest-secrets",
    "attest-manifest",
    "sign-catalog",
    "vex",
    "verify: Checkout repository",
    "verify: Install cosign",
    "verify: Download all artifacts",
    "verify: Download cosign bundle",
    "verify: Fail-closed attestation + catalog-signature verification",
    "publish: Download all artifacts",
    "publish: Download cosign bundle",
    "publish: Generate checksums",
    "publish: Mint release app token (publish identity)",
    "publish: Create GitHub Release",
  ]);
});

test("a run by hand does only the dry run, on any ref", () => {
  for (const ref of [tag.ref, "refs/heads/main", "refs/heads/v1.2.3"]) {
    assert.deepEqual(running(workflow, { ...byHand, ref }), DRY_RUN, ref);
  }
});

test("nothing is built or signed before the full checks pass, and the tarball is built once", () => {
  for (const job of ["build", "sign-catalog"]) assert.match(workflow, new RegExp(`^ {2}${job}:\\n(?: {4}.*\\n)*? {4}needs: \\[meta, full-checks\\]$`, "m"), job);
  assert.equal(workflow.match(/git archive/g).length, 1);
});

test("each guard counts: without any one of them a run by hand does more", () => {
  const guards = [...workflow.matchAll(GUARD)];
  assert.equal(guards.length, 13);
  for (const { 0: line, index } of guards) {
    const onlyTheTag = line.replace("github.event_name == 'push' && ", "");
    for (const weaker of ["", onlyTheTag]) {
      const changed = workflow.slice(0, index) + weaker + workflow.slice(index + line.length);
      assert.notDeepEqual(running(changed, byHand), DRY_RUN, `the guard at character ${index}`);
    }
  }
});
