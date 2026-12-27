// Runs Git and the GitHub command line. Nothing here changes a branch or a file.

import { spawnSync } from "node:child_process";

export class InputError extends Error {}
export class ToolError extends Error {}

/** Git sets these for its hooks. They would name another repository than the one asked for. */
const ELSEWHERE = ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_PREFIX"];

export function openTools(folder) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !ELSEWHERE.includes(name)));
  Object.assign(env, { GH_PROMPT_DISABLED: "1", GH_STACK_NO_UPDATE_NOTIFIER: "1", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" });
  const start = (program, args, input) => {
    const done = spawnSync(program, args, { cwd: folder, env, input: input ?? "", encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    if (done.error?.code === "ENOENT") throw new ToolError(`'${program}' is not installed`);
    if (done.error) throw new ToolError(`'${program}' could not run: ${done.error.message}`);
    return { code: done.status, out: done.stdout, err: done.stderr.trim() };
  };
  const tryGit = (...args) => start("git", ["--no-optional-locks", ...args]);
  const git = (...args) => {
    const done = tryGit(...args);
    if (done.code !== 0) throw new InputError(`Git failed at '${args[0]}': ${done.err || `exit ${done.code}`}`);
    return done.out;
  };
  const gh = (...args) => start("gh", args);
  const ghJson = (...args) => {
    const done = gh(...args);
    if (done.code !== 0) throw new ToolError(`'gh ${args.slice(0, 3).join(" ")}' failed: ${done.err || `exit ${done.code}`}`);
    try {
      return JSON.parse(done.out);
    } catch {
      throw new ToolError(`'gh ${args.slice(0, 3).join(" ")}' gave no JSON`);
    }
  };
  git("rev-parse", "--git-dir");
  const commitOf = (name) => {
    const done = tryGit("rev-parse", "--verify", "-q", "--end-of-options", `${name}^{commit}`);
    return done.code === 0 ? done.out.trim() : null;
  };
  /** The changes of a range as one hash, with so many of the lines around them, so that the same work is known again. */
  const patchOf = (from, to, around) => start("git", ["patch-id", "--stable"], git("diff", "--no-ext-diff", "--no-textconv", "--no-color", "--binary", `--unified=${around}`, from, to, "--")).out.split(" ")[0];
  return { git, tryGit, gh, ghJson, commitOf, patchOf };
}

/** The stack that the checked-out branch belongs to, lowest branch first, as `gh stack` records it. */
export function readStack(tools) {
  const done = tools.gh("stack", "view", "--json");
  if (done.code === 2) throw new InputError("the branch that is checked out here is in no stack");
  if (done.code !== 0) throw new ToolError(/unknown command/.test(done.err) ? "the 'gh stack' extension is not installed" : `'gh stack view' failed: ${done.err || `exit ${done.code}`}`);
  try {
    const { trunk, branches } = JSON.parse(done.out);
    return { trunk, branches: branches.map(({ name, isMerged, isQueued, pr }) => ({ name, done: isMerged === true || isQueued === true, pr: pr?.number ?? null })) };
  } catch {
    throw new ToolError("'gh stack view --json' gave no stack");
  }
}
