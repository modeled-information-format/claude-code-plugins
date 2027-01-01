// What `gh stack` would lose or move, found before it runs. It fetches, and changes nothing else.

import { InputError, readStack } from "./tools.mjs";

const split = (text) => text.split("\n").filter(Boolean);

export function remoteOf(tools, asked) {
  const remotes = split(tools.git("remote"));
  if (asked !== undefined) {
    if (!remotes.includes(asked)) throw new InputError(`there is no remote '${asked}'`);
    return asked;
  }
  // In the order that gh stack itself uses. The branch that is checked out decides for the whole stack.
  const branch = tools.tryGit("symbolic-ref", "-q", "--short", "HEAD").out.trim();
  for (const name of [`branch.${branch}.pushRemote`, "remote.pushDefault", `branch.${branch}.remote`, "gh-stack.remote"]) {
    const set = tools.tryGit("config", "--get", name).out.trim();
    // A dot means that the branch follows another one on this computer.
    if (set === "" || set === ".") continue;
    if (!remotes.includes(set)) throw new InputError(`the setting '${name}' names '${set}', which is no remote here; correct it, or name one with --remote, here and for gh stack`);
    return set;
  }
  if (remotes.length === 1) return remotes[0];
  throw new InputError(remotes.length === 0 ? "this repository has no remote" : `this repository has ${remotes.length} remotes; name one with --remote, here and for gh stack`);
}

/** The branches of these names that the remote has, with their commits. */
function onRemote(tools, remote, names) {
  const wanted = new Set(names.map((name) => `refs/heads/${name}`));
  const rows = split(tools.git("ls-remote", "--heads", remote, ...wanted)).map((line) => line.split("\t"));
  return new Map(rows.filter(([, ref]) => wanted.has(ref)).map(([commit, ref]) => [ref.slice("refs/heads/".length), commit]));
}

/**
 * Commits that only the remote has. `gh stack push` fetches and then forces, so its lease never
 * protects them. A commit that this branch held before, or whose change it still holds, is
 * the ordinary result of a rebase and no loss. Neither is one that the trunk holds.
 */
function onlyThere(tools, branch, theirs, trunk) {
  const past = split(tools.tryGit("reflog", "show", "--format=%H", `refs/heads/${branch}`, "--").out).filter((commit) => tools.commitOf(commit) !== null);
  const unknown = split(tools.git("rev-list", theirs, "--not", `refs/heads/${branch}`, ...new Set(past), ...(tools.commitOf(trunk) === null ? [] : [trunk])));
  if (unknown.length === 0) return [];
  const same = new Set(split(tools.git("cherry", `refs/heads/${branch}`, theirs)).filter((line) => line.startsWith("- ")).map((line) => line.slice(2)));
  return unknown.filter((commit) => !same.has(commit)).map((commit) => tools.git("log", "-1", "--format=%h %an: %s", commit).trim());
}

/** A checkout of the trunk that `gh stack` moves forward, wherever it is. */
function trunkCheckout(tools, trunk, remote) {
  const place = tools.git("worktree", "list", "--porcelain", "-z").split("\0\0").find((entry) => entry.split("\0").includes(`branch refs/heads/${trunk}`));
  const theirs = onRemote(tools, remote, [trunk]).get(trunk);
  if (place === undefined || theirs === undefined || theirs === tools.commitOf(`refs/heads/${trunk}`)) return null;
  return place.split("\0")[0].replace(/^worktree /, "");
}

