// Whether a stack of branches is ready to become pull requests. It changes nothing in the repository.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { scan } from "./checks.mjs";
import { InputError, openRepo } from "./repo.mjs";

const key = ({ check, path, message }) => `${check}\0${path}\0${message}`;

/** What is wrong with `branches`, lowest first, which together should turn `base` into `finished`. */
export function checkStack(repo, { base, finished, branches, now }) {
  const commitOf = (name) => {
    try {
      return repo.git("rev-parse", "--verify", "-q", "--end-of-options", `${name}^{commit}`).trim();
    } catch {
      throw new InputError(`'${name}' is no branch or commit of this repository`);
    }
  };
  const holds = (upper, lower) => repo.git("rev-list", "--count", lower, `^${upper}`).trim() === "0";
  const differs = (from, to) => repo.git("diff", "--no-renames", "--name-only", "-z", from, to, "--").split("\0").filter(Boolean);
  const end = commitOf(finished);
  // The place where the work began: the base may have moved on since then.
  const start = repo.git("merge-base", commitOf(base), end).trim();
  const problems = [];
  // Files taken from the finished work would undo what the base gained since then.
  const from = repo.git("merge-base", commitOf(base), commitOf(branches[0])).trim();
  if (from !== start) problems.push(holds(from, start) ? `'${branches[0]}' starts from a newer '${base}' than the finished work, so it can undo what '${base}' gained: bring the finished work up to date with '${base}' first, and build the branches again` : `'${branches[0]}' starts from an older '${base}' than the finished work: build the branches again from '${base}'`);
  const steps = [];
  let below = { name: base, commit: start };
  for (const name of branches) {
    const commit = commitOf(name);
    if (!holds(commit, below.commit)) problems.push(`'${name}' does not build on '${below.name}'`);
    const files = differs(below.commit, commit);
    if (files.length === 0) problems.push(`'${name}' changes nothing`);
    steps.push({ branch: name, base: below.name, files, commit });
    below = { name, commit };
  }
  const missing = differs(below.commit, end);
  if (missing.length > 0) problems.push(`the top branch, '${below.name}', is not the same as the finished work: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? `, and ${missing.length - 5} more` : ""}`);
  const touched = new Set([...differs(start, end), ...steps.flatMap((step) => step.files)]);
  const left = [...repo.uncommitted()];
  const forgotten = left.filter((path) => touched.has(path));
  if (forgotten.length > 0) problems.push(`these files of the stack have changes that are not committed, so no branch has them: ${forgotten.join(", ")}`);

  // Each step is merged by itself, so each has to be right by itself. A copy keeps the owner's folder as it is.
  const folder = mkdtempSync(join(tmpdir(), "docs-stack-"));
  try {
    const copy = join(folder, "copy");
    repo.git("clone", "-q", "--shared", "--no-checkout", "--", repo.root, copy);
    const wrongAt = (commit) => {
      openRepo(copy).git("-c", "core.hooksPath=/dev/null", "-c", "advice.detachedHead=false", "checkout", "-q", "--force", commit);
      return scan(openRepo(copy), { now, schema: false }).findings.filter((finding) => finding.level === "required");
    };
    const known = new Set(wrongAt(start).map(key));
    for (const finding of wrongAt(end)) {
      if (!known.has(key(finding))) problems.push(`the finished work is wrong: ${finding.path}${finding.line ? `:${finding.line}` : ""}: ${finding.message}`);
      known.add(key(finding));
    }
    for (const step of steps) {
      for (const finding of wrongAt(step.commit)) if (!known.has(key(finding))) problems.push(`'${step.branch}' is wrong by itself: ${finding.path}${finding.line ? `:${finding.line}` : ""}: ${finding.message}`);
      delete step.commit;
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  return { ready: problems.length === 0, stack: steps, problems, not_committed: left.filter((path) => !touched.has(path)) };
}
