// Reads a repository for the audit: its file list and file contents. Never
// writes, never runs project code, and starts no program except `git ls-files`.

import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Folders that hold other people's code or build output. */
const OUTSIDE = /(^|\/)(node_modules|vendor|target|dist|\.venv)\//;

/**
 * Folders that hold samples, not the project: test data, eval data, and the
 * files a skill ships for copying. A sample may be broken on purpose, and a
 * template is not in use, so neither says anything about the repository.
 *
 * A name that means test data wherever it stands is one. `fixtures` is one
 * only inside a test folder, since elsewhere it can be the project's own code.
 */
const TEST_DATA = /(^|\/)(__fixtures__|testdata|test-data|test_data)\/|(^|\/)(tests?|__tests__|spec|e2e)\/(.*\/)?fixtures?\//;
const MANIFEST = /(^|\/)\.claude-plugin\/plugin\.json$/;
const SKILL = /(^|\/)skills\/[^/]+\/SKILL\.md$/;

/** Whether a path is in a folder of other people's code or build output. */
export const isOutside = (path) => OUTSIDE.test(path);

/**
 * A test for sample paths in this list of files. A plugin's `evals` folder is
 * one, and so is the `assets` folder beside a skill's `SKILL.md`. A folder
 * named `evals` or `assets` anywhere else may be the project's own code.
 */
function sampleTest(all) {
  const folders = [
    ...all.filter((path) => MANIFEST.test(path)).map((path) => path.replace(MANIFEST, "$1evals/")),
    ...all.filter((path) => SKILL.test(path)).map((path) => path.replace(/SKILL\.md$/, "assets/")),
  ];
  return (path) => TEST_DATA.test(path) || folders.some((folder) => path.startsWith(folder));
}

/** A repository's own Git settings can name a program to run. Never run it. */
const SAFE_GIT = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null"];

/** The repository cannot be read. `message` says why and what to do. */
export class RepoError extends Error {
  constructor(message) {
    super(message);
    this.name = "RepoError";
  }
}

/** Open the repository at `root`: tracked files, and new files not ignored. */
export function openRepo(root) {
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new RepoError(`'${root}' is not a folder; name the repository's root folder`);
  }
  let listed;
  try {
    listed = execFileSync("git", [...SAFE_GIT, "-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    throw new RepoError(`'${root}' is not a Git repository; run 'git init' there first`);
  }
  // A file deleted but not yet committed is still listed, so check each one. A
  // symbolic link counts as present but is never read: it may lead outside.
  const all = [...new Set(listed.split("\0"))].filter((path) => path !== "" && readable(path, () => present(join(root, path)))).sort();
  const isSample = sampleTest(all);
  const files = all.filter((path) => !isOutside(path) && !isSample(path));
  const read = (path) => {
    const full = join(root, path);
    return readable(path, () => (lstatSync(full).isFile() ? readFileSync(full, "utf8") : ""));
  };
  return makeRepo(files, read, all, slugOf(root));
}

/** The `owner/name` that the repository's `origin` remote names, or null. */
function slugOf(root) {
  try {
    const url = execFileSync("git", [...SAFE_GIT, "-C", root, "config", "--get", "remote.origin.url"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return /[:/]([^/:\s]+\/[^/\s]+?)(\.git)?\s*$/.exec(url)?.[1] ?? null;
  } catch {
    return null;
  }
}

function present(path) {
  try {
    return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
  } catch (error) {
    // A folder in the path was replaced by a file, so the path is gone.
    if (error.code === "ENOTDIR") return false;
    throw error;
  }
}

function readable(path, read) {
  try {
    return read();
  } catch (error) {
    throw new RepoError(`cannot read '${path}' (${error.code}); check its permissions`);
  }
}

/**
 * A repository view over a file list and a reader. Tests pass a plain map.
 * `all` also holds the files in skipped folders, for the checks that no
 * sample folder is exempt from: where decision records sit, and environment
 * files. `slug` is the repository's `owner/name`, when it is known.
 */
export function makeRepo(files, readFile, all = files, slug = null) {
  const known = new Set(all);
  const cache = new Map();
  const listed = new Set(files);
  return {
    files,
    all,
    /** `owner/name` from the `origin` remote, or null when there is none. */
    slug,
    has: (path) => listed.has(path),
    match: (pattern) => files.filter((path) => pattern.test(path)),
    /** The text of a file, or an empty string when it does not exist. */
    read(path) {
      if (!known.has(path)) return "";
      if (!cache.has(path)) cache.set(path, readFile(path));
      return cache.get(path);
    },
  };
}