export function guard(tools, { before, branches, remote: asked }) {
  const remote = remoteOf(tools, asked);
  const problems = [];
  const moves = [];
  if (before === "init" || before === "add") {
    if (tools.tryGit("symbolic-ref", "-q", "HEAD").code !== 0) {
      const start = `'git switch -c ${branches[0] ?? "<branch>"}'`;
      problems.push(`no branch is checked out here, and gh stack ${before} fails without one: ${before === "init" ? `run ${start} first, and init adopts the branch` : `go back to the stack with 'git switch <its top branch>', or start one with ${start} and gh stack init`}`);
    }
    const there = onRemote(tools, remote, branches);
    for (const name of branches) {
      if (tools.commitOf(`refs/heads/${name}`) === null && there.has(name)) {
        problems.push(`'${name}' is on '${remote}' and not here, so gh stack would start an empty branch of that name, and a later push would replace the work: choose another name, or get it first with 'git fetch ${remote}' and 'git branch ${name} ${remote}/${name}'`);
      }
    }
    return { safe: problems.length === 0, before, remote, problems, moves };
  }
  const stack = readStack(tools);
  if (before !== "push") {
    const folder = trunkCheckout(tools, stack.trunk, remote);
    if (folder !== null) moves.push(`'${stack.trunk}' is checked out in '${folder}', and gh stack brings that folder up to date if it has no uncommitted work`);
  }
  // A rebase stays on this computer.
  if (before === "rebase") return { safe: true, before, remote, problems, moves };
  const active = stack.branches.filter((branch) => !branch.done).map((branch) => branch.name);
  const found = onRemote(tools, remote, [...active, stack.trunk]);
  if (found.size > 0) tools.git("fetch", "-q", "--no-tags", remote, ...[...found.keys()].map((name) => `+refs/heads/${name}:refs/remotes/${remote}/${name}`));
  for (const [name, theirs] of found) {
    if (name === stack.trunk) continue;
    // `sync` takes over commits that were only added on top.
    if (before === "sync" && tools.tryGit("merge-base", "--is-ancestor", `refs/heads/${name}`, theirs).code === 0) continue;
    const lost = onlyThere(tools, name, theirs, `refs/remotes/${remote}/${stack.trunk}`);
    if (lost.length > 0) problems.push(`'${name}' on '${remote}' has ${lost.length === 1 ? "a commit" : `${lost.length} commits`} that this computer's branch never had, and a push would discard: ${lost.slice(0, 5).join("; ")}${lost.length > 5 ? "; and more" : ""}`);
  }
  return { safe: problems.length === 0, before, remote, problems, moves };
}

/** Whether each part stands on the one below it and holds something. */
export function check(tools, asked) {
  const { trunk, branches } = readStack(tools);
  const start = trunkRef(tools, trunk, asked);
  const problems = [];
  const parts = [];
  const open = branches.filter((branch) => !branch.done);
  let below = null;
  let left = null;
  for (const { name, pr } of open) {
    const tip = `refs/heads/${name}`;
    if (tools.commitOf(tip) === null) throw new InputError(`the branch '${name}' of this stack is not on this computer`);
    // The trunk may have moved on; what counts is where the stack left it.
    const from = below === null ? tools.git("merge-base", start, tip).trim() : `refs/heads/${below}`;
    left ??= from;
    if (tools.tryGit("merge-base", "--is-ancestor", from, tip).code !== 0) problems.push(`'${name}' does not stand on '${below}': run gh stack rebase`);
    const files = split(tools.git("diff", "--name-only", "--no-renames", `${from}...${tip}`, "--"));
    if (files.length === 0) problems.push(`'${name}' changes nothing`);
    if (split(tools.git("rev-list", "--merges", `${from}..${tip}`)).length > 0) problems.push(`'${name}' holds a merge commit, and a stack has to be linear`);
    parts.push({ branch: name, base: below ?? trunk, files: files.length, pr });
    below = name;
  }
  const loose = split(tools.git("status", "--porcelain")).map((line) => line.slice(3));
  if (loose.length > 0) problems.push(`not committed, so no part has it: ${loose.slice(0, 5).join(", ")}${loose.length > 5 ? ", and more" : ""}`);
  return { ready: problems.length === 0, trunk, start: left, parts, problems };
}

/** The remote's copy of the trunk, because the one on this computer is often behind. */
function trunkRef(tools, trunk, asked) {
  const here = `refs/heads/${trunk}`;
  if (tools.git("remote") === "") return here;
  const copy = `refs/remotes/${remoteOf(tools, asked)}/${trunk}`;
  return tools.commitOf(copy) === null ? here : copy;
}
