// Whether each part of a stack is ready to become a pull request. It changes nothing in the repository.

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { scan } from "./checks.mjs";
import { InputError, openRepo } from "./repo.mjs";

const SHARED = fileURLToPath(new URL("../../../stacked-prs/scripts/stack.mjs", import.meta.url));
const key = ({ check, path, message }) => `${check}\0${path}\0${message}`;

/** What the stacked-prs skill says about the branches: their order, and whether all work is in them. */
function branchesOf(repo, remote, script) {
  if (!existsSync(script)) throw new InputError("the stacked-prs skill, which reads the stack, is not installed beside this one");
  const done = spawnSync(process.execPath, [script, "check", "--repo", repo.root, "--format", "json", ...(remote === undefined ? [] : ["--remote", remote])], { encoding: "utf8" });
  if (done.status === 0 || done.status === 1) return JSON.parse(done.stdout);
  let detail = done.stderr.trim();
  try {
    ({ detail } = JSON.parse(detail));
  } catch {
    // Not an answer of the script, so give it as it is.
  }
  throw new InputError(`the stack cannot be read: ${detail}`);
}

/** The parts of the checked-out stack, lowest first, and what is wrong with them. */
export function checkStack(repo, { remote, now, script = SHARED }) {
  const { start, parts, problems } = branchesOf(repo, remote, script);
  if (parts.length === 0) return { ready: false, stack: [], problems: [...problems, "no part of this stack is still open"] };

  // Each part is reviewed by itself, so each has to be right by itself. A copy keeps the owner's folder as it is.
  const folder = mkdtempSync(join(tmpdir(), "docs-stack-"));
  try {
    const copy = join(folder, "copy");
    repo.git("clone", "-q", "--shared", "--no-checkout", "--", repo.root, copy);
    const wrongAt = (commit) => {
      openRepo(copy).git("-c", "core.hooksPath=/dev/null", "-c", "advice.detachedHead=false", "checkout", "-q", "--force", commit);
      return scan(openRepo(copy), { now, schema: false }).findings.filter((finding) => finding.level === "required");
    };
    const known = new Set(wrongAt(start).map(key));
    for (const { branch } of parts) {
      for (const finding of wrongAt(repo.git("rev-parse", `refs/heads/${branch}`).trim())) {
        if (known.has(key(finding))) continue;
        // Say it once, at the lowest part that has it: that is where it has to be corrected.
        known.add(key(finding));
        problems.push(`'${branch}' is wrong by itself: ${finding.path}${finding.line ? `:${finding.line}` : ""}: ${finding.message}`);
      }
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  return { ready: problems.length === 0, stack: parts, problems };
}
