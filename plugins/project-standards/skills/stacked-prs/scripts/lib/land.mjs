// Whether a stack may be merged, and whether a merge delivered all of it. It only reads.

import { InputError, readStack, ToolError } from "./tools.mjs";

const FIELDS = "number,title,state,isDraft,headRefName,headRefOid,baseRefName,reviewDecision,statusCheckRollup,mergeCommit,url";
const KIND = { SUCCESS: "good", NEUTRAL: "good", SKIPPED: "skipped", PENDING: "running", EXPECTED: "running", QUEUED: "running", IN_PROGRESS: "running" };

const view = (tools, number) => tools.ghJson("pr", "view", String(number), "--json", FIELDS);

/** One name and one state for each check, from either of the two kinds that GitHub reports. */
function checksOf({ statusCheckRollup }) {
  const latest = new Map();
  const doubtful = new Set();
  for (const one of statusCheckRollup ?? []) {
    const name = one.context ?? [one.workflowName, one.name].filter(Boolean).join(" / ");
    const kind = KIND[one.context !== undefined ? one.state : one.status === "COMPLETED" ? one.conclusion : "PENDING"] ?? "failed";
    const began = one.startedAt ?? one.completedAt ?? "";
    // A run that waits has no time yet, or the year 1, and is newer than each one that has.
    const at = kind === "running" && (began === "" || began.startsWith("0001")) ? "9999" : began;
    if (kind === "failed") doubtful.add(name);
    // A check that was run again counts by its last run.
    if (!latest.has(name) || latest.get(name).at <= at) latest.set(name, { at, kind });
  }
  const states = new Map([...latest].map(([name, { kind }]) => [name, kind]));
  return { states, doubtful: [...doubtful].filter((name) => states.get(name) === "good") };
}

/** The open pull request of this repository whose branch is `branch`, or undefined. */
const openOn = (tools, branch) => tools.ghJson("pr", "list", "--head", branch, "--state", "open", "--json", "number,isCrossRepository").find((pr) => pr.isCrossRepository !== true);

/** The stack of this folder, or null where there is none. */
function stackHere(tools) {
  try {
    return readStack(tools);
  } catch (error) {
    // Pull requests can be checked from a folder that has no stack.
    if (error instanceof InputError || error instanceof ToolError) return null;
    throw error;
  }
}

const defaultBranch = (tools) => tools.ghJson("repo", "view", "--json", "defaultBranchRef").defaultBranchRef?.name;

/** Whether a stack may stand on this branch. The trunk can have an open pull request too, such as main into production. */
const isTrunk = (tools, branch) => defaultBranch(tools) === branch || stackHere(tools)?.trunk === branch;

/** `numbers` are the pull requests to merge, lowest first. */
export function land(tools, numbers, { unchecked = false } = {}) {
  const problems = [];
  const notes = [];
  const parts = numbers.map((number) => view(tools, number)).map((pr) => ({ pr, checks: checksOf(pr).states, doubtful: checksOf(pr).doubtful }));
  const every = new Set(parts.flatMap(({ checks }) => [...checks.keys()]));
  const ran = new Set(parts.flatMap(({ checks }) => [...checks].filter(([, state]) => state !== "skipped").map(([name]) => name)));
  parts.forEach(({ pr, checks, doubtful }, index) => {
    const say = (text) => problems.push(`#${pr.number} ${text}`);
    if (pr.state !== "OPEN") say(`is ${pr.state.toLowerCase()}, not open`);
    if (pr.isDraft) say("is a draft");
    if (index > 0 && pr.baseRefName !== parts[index - 1].pr.headRefName) say(`stands on '${pr.baseRefName}', not on '${parts[index - 1].pr.headRefName}': the order is wrong, or one is left out`);
    const under = index === 0 ? openOn(tools, pr.baseRefName) : undefined;
    if (under !== undefined && !isTrunk(tools, pr.baseRefName)) say(`stands on '${pr.baseRefName}', which is #${under.number} and still open: the merge would take that one too, so name it here`);
    if (["CHANGES_REQUESTED", "REVIEW_REQUIRED"].includes(pr.reviewDecision)) say(pr.reviewDecision === "CHANGES_REQUESTED" ? "has a review that asks for changes" : "still needs a review");
    const named = (state) => [...checks].filter(([, one]) => one === state).map(([name]) => name);
    if (named("failed").length > 0) say(`has failed checks: ${named("failed").join(", ")}`);
    if (named("running").length > 0) say(`has checks that have not finished: ${named("running").join(", ")}`);
    const missing = [...every].filter((name) => !checks.has(name));
    if (missing.length > 0) say(`never ran checks that another part ran: ${missing.join(", ")}`);
    const skipped = named("skipped").filter((name) => ran.has(name));
    if (skipped.length > 0) say(`skipped checks that another part ran: ${skipped.join(", ")}`);
    if (doubtful.length > 0) notes.push(`#${pr.number}: good in the last run, after another run failed: ${doubtful.join(", ")}. If the two runs had different triggers, the failure still counts`);
    if (tools.commitOf(`refs/heads/${pr.headRefName}`) !== null && tools.commitOf(`refs/heads/${pr.headRefName}`) !== pr.headRefOid) say(`is not the same as '${pr.headRefName}' on this computer: push or fetch first`);
  });
  if (every.size === 0) {
    // Checks that have not appeared yet look the same as a project that has none.
    if (unchecked) notes.push("no part has any check: say so before you ask for the merge");
    else problems.push("no part has any check: wait until they appear, or add --no-checks if the owner knows that this project has none");
  }
  return { ready: problems.length === 0, parts: parts.map(({ pr, checks }) => ({ number: pr.number, title: pr.title, checks: checks.size })), problems, notes };
}

