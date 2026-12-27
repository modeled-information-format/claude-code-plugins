// Invented stacks, with a stand-in for GitHub, for the tests of the stacked-prs script.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

import { main } from "../skills/stacked-prs/scripts/lib/cli.mjs";

export const here = (path) => fileURLToPath(new URL(path, import.meta.url));
process.env.PATH = `${here("stand-in")}${delimiter}${process.env.PATH}`;
export const PROGRAM = process.env.GH_STACK_PROGRAM ?? join(homedir(), ".local/share/gh/extensions/gh-stack/gh-stack");
// Where the program is named, as in CI, a test that needs it must not be skipped.
if (process.env.GH_STACK_PROGRAM !== undefined && !existsSync(PROGRAM)) throw new Error(`GH_STACK_PROGRAM names '${PROGRAM}', which does not exist`);
export const NEEDS_PROGRAM = existsSync(PROGRAM) ? {} : { skip: "gh-stack is not installed here" };

const SETTINGS = { GIT_AUTHOR_NAME: "ana", GIT_AUTHOR_EMAIL: "ana@example.invalid", GIT_COMMITTER_NAME: "ana", GIT_COMMITTER_EMAIL: "ana@example.invalid", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GH_STACK_NO_UPDATE_NOTIFIER: "1" };
Object.assign(process.env, SETTINGS);
export const git = (root, ...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
export const commit = (root, path, text, message = `feat: ${path}`) => {
  writeFileSync(join(root, path), text);
  git(root, "add", "-A");
  git(root, "commit", "-qm", message);
  return git(root, "rev-parse", "HEAD");
};

export function run(root, ...args) {
  const said = { out: "", err: "" };
  const stream = (name) => ({ isTTY: false, write: (text) => (said[name] += text) });
  const code = main([...args, "--repo", root], { stdout: stream("out"), stderr: stream("err") });
  return { code, ...said, json: said.out.startsWith("{") ? JSON.parse(said.out) : null, error: said.err.startsWith("{") ? JSON.parse(said.err) : null };
}

/** A clone with parts one, two, and three on main, a server that has them, and another person's clone. */
export function tidepool(t, { push = true, names = ["one", "two", "three"] } = {}) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "stacked-prs-")));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const [origin, root, other] = ["origin.git", "mine", "other"].map((name) => join(folder, name));
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  mkdirSync(root);
  git(root, "init", "-q", "-b", "main");
  commit(root, "base", "base\n");
  git(root, "remote", "add", "origin", origin);
  git(root, "push", "-q", "origin", "main");
  for (const name of names) {
    git(root, "switch", "-qc", name);
    commit(root, name, `${name}\n`);
  }
  if (push) git(root, "push", "-q", "origin", ...names);
  git(root, "fetch", "-q");
  execFileSync("git", ["clone", "-q", origin, other]);
  const file = join(origin, "stand-in.json");
  const server = (change) => {
    const state = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
    change?.(state);
    writeFileSync(file, JSON.stringify(state));
    return state;
  };
  server((state) => (state.stack = { trunk: "main", branches: names.map((name) => ({ name, isMerged: false, isQueued: false })) }));
  const gh = (...args) => {
    const done = spawnSync("gh", args, { cwd: root, encoding: "utf8" });
    assert.equal(done.status, 0, done.stderr);
    return done.stdout;
  };
  const theirs = (branch, path) => {
    git(other, "fetch", "-q");
    git(other, "switch", "-qC", branch, `origin/${branch}`);
    const made = commit(other, path, `${path}\n`, `fix: ${path}`);
    git(other, "push", "-q", "origin", branch);
    return made;
  };
  return { folder, origin, root, other, server, gh, theirs };
}

/** Three open pull requests that are ready to merge. */
export function published(t) {
  const made = tidepool(t);
  ["one", "two", "three"].forEach((name, index) => made.gh("pr", "create", "--head", name, "--base", ["main", "one", "two"][index], "--title", `feat: ${name}`));
  return made;
}
