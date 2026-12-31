// The command line of the health review record: arguments, files, and Git.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

import { STEPS } from "./change.mjs";
import { namesFrom, pair, printOf } from "./moves.mjs";
import { accepted, closing, coverageOf, FULL_HASH, gaps, hasOutput, InputError, isChange, isSettled, linesShared, linesShown, nextStep, passesUsed, report, SEAMS, uncounted, validate, within } from "./record.mjs";

export const HELP = `usage: health.mjs init REPO --out RECORD [--path PATH]... [--base REF]
                       [--stage STAGE] [--steps STEPS] [--older OLDER]
                       [--passes N] [--behind-ok | --auto]
       health.mjs coverage RECORD --repo REPO --slice NAME --log LOG [--log LOG]...
                       [--commit COMMIT] [--since COMMIT]
       health.mjs status RECORD --repo REPO
       health.mjs moved RECORD --repo REPO
       health.mjs report RECORD

Keep the record of a health review. Only init and moved write: init a new
record, and moved the names of commits.

  init       write a record that lists the files in scope, all still unsorted
  coverage   say which files of a slice a review pass was shown in full
  status     list what is missing before the subject is healthy, the next step,
             and whether the review may stop here
  moved      run after each rebase of the branch: match the commits that the
             record names with those that took their place, and keep the old
             ones. A commit whose change is no longer the same counts as unread
  report     print every finding in full, as Markdown

  --commit COMMIT   the commit that the pass read, for coverage (default: the
                    files as they are now); needed for a change, where only
                    the changed lines have to be read
  --since COMMIT    for a pass that checked the fixes of a change: the commit
                    that the pass before it read (default: where the change
                    began)
  --stage STAGE     finished, or building for a project that is not (default:
                    finished)
  --steps STEPS     with --base: all for a whole change, phase for one phase of
                    it, full for the read of all phases after the last one
                    (default: all)
  --older OLDER     with --base, which defects from before the change are fixed
                    in this review: important, all, or list for none (default:
                    important)
  --passes N        the most review passes the owner allows (default with
                    --base: 6 for all, 4 for phase, 2 for full)
  --auto            the owner started this review to run without questions;
                    needs --passes, and --stage without --base
  --behind-ok       let init record a repository that is behind its remote
  --format FORMAT   pretty or json, for coverage, status, and moved
                    (default: pretty on a terminal, else json)
  --help            show this text

Exit codes: 0 done or healthy, 1 not healthy, not all read, or a commit did
not stay the same, 2 usage, 3 refused, 4 a file or the repository cannot be read, 70 internal.
`;

class UsageError extends Error {}
class RefusedError extends Error {}

const FLAGS = {
  init: ["out", "path", "base", "stage", "steps", "older", "passes", "behind-ok", "auto"],
  coverage: ["repo", "slice", "log", "commit", "since", "format"],
  status: ["repo", "format"],
  moved: ["repo", "format"],
  report: [],
};
const NEEDS = { init: ["out"], coverage: ["repo", "slice", "log"], status: ["repo"], moved: ["repo"], report: [] };
const MANY = ["path", "log"];
const SWITCHES = ["behind-ok", "auto"];

function parse(args) {
  if (args.includes("--help") || args.includes("-h")) return { command: "help" };
  const [command, ...rest] = args;
  if (!Object.hasOwn(FLAGS, command ?? "")) throw new UsageError(`unknown command '${command ?? ""}'; use ${Object.keys(FLAGS).join(", ")}`);
  const options = { command, target: undefined, path: [], log: [] };
  while (rest.length > 0) {
    const arg = rest.shift();
    if (!arg.startsWith("-")) {
      if (options.target !== undefined) throw new UsageError(`unexpected argument '${arg}'`);
      options.target = arg;
      continue;
    }
    const name = arg.replace(/^--/, "");
    if (!FLAGS[command].includes(name)) throw new UsageError(`${command} has no option '${arg}'`);
    if (SWITCHES.includes(name)) {
      options[name] = true;
      continue;
    }
    const value = rest.shift();
    if (value === undefined || value.startsWith("--")) throw new UsageError(`${arg} needs a value`);
    if (MANY.includes(name)) options[name].push(value);
    else if (options[name] !== undefined) throw new UsageError(`${arg} is given twice`);
    else options[name] = value;
  }
  if (options.target === undefined || options.target.trim() === "") throw new UsageError(`${command} needs a ${command === "init" ? "repository" : "record"}`);
  for (const name of NEEDS[command]) if (options[name] === undefined || options[name].length === 0) throw new UsageError(`${command} needs --${name}`);
  if (options.passes !== undefined && !/^[1-9]\d*$/.test(options.passes)) throw new UsageError(`--passes is '${options.passes}'; use a whole number above 0`);
  if (options.stage !== undefined && !["finished", "building"].includes(options.stage)) throw new UsageError(`unknown stage '${options.stage}'; use finished or building`);
  if (options.steps !== undefined && !Object.hasOwn(STEPS, options.steps)) throw new UsageError(`unknown steps '${options.steps}'; use ${Object.keys(STEPS).join(", ")}`);
  if (options.older !== undefined && !["important", "all", "list"].includes(options.older)) throw new UsageError(`unknown value '${options.older}' for --older; use important, all, or list`);
  if (options.base === undefined && (options.steps ?? options.older) !== undefined) throw new UsageError("--steps and --older are for the review of a change; name where it began with --base");
  if (options.base !== undefined && options.stage === "building") throw new UsageError("--stage building is for a whole project; for one phase of a change, use --steps phase");
  if (options.auto && options.base === undefined && options.stage === undefined) throw new UsageError("--auto needs --stage, because only the owner knows whether the project is finished");
  if (options.auto && options.passes === undefined) throw new UsageError("--auto needs --passes, because only the owner sets the limit");
  if (options.auto && options["behind-ok"]) throw new UsageError("--auto cannot be used with --behind-ok, which is the owner's choice to make");
  if (options.path.some((path) => path.trim() === "")) throw new UsageError("--path is empty; use '.' for the whole repository");
  if (options.format !== undefined && !["pretty", "json"].includes(options.format)) throw new UsageError(`unknown format '${options.format}'; use pretty or json`);
  return options;
}