/**
 * How the reviewed range arrived in `commit`: the "same", "near" where others changed the lines around it,
 * or "changed". After a squash, one commit holds the part. After a rebase merge, all since the part below do.
 */
function arrival(tools, reviewed, starts, commit) {
  const same = (around) => starts.some((start) => start !== null && tools.patchOf(...reviewed, around) === tools.patchOf(start, commit, around));
  return same(3) ? "same" : same(0) ? "near" : "changed";
}

export function landed(tools, numbers, { base: asked, remote }) {
  const problems = [];
  const notes = [];
  const parts = numbers.map((number) => view(tools, number));
  // The stack that is checked out here says where they went only if it holds them.
  const stack = asked === undefined ? stackHere(tools) : null;
  const base = asked ?? (stack?.branches.some(({ name }) => name === parts[0].headRefName) ? stack.trunk : defaultBranch(tools));
  for (const pr of parts) if (pr.state !== "MERGED") problems.push(`#${pr.number} is ${pr.state.toLowerCase()}, not merged`);
  tools.git("fetch", "-q", "--no-tags", remote, `+refs/heads/${base}:refs/remotes/${remote}/${base}`);
  const trunk = `refs/remotes/${remote}/${base}`;
  const signed = [];
  let below = null;
  for (const pr of parts) {
    const commit = pr.mergeCommit?.oid;
    if (pr.state !== "MERGED" || commit === undefined) {
      below = null;
      continue;
    }
    if (tools.commitOf(commit) === null || tools.tryGit("merge-base", "--is-ancestor", commit, trunk).code !== 0) {
      problems.push(`'${base}' does not hold #${pr.number}`);
      below = null;
      continue;
    }
    // The change that arrived is compared with the one that was reviewed, where Git still has both.
    const start = tools.commitOf(`${commit}^1`);
    if (tools.commitOf(pr.headRefOid) === null) tools.tryGit("fetch", "-q", "--no-tags", remote, `refs/pull/${pr.number}/head`);
    const under = parts[parts.indexOf(pr) - 1]?.headRefOid ?? null;
    const from = tools.commitOf(pr.headRefOid) === null ? null : under === null || tools.commitOf(under) === null ? tools.git("merge-base", start, pr.headRefOid).trim() : under;
    if (from === null) notes.push(`#${pr.number}: its own commits are gone, so what arrived could not be compared`);
    else {
      const how = arrival(tools, [from, pr.headRefOid], [start, below], commit);
      if (how === "near") notes.push(`#${pr.number}: the same lines arrived, but those around them differ, so look whether they are in the right place: git show ${commit.slice(0, 9)}`);
      if (how === "changed") problems.push(`#${pr.number} did not arrive as it was reviewed: compare 'git diff ${from.slice(0, 9)} ${pr.headRefOid.slice(0, 9)}' with 'git diff ${start.slice(0, 9)} ${commit.slice(0, 9)}'`);
    }
    const verified = tools.gh("api", `repos/{owner}/{repo}/commits/${commit}`, "--jq", ".commit.verification.verified");
    signed.push({ number: pr.number, commit, signed: verified.code === 0 ? verified.out.trim() === "true" : null });
    below = commit;
  }
  if (parts.length === 0) throw new InputError("no pull request was named");
  return { complete: problems.length === 0, commits: signed, problems, notes };
}
