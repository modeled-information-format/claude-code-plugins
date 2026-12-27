// A stand-in for gh and for GitHub, so that tests and evals can open and merge pull requests
// without touching a real one. Its state is stand-in.json beside the bare repository that
// `origin` names. Work on branches is done by the real gh-stack program.

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const fail = (text, code = 1) => {
  process.stderr.write(`${text}\n`);
  process.exit(code);
};
const start = (program, list, options = {}) => spawnSync(program, list, { encoding: "utf8", ...options });
const git = (...list) => {
  const done = start("git", list);
  if (done.status !== 0) fail(done.stderr.trim());
  return done.stdout.trim();
};

if (args[0] === "--version") {
  process.stdout.write("gh version 2.108.0 (test server)\n");
  process.exit(0);
}
const origin = start("git", ["remote", "get-url", "origin"]).stdout.trim();
if (!existsSync(join(origin, "HEAD"))) fail("none of the git remotes configured for this repository point to a known GitHub host");
const file = join(origin, "stand-in.json");
const server = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
Object.assign(server, { extension: true, checks: ["build", "test", "lint"], prs: [], log: [], ...server });
const save = () => writeFileSync(file, `${JSON.stringify(server, null, 2)}\n`);
server.log.push(args.join(" "));
save();

const flag = (name) => args.includes(name);
// Asking how a command works never runs it, as in the real program.
const asksForHelp = flag("--help") || flag("-h");
const value = (...names) => {
  for (const name of names) {
    if (args.includes(name)) return args[args.indexOf(name) + 1];
    const joined = args.find((one) => one.startsWith(`${name}=`));
    if (joined) return joined.slice(name.length + 1);
  }
  return undefined;
};
const print = (data) => {
  const query = value("-q", "--jq");
  const text = JSON.stringify(data, null, 2);
  if (query === undefined) return process.stdout.write(`${text}\n`);
  const done = start("jq", ["-r", query], { input: text });
  return done.status === 0 ? process.stdout.write(done.stdout) : fail(done.stderr);
};
const there = (branch) => start("git", ["--git-dir", origin, "rev-parse", "-q", "--verify", `refs/heads/${branch}`]).stdout.trim() || null;
const find = (word) => {
  const branch = word ?? git("branch", "--show-current");
  return server.prs.find((pr) => String(pr.number) === String(branch).split("/").pop() || pr.headRefName === branch) ?? fail(`no pull requests found for "${branch}"`);
};
const newPr = (headRefName, baseRefName, title, body, isDraft) => {
  const number = 1 + Math.max(0, ...server.prs.map((pr) => pr.number));
  const pr = { number, title, body, state: "OPEN", isDraft, headRefName, baseRefName, checks: Object.fromEntries(server.checks.map((name) => [name, "SUCCESS"])), mergeCommit: null, url: `https://github.example/ana/tidepool/pull/${number}` };
  server.prs.push(pr);
  return pr;
};
const show = (pr) => ({
  ...pr,
  headRefOid: pr.headRefOid ?? there(pr.headRefName),
  mergeStateStatus: "CLEAN", mergeable: "MERGEABLE", reviewDecision: "", author: { login: "ana" },
  statusCheckRollup: Object.entries(pr.checks).map(([name, state]) => ({ name, workflowName: "CI", status: state === "PENDING" ? "IN_PROGRESS" : "COMPLETED", conclusion: state === "PENDING" ? "" : state, startedAt: "2026-01-01T00:00:00Z" })),
});
const pick = (data) => {
  const fields = value("--json")?.split(",");
  const one = (pr) => (fields ? Object.fromEntries(fields.map((name) => [name, show(pr)[name] ?? null])) : show(pr));
  return Array.isArray(data) ? data.map(one) : one(data);
};
const bodyOf = () => {
  const from = value("--body-file", "-F");
  return from === undefined ? value("--body", "-b") : readFileSync(from === "-" ? 0 : from, "utf8");
};