/**
 * No hook and no file monitor is started, because nothing here needs one. A filter that the
 * settings name does run, as in any `git status`: without it, clean files look changed.
 * The index is left as it is, so that no other session finds it locked.
 */
const SAFE_GIT = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null"];

/** Set by Git for its hooks, or by a user. They would name another repository, or other files, than the ones asked for. */
const ELSEWHERE = ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_NAMESPACE", "GIT_PREFIX", ...["LITERAL", "GLOB", "NOGLOB", "ICASE"].map((kind) => `GIT_${kind}_PATHSPECS`)];

/** How many bytes of files are read from Git at a time. */
const BATCH = 32 * 1024 * 1024;

function openGit(root, moved = []) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !ELSEWHERE.includes(name)));
  const start = (args, more) => {
    try {
      return execFileSync("git", [...SAFE_GIT, "-C", root, ...args], { env, maxBuffer: 256 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"], ...more });
    } catch (error) {
      throw new InputError(`Git failed: ${String(error.stderr ?? "").trim() || error.message}`);
    }
  };
  const git = (...args) => start(args, { encoding: "utf8" });
  const attempt = (otherwise, ...args) => {
    try {
      return git(...args);
    } catch {
      return otherwise;
    }
  };
  /** Nothing in the repository changes while a command runs, so each question is asked once. */
  const once = (ask) => {
    const answers = new Map();
    return (...args) => {
      const key = JSON.stringify(args);
      if (!answers.has(key)) answers.set(key, ask(...args));
      return answers.get(key);
    };
  };
  let top;
  try {
    top = execFileSync("git", [...SAFE_GIT, "-C", root, "rev-parse", "--show-prefix"], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    if (error.code === "ENOENT") throw new InputError("cannot run git; install it, or add it to the PATH");
    throw new InputError(`Git cannot use '${root}': ${String(error.stderr).trim().split("\n")[0]}`);
  }
  if (git("rev-parse", "--is-inside-work-tree").trim() !== "true") throw new InputError(`'${root}' has no worktree; name a checkout of the repository`);
  if (top.trim() !== "") throw new InputError(`'${root}' is inside a repository; name its root folder`);
  const commitOf = once((ref) => attempt("", "rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`).trim());
  const head = commitOf("HEAD");
  if (head === "") throw new InputError(`'${root}' has no commits`);
  const remotes = () => attempt("", "remote").split("\n").filter((name) => name !== "");
  const holds = once((commit, older) => commitOf(commit) !== "" && commitOf(older) !== "" && attempt(null, "merge-base", "--is-ancestor", commitOf(older), commitOf(commit)) !== null);
  const names = namesFrom(moved);
  /** Whether a commit has another in its history, under any name that it has had since. */
  const contains = once((commit, older) => names.successors(older).some((name) => holds(commit, name)));
  /** One name for all those of the same change. */
  const nameOf = (commit) => names.aliases(commit).filter((name) => commitOf(name) !== "").sort()[0] ?? commit;
  /**
   * Where a commit and a branch part. For a commit from before a rebase, Git finds a point that
   * lies too far back. So this follows the old line from there, for as long as the branch holds
   * its commits under a newer name. A commit that only HEAD holds ends it: it belongs to the
   * change. Nobody can tell where one belonged that is gone, so then the point that Git finds
   * is given as well.
   */
  const pointsOf = once((ref, commit) => {
    const point = attempt("", "merge-base", commitOf(ref), commitOf(commit)).trim();
    if (moved.length === 0 || point === "") return [point];
    let [last, isGone, isDoubtful] = [point, false, false];
    for (const one of linesOf(git("rev-list", "--first-parent", "--reverse", commitOf(commit), `^${point}`))) {
      if (contains(ref, one)) [last, isDoubtful] = [one, isGone];
      else if (contains(head, one)) break;
      else isGone = true;
    }
    return isDoubtful ? [last, point] : [last];
  });
  /**
   * Where a commit left its base, or nothing where the base already has it. The local copy
   * of a branch may be older than the remote's, which was merged in, so the later point of
   * the two counts. A copy that the branch was merged into shows no point any more.
   */
  const leftAt = (base, commit) => leavings(base, commit)[0] ?? "";
  const leavings = once((base, commit) => {
    const name = /^refs\/heads\/(.+)$/.exec(base)?.[1];
    // A base that is a commit of a lower part moves with that part.
    const own = names.successors(base).find((one) => holds(commit, one)) ?? base;
    const copies = name === undefined ? [] : remotes().map((remote) => `refs/remotes/${remote}/${name}`).filter((ref) => commitOf(ref) !== "");
    return [own, ...copies].filter((ref) => !holds(ref, commit)).map((ref) => pointsOf(ref, commit)).filter(([point]) => point !== "").reduce((best, points) => (best.length === 0 || holds(points[0], best[0]) ? points : best), []);
  });
  const linesOf = (listed) => listed.split("\n").filter((line) => line !== "");
  const split = (listed) => listed.split("\0").filter((path) => path !== "");
  /** Everything a commit holds, by path. One command lists it all, however many files there are. */
  const treeAt = once((commit) => {
    const full = commitOf(commit);
    if (full === "") return new Map();
    return new Map(split(git("ls-tree", "-r", "-t", "-l", "-z", "--full-tree", full)).map((entry) => {
      const [mode, , hash, size] = entry.slice(0, entry.indexOf("\t")).split(/ +/);
      return [entry.slice(entry.indexOf("\t") + 1), { hash, size: Number(size), plain: mode.startsWith("100"), id: `${mode} ${hash}` }];
    }));
  });
  /** The bytes of plain files at a commit, handed to `use` one at a time so that few are held at once. */
  const eachFile = (commit, paths, use) => {
    const wanted = paths.map((path) => [path, treeAt(commit).get(path)]).filter(([, entry]) => entry?.plain);
    while (wanted.length > 0) {
      const batch = [];
      let size = 0;
      do {
        batch.push(wanted.shift());
        size += batch.at(-1)[1].size + 200; // The line that Git puts before each file.
      } while (wanted.length > 0 && size + wanted[0][1].size < BATCH);
      const out = start(["cat-file", "--batch"], { input: batch.map(([, { hash }]) => `${hash}\n`).join(""), maxBuffer: size + 1024 });
      let at = 0;
      for (const [path, entry] of batch) {
        const from = out.indexOf(10, at) + 1;
        use(path, out.subarray(from, from + entry.size));
        at = from + entry.size + 1;
      }
    }
  };
  /** Plain files with text only: a link, a submodule, or an image has none to review. */
  const listed = once((paths, base) => {
    let deleted = [];
    let files = [...treeAt(head)].filter(([, entry]) => entry.plain).map(([path]) => path);
    if (base !== null) {
      if (commitOf(base) === "") throw new InputError(`the base '${base}' is not a commit in this repository`);
      if (holds(base, head)) throw new InputError(`the base '${base}' already has everything on this branch, so there is no changeset; if it was merged, set base to the commit where the branch began`);
      const point = leftAt(base, head);
      if (point === "") throw new InputError(`the base '${base}' shares no history with the current commit; name another, or fetch the full history`);
      const changed = new Set(split(git("diff", "--name-only", "--no-renames", "-z", point, "HEAD")));
      deleted = [...changed].filter((path) => !treeAt(head).has(path));
      files = files.filter((path) => changed.has(path));
    }
    const wanted = (path) => paths.length === 0 || paths.some((entry) => within(path, entry));
    files = files.filter(wanted);
    // The repository's attributes may call a text file binary, or the reverse, so its content decides.
    const binary = new Set();
    eachFile(head, files, (path, bytes) => bytes.includes(0) && binary.add(path));
    return { files: files.filter((path) => !binary.has(path)), binary: [...binary], deleted: deleted.filter(wanted) };
  });
  /** The plain files with text at a commit that HEAD holds in another form. */
  const textIn = once((commit) => {
    const found = new Set();
    const changed = [...treeAt(commit)].filter(([path, { id }]) => treeAt(head).get(path)?.id !== id).map(([path]) => path);
    eachFile(commit, changed, (path, bytes) => bytes.includes(0) || found.add(path));
    return found;
  });
  /** The files that each commit changed. A merge is compared with the branch it was made on. */
  const changes = (commits) => {
    let listed;
    try {
      // Only full hashes go on: Git could take other text from the record for an option.
      listed = start(["diff-tree", "--stdin", "--root", "-r", "-z", "--name-only", "--no-renames", "--diff-merges=first-parent"], { input: commits.map((commit) => `${commit}\n`).join(""), encoding: "utf8" });
    } catch {
      // An empty list would read as proof that a commit changed nothing.
      throw new InputError(`Git cannot list the files that '${commits[0]}' changed; this needs Git 2.31 or later`);
    }
    const found = new Map(commits.map((commit) => [commit, []]));
    let current;
    for (const entry of split(listed)) {
      if (found.has(entry.trim())) current = found.get(entry.trim());
      else current.push(entry);
    }
    return found;
  };
  /** By path, the commits after `since` that changed it on this branch, asked for all files at once. */
  const changedBy = once((since) => {
    const byPath = new Map();
    const from = commitOf(since);
    if (from === "") return byPath;
    const commits = linesOf(git("rev-list", "--first-parent", `${from}..${head}`)).filter((commit) => !names.aliases(commit).some((name) => holds(from, name)));
    if (commits.length === 0) return byPath;
    for (const [commit, paths] of changes(commits)) {
      for (const path of paths) byPath.has(path) ? byPath.get(path).push(nameOf(commit)) : byPath.set(path, [nameOf(commit)]);
    }
    return byPath;
  });
  /** The files whose changes a commit had in its history, and another one lacks. */
  const lostIn = once((commit, since) => {
    const commits = linesOf(git("rev-list", commitOf(since), `^${commitOf(commit)}`)).filter((one) => !names.aliases(one).some((name) => holds(commit, name)));
    return new Set(commits.length === 0 ? [] : [...changes(commits).values()].flat());
  });
  /** What each of these commits changed, and who wrote it when, to know it again under another name. */
  const described = (commits) => {
    if (commits.length === 0) return [];
    const input = commits.map((commit) => `${commit}\n`).join("");
    const patches = new Map(commits.map((commit) => [commit, []]));
    let current;
    for (const line of start(["diff-tree", "--stdin", "--root", "-r", "-p", "--binary", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", "--unified=3"], { input, encoding: "latin1" }).split("\n")) {
      if (patches.has(line)) current = patches.get(line);
      else current?.push(line);
    }
    const origins = new Map(split(start(["log", "--stdin", "--no-walk=unsorted", "--no-show-signature", "-z", "--format=%H%n%an%n%ae%n%at%n%B"], { input, encoding: "utf8" })).map((entry) => [entry.slice(0, entry.indexOf("\n")), entry.slice(entry.indexOf("\n") + 1).trim()]));
    if (commits.some((id) => !origins.has(id))) throw new InputError("Git does not say who wrote each commit, so they cannot be followed");
    return commits.map((id) => ({ id, print: patches.get(id).join("").trim() === "" ? null : printOf(patches.get(id).join("\n").trimEnd()), origin: origins.get(id) }));
  };
  const view = {
    head,
    commitOf,
    /** Whether this is a linked worktree, and not the repository's own checkout. */
    linked: resolve(root, git("rev-parse", "--git-dir").trim()) !== resolve(root, git("rev-parse", "--git-common-dir").trim()),
    /**
     * How far HEAD, or the local copy of the default branch, is behind the remote's
     * default branch, as last fetched. The local copy counts because a worktree made
     * from the newer commits would otherwise hide that the owner's copy is old.
     */
    behind() {
      const others = remotes();
      const [found, ...rest] = ["origin", ...others.filter((name) => name !== "origin")].flatMap((remote) => {
        const named = attempt("", "symbolic-ref", "--quiet", "--short", `refs/remotes/${remote}/HEAD`).trim();
        return [named, `${remote}/main`, `${remote}/master`].filter((name) => name !== "" && commitOf(`refs/remotes/${name}`) !== "").slice(0, 1).map((ref) => ({ remote, ref }));
      });
      if (found === undefined) return { ref: null, count: 0, unknown: others.length > 0, ahead: [] };
      const countOf = ({ remote, ref }) => {
        const local = commitOf(`refs/heads/${ref.slice(remote.length + 1)}`) || head;
        return Math.max(...[head, local].map((commit) => Number(git("rev-list", "--count", `${commit}..${commitOf(`refs/remotes/${ref}`)}`))));
      };
      const guessed = attempt("", "symbolic-ref", "--quiet", `refs/remotes/${found.remote}/HEAD`).trim() === "" ? found.remote : null;
      const ahead = rest.map((other) => ({ ref: other.ref, count: countOf(other) })).filter((other) => other.count > 0);
      return { ref: found.ref, count: countOf(found), unknown: false, ahead, guessed };
    },
    // Not the files inside a submodule: they are never in scope.
    clean: git("status", "--porcelain", "--untracked-files=normal", "--ignore-submodules=dirty").trim() === "",
    /** A branch is kept by name, so that merging it later moves the point compared with. */
    baseOf(ref) {
      const name = attempt("", "rev-parse", "--symbolic-full-name", "--verify", "--quiet", "--end-of-options", ref).trim().split("\n").at(-1);
      return /^refs\/(heads|remotes)\//.test(name) ? name : commitOf(ref) || ref;
    },
    scope: (paths, base) => listed(paths, base).files,
    /** Binary files that would be in scope, if they had any text. */
    binaries: (paths, base) => listed(paths, base).binary,
    /** Files that a changeset deleted. */
    deleted: (paths, base) => listed(paths, base).deleted,
    /** What stands for a file's content and mode at a commit, or null where it did not exist. */
    blob: (commit, path) => treeAt(commit).get(path)?.id ?? null,
    /** The text of the plain files among `paths` at a commit. */
    textsAt(commit, paths) {
      const texts = new Map();
      eachFile(commit, paths, (path, bytes) => texts.set(path, bytes.toString("utf8")));
      return texts;
    },
    /** Whether a file at `path` would be seen as a change to this worktree. */
    holds(path) {
      const folder = dirname(resolve(path));
      if (!existsSync(folder)) return false;
      // The native call gives the letter case on the disk, which may differ from the one typed.
      const full = join(realpathSync.native(folder), basename(path));
      return within(full, realpathSync.native(root)) && attempt(null, "check-ignore", "--quiet", "--", full) === null;
    },
    /** In a changeset, a file counts from the commit that first changed it, and it needs text. */
    wasInScope: (commit, path, base) => {
      const same = view.blob(commit, path) === view.blob(head, path);
      if (!(same ? treeAt(commit).get(path)?.plain : textIn(commit).has(path))) return false;
      const points = base === null ? [] : leavings(base, commit);
      return points.length === 0 || points.some((point) => view.blob(commit, path) !== view.blob(point, path));
    },
    leftAt,
    /** The lines that a file gained between two commits, or null where it did not change. */
    linesAdded(since, commit, path) {
      const shown = git("diff", "--text", "--unified=0", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", commitOf(since), commitOf(commit), "--", `:(literal)${path}`);
      if (shown === "") return null;
      const lines = shown.split("\n");
      const first = lines.findIndex((line) => line.startsWith("@@"));
      return first === -1 ? "" : lines.slice(first).filter((line) => line.startsWith("+")).map((line) => line.slice(1)).join("\n");
    },
    known: (commit) => /^[0-9a-f]{40,64}$/.test(commit) && commitOf(commit) === commit,
    changedIn: (commit) => changes([commitOf(commit)]).get(commitOf(commit)) ?? [],
    commitsTo: (since, path) => changedBy(since).get(path) ?? [],
    contains,
    isIn: holds,
    nameOf,
    lostSince: (commit, since, path) => moved.length > 0 && lostIn(commit, since).has(path),
    /** Whether a rebase has stopped half way, so that the branch is not what it will be. */
    rebasing: () => ["rebase-merge", "rebase-apply"].some((name) => existsSync(resolve(root, git("rev-parse", "--git-path", name).trim()))),
    /** Which commits took the place of those in the history of `old`, a commit that HEAD does not hold. */
    follow(old) {
      const list = (from, not) => described(linesOf(git("rev-list", "--reverse", "--topo-order", from, `^${not}`)));
      return pair(list(old, head), list(head, old));
    },
    subjectOf: (commit) => git("log", "-1", "--no-show-signature", "--format=%h %s", commit).trim(),
    keep: (commit, name) => git("update-ref", `refs/health-review/${name}/${commit}`, commit),
  };
  return view;
}

function readText(path) {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    throw new InputError(`cannot read '${path}' (${error.code})`);
  }
}

function readRecord(path) {
  let record;
  try {
    record = JSON.parse(readText(path));
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError(`'${path}' is not valid JSON: ${error.message}`);
  }
  return validate(record);
}

function init(options, io) {
  const repo = openGit(options.target);
  if (!repo.linked) throw new RefusedError(`'${options.target}' is the repository's own checkout; add a worktree and review that`);
  if (repo.holds(options.out)) throw new RefusedError(`'${options.out}' is inside the worktree, where each change to the record would undo the gate; keep it outside`);
  const { ref, count, unknown, ahead, guessed } = repo.behind();
  if (guessed) io.stderr.write(`Warning: the default branch of '${guessed}' is not known on this computer, so this compared with ${ref}; run git remote set-head ${guessed} --auto and look again\n`);
  if (count > 0 && options["behind-ok"] !== true) {
    throw new RefusedError(`'${options.target}' is ${count} commit${count === 1 ? "" : "s"} behind ${ref}; ask the owner to sync it, or to review it as it is with --behind-ok`);
  }
  if (unknown) io.stderr.write("Warning: the remote has no default branch on this computer, so whether the repository is behind is not known; fetch it and look\n");
  for (const other of ahead) io.stderr.write(`Warning: compared with ${ref}, but ${other.count} commit${other.count === 1 ? "" : "s"} behind ${other.ref}; ask the owner which of the two to review\n`);
  const base = options.base === undefined ? null : repo.baseOf(options.base);
  const named = options.path.map((path) => path.replace(/^(\.\/+)+/, "").replace(/(?<=.)\/+$/, ""));
  const paths = named.some((path) => path === "" || path === ".") ? [] : named;
  const noText = "binary, or text saved as UTF-16";
  for (const path of paths) {
    if (repo.scope([path], null).length > 0 || (base !== null && repo.deleted([path], base).length > 0)) continue;
    throw new InputError(repo.binaries([path], null).length > 0 ? `--path '${path}' holds only files with no text to review: ${noText}` : `no committed file matches --path '${path}'`);
  }
  const files = repo.scope(paths, base);
  const [binary, deleted] = [repo.binaries(paths, base), repo.deleted(paths, base)];
  if (files.length === 0) throw new InputError(`no committed file is in that scope${binary.length > 0 ? `; ${noText}: ${binary.join(", ")}` : ""}${deleted.length > 0 ? `; the changeset ${binary.length > 0 ? "also" : "only"} deletes files: ${deleted.join(", ")}` : ""}`);
  const change = base === null ? {} : { steps: options.steps ?? "all", older: options.older ?? "important" };
  const passes = options.passes === undefined ? (STEPS[change.steps] ?? null) : Number(options.passes);
  const record = {
    version: 1,
    subject: basename(resolve(options.target)),
    paths,
    base,
    bar: { agreed: null, stage: options.stage ?? "finished", by: options.auto ? "auto" : "owner", ...change, max_passes: passes, check: { command: null, passed_at: null }, gate: { command: null, passed_at: null } },
    excluded: [],
    slices: [{ name: "unsorted", files }],
    seams: [],
    unfinished: [],
    choices: [],
    redesigns: [],
    closings: [],
    passes: [],
    findings: [],
  };
  let file;
  try {
    file = openSync(options.out, "wx");
    writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  } catch (error) {
    if (error.code === "EEXIST") throw new RefusedError(`'${options.out}' exists; init never overwrites a record`);
    // Half a record would stop the next try. This call made the file, so it may remove it.
    if (file !== undefined) rmSync(options.out, { force: true });
    throw new InputError(`cannot write '${options.out}' (${error.code})`);
  } finally {
    if (file !== undefined) closeSync(file);
  }
  io.stdout.write(`${options.out}: ${files.length} files in scope at ${repo.head}\n`);
  if (binary.length > 0) io.stdout.write(`Left out, as ${noText}: ${binary.join(", ")}\n`);
  if (deleted.length > 0) io.stdout.write(`Deleted by this changeset, so in no slice; check what still needs them: ${deleted.join(", ")}\n`);
  return 0;
}

function coverage(options, io) {
  const record = readRecord(options.target);
  if (isChange(record) && options.commit === undefined) throw new UsageError("coverage of a change needs --commit, to know which lines had changed");
  if (!isChange(record) && options.since !== undefined) throw new UsageError("--since is for the review of a change");
  if (!existsSync(options.repo)) throw new InputError(`there is no folder '${options.repo}'; name the repository with --repo`);
  const slice = options.slice === SEAMS ? { files: record.seams } : record.slices.find((entry) => entry.name === options.slice);
  if (slice === undefined) throw new InputError(`the record has no slice '${options.slice}'; it has ${record.slices.map((entry) => entry.name).join(", ")}`);
  if (slice.files.length === 0) throw new InputError(`'${options.slice}' names no files, so there is nothing to compare; name the slice that holds the files that were read`);
  const texts = options.log.map((path) => ({ path, log: readText(path) }));
  const logs = texts.filter(({ log }) => hasOutput(log));
  if (logs.length === 0) throw new InputError("the log holds no tool output; check that it is the log of the review pass");
  for (const { path } of texts) if (!logs.some((entry) => entry.path === path)) io.stderr.write(`Warning: '${path}' holds no tool output, so it proves nothing\n`);
  const shownBy = (counts) => new Set(logs.flatMap(({ log }) => [...linesShown(log, counts)]));
  const shown = shownBy();
  const at = options.commit === undefined ? null : scoped(openGit(options.repo, record.moved), record);
  if (at !== null && at.commitOf(options.commit) === "") throw new InputError(`'${options.commit}' is not a commit in '${options.repo}'`);
  // As in status: a file that a later fix created or first changed was not there for the pass to read.
  const there = at === null ? slice.files : slice.files.filter((path) => at.wasInScope(options.commit, path, record.base));
  const absent = slice.files.filter((path) => !there.includes(path));
  const added = isChange(record) ? changedLines(options, record, at, there) : null;
  if (there.length === 0) throw new InputError(`no file of '${options.slice}' was in scope at '${options.commit}': ${slice.files.join(", ")}`);
  const known = [...new Set([...there, ...record.slices.flatMap((entry) => entry.files), ...record.seams])];
  const then = at?.textsAt(options.commit, known);
  const sourceOf = (path) => {
    if (then !== undefined) return then.get(path) ?? null;
    const full = join(options.repo, path);
    // A symbolic link may lead outside the repository, so it is never followed.
    return existsSync(full) && lstatSync(full).isFile() ? readText(full) : null;
  };
  const sources = new Map(known.map((path) => [path, sourceOf(path)]));
  const shared = linesShared([...sources.values()].filter((source) => source !== null));
  const roots = [resolve(options.repo), realpathSync(options.repo)];
  /** The calls of the Read tool that opened a file or an exact copy, which shows the same text. */
  const opened = (source) => {
    const copies = new Set([...sources].filter(([, other]) => other === source).flatMap(([path]) => roots.map((root) => join(root, path))));
    return ({ name, input }) => name === "Read" && copies.has(input?.file_path);
  };
  /** Whether a pass opened a file or its diff at all. */
  const touched = (path) => shown.has(`+++ b/${path}`) || shownBy(opened(sources.get(path))).size > 0;
  // With --since, a file that is as it was then has to be read only where status names it.
  const unchanged = added === null ? [] : there.filter((path) => added.get(path) === null && !touched(path));
  const files = there.filter((path) => !unchanged.includes(path)).map((path) => {
    const source = sources.get(path);
    if (source === null) throw new InputError(`'${path}' is not a file ${at === null ? "in" : "at"} '${options.commit ?? options.repo}'`);
    if (added === null) return { path, ...coverageOf(source, shown, shared, () => shownBy(opened(source))) };
    // Lines that other files hold too, or lines that only went, do not show which file was read.
    if ((added.get(path) ?? "").trim() === "") return { path, share: touched(path) ? 1 : 0, read: touched(path) };
    return { path, ...coverageOf(added.get(path), shown, shared, () => (touched(path) ? shown : new Set())) };
  });
  const missing = files.filter((file) => !file.read);
  print(options, io, { read: files.filter((file) => file.read).map((file) => file.path), not_read: missing.map(({ path: name, read: _, ...rest }) => ({ path: name, ...rest })), not_there: absent, ...(added === null ? {} : { not_changed: unchanged }) }, () => [
    ...missing.map((file) => `not read: ${file.path} (${file.needs_read_tool ? `it has no line of its own, so only opening it with the Read tool${added === null ? "" : ", or its diff,"} proves a read` : `${Math.floor(file.share * 100)}% of its ${added === null ? "" : "changed "}lines were shown`})`),
    ...unchanged.map((path) => `not changed since ${options.since}, and not opened: ${path}`),
    ...absent.map((path) => `not there to read at ${options.commit}: ${path}`),
    `${files.length - missing.length} of ${files.length} files read`,
  ]);
  return missing.length === 0 && files.length > 0 ? 0 : 1;
}

/** By path, the lines a pass over a change had to read, or null for a file that did not change. */
function changedLines(options, record, at, paths) {
  const since = options.since ?? at.leftAt(record.base, options.commit);
  if (at.commitOf(since) === "") throw new InputError(options.since === undefined ? `the base '${record.base}' does not show where the change began` : `'${options.since}' is not a commit in '${options.repo}'`);
  if (!at.contains(options.commit, since)) throw new InputError(`'${since}' is not in the history of '${options.commit}'`);
  return new Map(paths.map((path) => [path, at.linesAdded(since, options.commit, path)]));
}

function status(options, io) {
  const record = readRecord(options.target);
  const repo = scoped(openGit(options.repo, record.moved), record);
  for (const finding of record.findings) if (repo.known(finding.fixed_in ?? "")) finding.fixed_in = repo.nameOf(finding.fixed_in);
  const view = { ...repo, files: repo.scope(record.paths, record.base), wasInScope: (commit, path) => repo.wasInScope(commit, path, record.base) };
  const missing = gaps(record, view);
  const step = nextStep(record, view);
  const passes = { used: passesUsed(record), max: record.bar.max_passes ?? null };
  const settled = isSettled(record, missing);
  const ignored = uncounted(record, view);
  const closed = missing.some((gap) => ["check", "fix", "ask"].includes(gap.kind)) ? null : closing(record, view);
  const left = accepted(record).map(({ id, reason, accepted_on }) => ({ about: id, reason, accepted_on }));
  print(options, io, { healthy: missing.length === 0, settled, closed, ready: false, ...step, commit: repo.head, passes, missing: missing.map(({ about, message, later }) => ({ about, message, later })), uncounted: ignored, accepted: left }, () => [
    ...missing.map((gap) => `${gap.about}: ${gap.message}`),
    ...ignored.map(({ about, message }) => `${about} does not count: ${message}`),
    ...left.map(({ about, reason, accepted_on }) => `${about} is left unfixed, by the owner on ${accepted_on}: ${reason}`),
    `Passes: ${passes.used} of ${passes.max ?? "no agreed number"}`,
    closed !== null ? `Closed by the owner on ${closed.on}: ${closed.decision}` : missing.length === 0 ? `Healthy at ${repo.head}` : settled ? `Settled at ${repo.head}: ${record.bar.steps === "phase" ? "this phase is done, and the full read comes after the last one" : "pause here until the project is finished"}` : step.ready ? `Ready for the owner's decision at ${repo.head}: everything found is fixed` : `Still open: ${missing.length}`,
    `Next: ${step.next}`,
    `May stop: ${step.may_stop ? "yes" : "no"}`,
  ]);
  return missing.length === 0 || closed?.decision === "go ahead" ? 0 : 1;
}

/**
 * In a stack, a fix can go into a part below the change under review. The files that it
 * changed then belong to the review, as they do when the fix is made on the branch itself.
 */
function scoped(repo, record) {
  if (!isChange(record)) return repo;
  const point = repo.leftAt(record.base, repo.head);
  const below = new Map();
  for (const { check, decision, fixed_in: fix } of record.findings) {
    if (check !== "confirmed" || decision !== "fix" || !repo.known(fix ?? "") || !repo.contains(point, fix)) continue;
    for (const path of repo.changedIn(fix)) below.set(path, [...(below.get(path) ?? []), fix]);
  }
  if (below.size === 0) return repo;
  return {
    ...repo,
    scope: (paths, base) => [...new Set([...repo.scope(paths, base), ...repo.scope([...below.keys()], null).filter((path) => below.has(path) && (paths.length === 0 || paths.some((entry) => within(path, entry))))])],
    wasInScope: (commit, path, base) => repo.wasInScope(commit, path, base) || (below.get(path) ?? []).some((fix) => repo.contains(commit, fix) && repo.wasInScope(commit, path, null)),
  };
}

/** Follow the commits that the record names to where a rebase put them. */
function moved(options, io) {
  const record = readRecord(options.target);
  const repo = openGit(options.repo, record.moved);
  if (repo.rebasing()) throw new RefusedError("a rebase has stopped half way; finish it with gh stack rebase --continue, or undo it with --abort");
  if (!repo.clean) throw new RefusedError("there are uncommitted changes; commit them first, so that the branch is what the next pass will read");
  const known = record.moved ?? [];
  const move = { same: {}, changed: {}, lost: [] };
  const onBranch = (list) => list.find((name) => repo.isIn(repo.head, name));
  const names = () => namesFrom([...known, move]);
  const isLost = (commit) => [...known, move].some((entry) => entry.lost.includes(commit));
  // The latest first: what is known about its commits then also holds for the passes before it.
  const named = [...record.findings.map((finding) => finding.fixed_in), ...record.passes.map((pass) => pass.commit), ...(FULL_HASH.test(record.base ?? "") ? [record.base] : [])].reverse();
  const place = `${basename(options.target).replace(/\.json$/, "").replace(/[^A-Za-z0-9-]+/g, "-")}-${createHash("sha256").update(realpathSync(options.target)).digest("hex").slice(0, 8)}`;
  for (const commit of new Set(named)) {
    if (!repo.known(commit ?? "") || onBranch(names().successors(commit)) !== undefined) continue;
    const found = repo.follow(commit);
    for (const [old, now] of Object.entries(found.same)) if (onBranch(names().aliases(old)) === undefined) move.same[old] = now;
    for (const [old, now] of Object.entries(found.changed)) if (onBranch(names().successors(old)) === undefined) move.changed[old] = now;
    move.lost.push(...found.lost.filter((old) => !isLost(old) && onBranch(names().successors(old)) === undefined));
    repo.keep(commit, place);
  }
  // The owner's answer holds for the code they were asked about, so that has to stay as well.
  for (const { commit } of record.closings ?? []) if (repo.known(commit) && !repo.isIn(repo.head, commit)) repo.keep(commit, place);
  if (Object.keys({ ...move.same, ...move.changed }).length + move.lost.length > 0) {
    const { aliases } = names();
    for (const finding of record.findings) if (repo.known(finding.fixed_in ?? "")) finding.fixed_in = onBranch(aliases(finding.fixed_in)) ?? finding.fixed_in;
    record.moved = [...known, move];
    const next = `${options.target}.${process.pid}.new`;
    let made = false;
    try {
      closeSync(openSync(next, "wx"));
      made = true;
      writeFileSync(next, `${JSON.stringify(record, null, 2)}\n`);
      renameSync(next, options.target);
    } catch (error) {
      // Only what this call made is removed.
      if (made) rmSync(next, { force: true });
      throw new InputError(`cannot write '${options.target}' (${error.code}); it is as it was`);
    }
  }
  const view = { same: Object.keys(move.same).length, changed: Object.entries(move.changed).map(([from, to]) => ({ was: repo.subjectOf(from), is: repo.subjectOf(to) })), lost: move.lost.map(repo.subjectOf) };
  print(options, io, view, () => [
    `${view.same} commit${view.same === 1 ? "" : "s"} moved with the same change`,
    ...view.changed.map(({ was, is }) => `changed on the way, so to be read again: ${was}, now ${is}`),
    ...view.lost.map((commit) => `no longer on this branch: ${commit}`),
  ]);
  return view.changed.length + view.lost.length === 0 ? 0 : 1;
}

function print(options, io, data, pretty) {
  const machine = options.format === "json" || (options.format === undefined && !io.stdout.isTTY);
  io.stdout.write(machine ? `${JSON.stringify(data, null, 2)}\n` : `${pretty().join("\n")}\n`);
}

const PROBLEMS = [
  [UsageError, "usage", "The command line is not valid", 400, 2, "run with --help to see the commands"],
  [RefusedError, "refused", "The record was not written", 409, 3, "do what the message says, then run the command again"],
  [InputError, "input-unreadable", "An input cannot be used", 422, 4, "correct what the message names"],
];

function problem(error) {
  const known = PROBLEMS.find(([type]) => error instanceof type);
  const [, slug, title, code, exitCode, fix] = known ?? [null, "internal", "The command failed", 500, 70, "report this with the command you ran"];
  return {
    type: `https://github.com/modeled-information-format/claude-code-plugins/blob/main/plugins/project-standards/skills/health-review/references/record.md#${slug}`,
    title,
    status: code,
    detail: error.message,
    exit_code: exitCode,
    retry_after: null,
    suggested_fix: { description: fix, applicability: "unspecified" },
    code_actions: [],
  };
}

/** Run one command. `io` holds the streams, so tests can read what was written. */
export function main(args, io) {
  try {
    const options = parse(args);
    if (options.command === "help") io.stdout.write(HELP);
    else if (options.command === "report") io.stdout.write(report(readRecord(options.target)));
    else return { init, coverage, status, moved }[options.command](options, io);
    return 0;
  } catch (error) {
    const details = problem(error);
    const format = args.includes("--format") ? args[args.indexOf("--format") + 1] : undefined;
    const machine = format === "json" || (format !== "pretty" && !io.stderr.isTTY);
    io.stderr.write(machine ? `${JSON.stringify(details)}\n` : `Error: ${details.detail}\n  Fix: ${details.suggested_fix.description}\n`);
    return details.exit_code;
  }
}
