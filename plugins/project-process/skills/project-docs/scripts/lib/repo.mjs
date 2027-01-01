// Reads a repository: its files, its documents, and what changed since a commit.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

export class InputError extends Error {}

/** Git sets these for its hooks. They would name another repository than the one asked for. */
const ELSEWHERE = ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_PREFIX"];

/** Folders whose Markdown is a sample, a copy, or another project's. */
const NOT_OURS = new Set(["node_modules", "vendor", "third_party", "fixtures", "__fixtures__", "testdata", "test", "tests", "evals", "templates", "dist", "target"]);

const MAX_BYTES = 1024 * 1024;

export const hash = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16);

/** What a document is for decides which checks fit it. Null for a file that is no project document. */
export function kindOf(path) {
  if (!/\.mdx?$/i.test(path)) return null;
  const parts = path.split("/");
  const name = parts.pop();
  if (parts.some((part) => NOT_OURS.has(part) || part.startsWith("."))) return null;
  const inDocs = parts.includes("docs");
  if (!inDocs && parts.length > 0 && !/^readme\.mdx?$/i.test(name)) return null;
  if (/^(changelog|history)\.mdx?$/i.test(name)) return "history";
  if (inDocs && parts.some((part) => ["adr", "adrs", "decisions"].includes(part))) return "decision";
  if (inDocs && parts.some((part) => ["specs", "plans"].includes(part))) return "plan";
  if (inDocs) return "page";
  return /^(agents|claude|gemini)(\.local)?\.md$/i.test(name) ? "agent" : "root";
}

/** Pages and plans are MIF. Decision records have a format of their own, and other tools read the rest. */
export const isMif = (kind) => kind === "page" || kind === "plan";

/** Files whose text describes the project as it is now. The others tell of a time, or of a plan. */
export const isCurrent = (kind) => ["page", "root", "agent"].includes(kind);

export function openRepo(folder) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !ELSEWHERE.includes(name)));
  let root = folder;
  const git = (...args) => {
    try {
      return execFileSync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "-C", root, ...args], { env, encoding: "utf8", maxBuffer: 512 * MAX_BYTES, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      throw new InputError(`Git failed in '${folder}': ${String(error.stderr ?? "").trim() || error.message}`);
    }
  };
  root = git("rev-parse", "--show-toplevel").replace(/\r?\n$/, "");
  const list = (...args) => git("ls-files", "-z", "--exclude-standard", ...args).split("\0").filter(Boolean);
  const isFile = (path) => {
    try {
      return lstatSync(join(root, path)).isFile();
    } catch {
      return false;
    }
  };
  const untracked = list("-o");
  const listed = [...new Set([...list("-c"), ...untracked])];
  const files = listed.filter(isFile).sort();
  const real = new Set(files);
  // A symbolic link is a place that a link may lead to, but not a second document to check.
  const links = listed.filter((path) => {
    try {
      return lstatSync(join(root, path)).isSymbolicLink() && existsSync(join(root, path));
    } catch {
      return false;
    }
  });
  const known = new Set([...files, ...links]);
  const throughLink = (path) => links.some((link) => path.startsWith(`${link}/`)) && existsSync(join(root, path));
  const hasCommits = () => {
    try {
      git("rev-parse", "--verify", "-q", "HEAD");
      return true;
    } catch {
      return false;
    }
  };
  const texts = new Map();
  const read = (path) => {
    if (!texts.has(path)) {
      let text = null;
      if (real.has(path) && lstatSync(join(root, path)).size <= MAX_BYTES) {
        text = readFileSync(join(root, path), "utf8");
        if (text.includes("\0")) text = null;
      }
      texts.set(path, text);
    }
    return texts.get(path);
  };
  const attempt = (...args) => {
    try {
      return git(...args);
    } catch {
      return null;
    }
  };
  /** The text of a file in the last commit, or null. */
  const committed = (path) => attempt("show", `HEAD:${path}`);
  /** `owner/name`, as it is in the project's web address, or null without one. A folder on this computer is none. */
  const webAddress = () => {
    const remote = (attempt("config", "--get", "remote.origin.url") ?? "").trim();
    // A name before the colon is a server or its alias. One letter is a drive, and a slash makes it a path.
    if (!/^(?:https?|ssh|git):\/\/|^[^/\\:\s]{2,}:(?!:|\/\/)/.test(remote)) return null;
    return /[/:]([^/:\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(remote)?.[1] ?? null;
  };
  const uncommitted = () => new Set([...untracked, ...(hasCommits() ? git("diff", "--name-only", "-z", "HEAD", "--").split("\0").filter(Boolean) : files)]);
  return { root, name: basename(root), files, known, throughLink, hasCommits, uncommitted, committed, webAddress, untracked, read, git, docs: files.filter((path) => kindOf(path) !== null) };
}

/** The date a file first came into the history, or null for one that Git has not seen. */
export function firstCommitted(repo, path) {
  if (!repo.hasCommits()) return null;
  const dates = repo.git("log", "--follow", "--diff-filter=A", "--format=%aI", "--", path).trim().split("\n").filter(Boolean);
  return dates.at(-1) ?? null;
}

/** Every file that the history once had and that was then deleted or renamed. */
export function deletedFiles(repo) {
  if (!repo.hasCommits()) return new Set();
  return new Set(repo.git("log", "--no-renames", "--diff-filter=D", "--name-only", "--format=", "-z").split("\0").map((path) => path.trim()).filter(Boolean));
}

/**
 * Everything that changed since the work left `base`: commits, and also what is not committed
 * yet. Each file has the lines that came and went, and the enclosing definitions Git names.
 */
export function changeSince(repo, base) {
  if (base.startsWith("-")) throw new InputError(`'${base}' is not a branch or commit`);
  const from = repo.git("merge-base", base, "HEAD").trim();
  const changed = new Map();
  const fields = repo.git("diff", "--name-status", "-z", "-M", from, "--").split("\0").filter(Boolean);
  while (fields.length > 0) {
    const status = fields.shift()[0];
    const first = fields.shift();
    if (status === "R" || status === "C") {
      changed.set(fields.shift(), { status: "renamed", was: first });
    } else changed.set(first, { status: { A: "added", D: "deleted" }[status] ?? "changed" });
  }
  for (const path of repo.untracked) if (repo.known.has(path)) changed.set(path, { status: "added" });
  for (const entry of changed.values()) Object.assign(entry, { added: [], removed: [], within: [] });
  let current;
  let inHunk = false;
  // Prefixes are fixed, because a user's settings can change or remove them.
  const diff = repo.git("-c", "core.quotePath=false", "diff", "-U0", "-M", "--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", from, "--");
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      inHunk = false;
      current = undefined;
    } else if (!inHunk && /^(---|\+\+\+) [ab]\//.test(line)) current = changed.get(line.slice(6).replace(/\t$/, "")) ?? current;
    else if (line.startsWith("@@")) {
      inHunk = true;
      current?.within.push(line.replace(/^@@[^@]*@@ ?/, ""));
    } else if (inHunk && line.startsWith("+")) current?.added.push(line.slice(1));
    else if (inHunk && line.startsWith("-")) current?.removed.push(line.slice(1));
  }
  for (const path of repo.untracked) if (changed.has(path)) changed.get(path).added = (repo.read(path) ?? "").split("\n");
  return { from, files: changed };
}