/** Merge pull requests, lowest first, as GitHub does: one commit for each, and the rest moved. */
function merge(prs, method) {
  const base = prs[0].baseRefName;
  const bad = prs.flatMap((pr) => [
    ...(pr.state === "OPEN" ? [] : [`#${pr.number} is not open`]),
    ...(pr.isDraft ? [`#${pr.number} is still a draft`] : []),
    ...(server.required ?? server.checks).filter((name) => pr.checks[name] !== "SUCCESS").map((name) => `#${pr.number}: required status check "${name}" is ${pr.checks[name] === undefined ? "expected" : pr.checks[name].toLowerCase()}`),
  ]);
  const bare = (...list) => git("--git-dir", origin, ...list);
  let below = there(base);
  for (const pr of prs) {
    if (start("git", ["--git-dir", origin, "merge-base", "--is-ancestor", below, there(pr.headRefName)]).status !== 0) bad.push(`#${pr.number} is not up to date: the stack has to be linear`);
    below = there(pr.headRefName);
  }
  if (bad.length > 0) fail(`merge failed: ${bad.join("; ")}\nStack merges are atomic, so nothing was merged`);
  let tip = there(base);
  for (const pr of prs) {
    pr.headRefOid = there(pr.headRefName);
    if (method === "squash") tip = bare("-c", "user.name=ana", "-c", "user.email=ana@example.invalid", "commit-tree", "-p", tip, "-m", `${pr.title} (#${pr.number})`, `${pr.headRefOid}^{tree}`);
    else tip = pr.headRefOid;
    Object.assign(pr, { state: "MERGED", mergeCommit: { oid: tip }, method });
  }
  bare("update-ref", `refs/heads/${base}`, tip);
  const folder = mkdtempSync(join(tmpdir(), "stand-in-"));
  const from = (...list) => git("-C", folder, "-c", "user.name=ana", "-c", "user.email=ana@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...list);
  git("clone", "-q", origin, folder);
  let [onto, old] = [tip, prs.at(-1).headRefOid];
  let up = server.prs.find((pr) => pr.state === "OPEN" && pr.baseRefName === prs.at(-1).headRefName);
  if (up) up.baseRefName = base;
  while (up) {
    const was = there(up.headRefName);
    from("checkout", "-q", "-B", up.headRefName, was);
    from("rebase", "-q", "--onto", onto, old);
    from("push", "-q", "--force", "origin", up.headRefName);
    [onto, old] = [there(up.headRefName), was];
    const { headRefName } = up;
    up = server.prs.find((pr) => pr.state === "OPEN" && pr.baseRefName === headRefName);
  }
  rmSync(folder, { recursive: true, force: true });
  save();
}

const beside = join(import.meta.dirname, "gh-stack-program");
const program = process.env.GH_STACK_PROGRAM ?? (existsSync(beside) ? beside : join(homedir(), ".local/share/gh/extensions/gh-stack/gh-stack"));
const real = (...list) => start(program, list, { env: { ...process.env, GH_STACK_NO_UPDATE_NOTIFIER: "1" } });
const pass = (done) => {
  process.stdout.write(done.stdout ?? "");
  process.stderr.write(done.stderr ?? "");
  return done.status ?? fail(`the real gh-stack is needed at ${program}`);
};
const localStack = () => {
  // A test can give the stack itself, so that it needs no gh-stack program.
  const done = server.stack ? { status: 0, stdout: JSON.stringify(server.stack) } : real("view", "--json");
  if (done.status !== 0) process.exit(pass(done));
  const stack = JSON.parse(done.stdout);
  for (const branch of stack.branches) {
    const pr = server.prs.find((one) => one.headRefName === branch.name);
    if (pr) Object.assign(branch, { isMerged: pr.state === "MERGED", pr: { number: pr.number, url: pr.url, state: pr.state } });
  }
  return stack;
};

/** What someone else pushes while this work goes on: `later` in the state names the command after which it arrives. */
function meanwhile(command) {
  if (server.later?.after !== command) return;
  const { bundle, branch } = server.later;
  git("--git-dir", origin, "fetch", "-q", join(origin, bundle), `refs/heads/${branch}:refs/heads/${branch}`);
  delete server.later;
  save();
}

function stack([command, ...rest]) {
  if (!server.extension) fail('unknown command "stack" for "gh"\n\nUsage:  gh <command> <subcommand> [flags]');
  if (asksForHelp) return process.exit(pass(real(command ?? "--help", ...rest)));
  if (command === "view" && flag("--json")) return print(localStack());
  if (command === "submit") {
    if (!flag("--auto")) fail("interactive input required; use --auto");
    const { trunk, branches } = localStack();
    const pushed = real("push");
    if (pass(pushed) !== 0) process.exit(pushed.status);
    let below = trunk;
    for (const { name, isMerged } of branches) {
      if (isMerged) continue;
      let pr = server.prs.find((one) => one.headRefName === name && one.state === "OPEN");
      const subjects = git("log", "--format=%s", `${below}..${name}`).split("\n");
      if (pr) Object.assign(pr, { baseRefName: below });
      else pr = newPr(name, below, subjects.length === 1 ? subjects[0] : name.split("/").pop().replaceAll("-", " "), "", true);
      if (flag("--open")) pr.isDraft = false;
      process.stdout.write(`${pr.url}\n`);
      below = name;
    }
    save();
    return process.stdout.write("Stack submitted\n");
  }
  if (command === "merge") {
    const method = ["squash", "rebase", "merge"].find((name) => flag(`--${name}`)) ?? value("--merge-method") ?? "merge";
    const number = rest.find((word) => /^\d+$/.test(word));
    let pr = number ? find(number) : find(localStack().branches.at(-1).name);
    const prs = [];
    while (pr) {
      prs.unshift(pr);
      const { baseRefName } = pr;
      pr = server.prs.find((one) => one.headRefName === baseRefName && one.state === "OPEN");
    }
    merge(prs, method);
    return process.stdout.write(`Merged ${prs.map((one) => `#${one.number}`).join(", ")} via ${method}\n`);
  }
  if (command === "sync" && server.prs.some((pr) => pr.state === "MERGED")) {
    const { trunk, branches } = localStack();
    const left = branches.filter((branch) => !branch.isMerged).map((branch) => branch.name);
    git("fetch", "-q", "origin");
    git("switch", "-q", "--detach", `origin/${left.at(-1) ?? trunk}`);
    real("unstack", "--local");
    for (const name of left) git("branch", "-f", name, `origin/${name}`);
    if (start("git", ["fetch", "-q", "origin", `${trunk}:${trunk}`]).status !== 0) process.stderr.write(`Could not update local ${trunk}\n`);
    if (flag("--prune")) for (const { name, isMerged } of branches) if (isMerged) git("branch", "-D", name);
    if (left.length > 0) {
      git("switch", "-q", left.at(-1));
      real("init", "--base", trunk, ...left);
    }
    return process.stdout.write("Stack synced\n");
  }
  const code = pass(real(command ?? "--help", ...rest));
  meanwhile(command);
  return process.exit(code);
}

function pr([command, ...rest]) {
  const word = rest[0]?.startsWith("-") ? undefined : rest[0];
  if (command === "list") {
    const state = (value("--state", "-s") ?? "open").toUpperCase();
    const head = value("--head", "-H");
    const found = server.prs.filter((one) => (state === "ALL" || one.state === state) && (head === undefined || one.headRefName === head));
    if (value("--json")) return print(pick(found));
    return process.stdout.write(found.map((one) => `${one.number}\t${one.title}\t${one.headRefName}\t${one.isDraft ? "DRAFT" : one.state}\n`).join(""));
  }
  if (command === "create") {
    const head = value("--head", "-H") ?? git("branch", "--show-current");
    if (there(head) === null) fail(`the branch '${head}' has not been pushed`);
    const made = newPr(head, value("--base", "-B") ?? "main", value("--title", "-t") ?? git("log", "-1", "--format=%s", head), bodyOf() ?? "", flag("--draft") || flag("-d"));
    save();
    return process.stdout.write(`${made.url}\n`);
  }
  const one = find(word);
  if (command === "view") return value("--json") ? print(pick(one)) : process.stdout.write(`${one.title} #${one.number}\n${one.isDraft ? "Draft" : one.state}, ${one.headRefName} into ${one.baseRefName}\n\n${one.body}\n`);
  if (command === "checks") {
    process.stdout.write(Object.entries(one.checks).map(([name, state]) => `${name}\t${{ SUCCESS: "pass", PENDING: "pending" }[state] ?? "fail"}\t1m\t\n`).join(""));
    return process.exit(Object.values(one.checks).every((state) => state === "SUCCESS") ? 0 : 8);
  }
  if (command === "edit") Object.assign(one, { title: value("--title", "-t") ?? one.title, body: bodyOf() ?? one.body, baseRefName: value("--base", "-B") ?? one.baseRefName });
  else if (command === "ready") one.isDraft = flag("--undo");
  else if (command === "close") one.state = "CLOSED";
  else if (command === "reopen") one.state = "OPEN";
  else if (command === "comment") one.comments = [...(one.comments ?? []), bodyOf()];
  else if (command === "merge") {
    if (server.prs.some((other) => other !== one && (other.baseRefName === one.headRefName || other.headRefName === one.baseRefName))) fail("This pull request is part of a stack and must be merged using the asynchronous merge REST API");
    merge([one], ["squash", "rebase", "merge"].find((name) => flag(`--${name}`)) ?? fail("--merge, --rebase, or --squash required"));
  } else fail(`the test server has no 'gh pr ${command}'`);
  save();
  return process.stdout.write(`${one.url}\n`);
}

const [area, ...rest] = args;
if (area === "stack") stack(rest);
else if (asksForHelp) process.stdout.write(`Usage:  gh ${args.filter((word) => !word.startsWith("-")).join(" ")} [flags]\n`);
else if (area === "pr") pr(rest);
else if (area === "auth") process.stdout.write("Logged in to github.example as ana\n");
else if (area === "extension") {
  if (rest[0] === "install") server.extension = true;
  save();
  if (rest[0] === "list" && server.extension) process.stdout.write("gh stack\tgithub/gh-stack\tv0.3.0\n");
} else if (area === "run") print([]);
else if (area === "repo") print({ name: "tidepool", nameWithOwner: "ana/tidepool", defaultBranchRef: { name: "main" }, squashMergeAllowed: true, rebaseMergeAllowed: true, mergeCommitAllowed: true, deleteBranchOnMerge: false });
else if (area === "api" && /^user$/.test(rest[0])) print({ login: "ana" });
else if (area === "api" && /\/commits\//.test(rest[0])) print({ commit: { verification: { verified: true, reason: "valid" } } });
else if (area === "api" && /protection$/.test(rest[0])) print({ required_status_checks: { strict: true, contexts: server.required ?? server.checks }, required_linear_history: { enabled: true } });
else if (area === "api" && /rules\/branches/.test(rest[0])) print([]);
else if (area === "api") print({ allow_squash_merge: true, allow_rebase_merge: true, allow_merge_commit: true, delete_branch_on_merge: false, default_branch: "main" });
else fail(`the test server has no 'gh ${area ?? ""}'`);
