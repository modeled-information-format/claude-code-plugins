// Whether a stack may be merged, and whether a merge delivered all of it. It only reads.

import { InputError } from "./tools.mjs";

const FIELDS = "number,title,state,isDraft,headRefName,headRefOid,baseRefName,reviewDecision,statusCheckRollup,mergeCommit,url";
const GOOD = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

const view = (tools, number) => tools.ghJson("pr", "view", String(number), "--json", FIELDS);

/** One name and one state for each check, from either of the two kinds that GitHub reports. */
function checksOf({ statusCheckRollup }) {
  const latest = new Map();
  for (const one of statusCheckRollup ?? []) {
    const name = one.context ?? [one.workflowName, one.name].filter(Boolean).join(" / ");
    const at = one.startedAt ?? one.completedAt ?? "";
    const state = one.context !== undefined ? one.state : one.status === "COMPLETED" ? one.conclusion : "PENDING";
    // A check that was run again counts by its last run.
    if (!latest.has(name) || latest.get(name).at <= at) latest.set(name, { at, state });
  }
  return new Map([...latest].map(([name, { state }]) => [name, GOOD.has(state) ? "good" : ["PENDING", "EXPECTED", "QUEUED", "IN_PROGRESS"].includes(state) ? "running" : "failed"]));
}

/** `numbers` are the pull requests to merge, lowest first. */
export function land(tools, numbers) {
  const problems = [];
  const parts = numbers.map((number) => view(tools, number)).map((pr) => ({ pr, checks: checksOf(pr) }));
  const every = new Set(parts.flatMap(({ checks }) => [...checks.keys()]));
  parts.forEach(({ pr, checks }, index) => {
    const say = (text) => problems.push(`#${pr.number} ${text}`);
    if (pr.state !== "OPEN") say(`is ${pr.state.toLowerCase()}, not open`);
    if (pr.isDraft) say("is a draft");
    if (index > 0 && pr.baseRefName !== parts[index - 1].pr.headRefName) say(`stands on '${pr.baseRefName}', not on '${parts[index - 1].pr.headRefName}': the order is wrong, or one is left out`);
    if (["CHANGES_REQUESTED", "REVIEW_REQUIRED"].includes(pr.reviewDecision)) say(pr.reviewDecision === "CHANGES_REQUESTED" ? "has a review that asks for changes" : "still needs a review");
    const named = (state) => [...checks].filter(([, one]) => one === state).map(([name]) => name);
    if (named("failed").length > 0) say(`has failed checks: ${named("failed").join(", ")}`);
    if (named("running").length > 0) say(`has checks that have not finished: ${named("running").join(", ")}`);
    const missing = [...every].filter((name) => !checks.has(name));
    if (missing.length > 0) say(`never ran checks that another part ran: ${missing.join(", ")}`);
    if (tools.commitOf(`refs/heads/${pr.headRefName}`) !== null && tools.commitOf(`refs/heads/${pr.headRefName}`) !== pr.headRefOid) say(`is not the same as '${pr.headRefName}' on this computer: push or fetch first`);
  });
  const notes = every.size === 0 ? ["no part has any check: say so before you ask for the merge"] : [];
  return { ready: problems.length === 0, parts: parts.map(({ pr, checks }) => ({ number: pr.number, title: pr.title, checks: checks.size })), problems, notes };
}

export function landed(tools, numbers, { base, remote }) {
  const problems = [];
  const notes = [];
  const parts = numbers.map((number) => view(tools, number));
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
    const start = below ?? tools.commitOf(`${commit}^1`);
    if (tools.commitOf(pr.headRefOid) === null) tools.tryGit("fetch", "-q", "--no-tags", remote, `refs/pull/${pr.number}/head`);
    const under = parts[parts.indexOf(pr) - 1]?.headRefOid ?? null;
    const from = tools.commitOf(pr.headRefOid) === null ? null : under === null || tools.commitOf(under) === null ? tools.git("merge-base", start, pr.headRefOid).trim() : under;
    if (from === null) notes.push(`#${pr.number}: its own commits are gone, so what arrived could not be compared`);
    else if (tools.patchOf(from, pr.headRefOid) !== tools.patchOf(start, commit)) problems.push(`#${pr.number} did not arrive as it was reviewed: compare 'git diff ${from.slice(0, 9)} ${pr.headRefOid.slice(0, 9)}' with 'git diff ${start.slice(0, 9)} ${commit.slice(0, 9)}'`);
    const verified = tools.gh("api", `repos/{owner}/{repo}/commits/${commit}`, "--jq", ".commit.verification.verified");
    signed.push({ number: pr.number, commit, signed: verified.code === 0 ? verified.out.trim() === "true" : null });
    below = commit;
  }
  if (parts.length === 0) throw new InputError("no pull request was named");
  return { complete: problems.length === 0, commits: signed, problems, notes };
}
