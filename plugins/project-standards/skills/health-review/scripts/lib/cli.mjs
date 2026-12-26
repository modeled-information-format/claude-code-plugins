// The command line of the health review record: arguments, files, and Git.

import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

import { coverageOf, gaps, InputError, isSettled, linesShared, linesShown, nextStep, passesUsed, report, SEAMS, uncounted, validate, within } from "./record.mjs";

export const HELP = `usage: health.mjs init REPO --out RECORD [--path PATH]... [--base REF]
                       [--stage STAGE] [--passes N] [--behind-ok | --auto]
       health.mjs coverage RECORD --repo REPO --slice NAME --log LOG [--log LOG]...
                       [--commit COMMIT]
       health.mjs status RECORD --repo REPO
       health.mjs report RECORD

Keep the record of a health review. Only init writes, and only a new record.

  init       write a record that lists the files in scope, all still unsorted
  coverage   say which files of a slice a review pass was shown in full
  status     list what is missing before the subject is healthy, the next step,
             and whether the review may stop here
  report     print every finding in full, as Markdown

  --commit COMMIT   the commit that the pass read, for coverage (default: the
                    files as they are now)
  --stage STAGE     finished, or building for a project that is not (default:
                    finished)
  --passes N        the most review passes the owner allows
  --auto            the owner started this review to run without questions;
                    needs --passes and --stage
  --behind-ok       let init record a repository that is behind its remote
  --format FORMAT   pretty or json, for coverage and status (default: pretty on
                    a terminal, else json)
  --help            show this text

Exit codes: 0 done or healthy, 1 not healthy or not all read, 2 usage, 3
refused, 4 a file or the repository cannot be read, 70 internal.
`;

class UsageError extends Error {}
class RefusedError extends Error {}

const FLAGS = {
  init: ["out", "path", "base", "stage", "passes", "behind-ok", "auto"],
  coverage: ["repo", "slice", "log", "commit", "format"],
  status: ["repo", "format"],
  report: [],
};
const NEEDS = { init: ["out"], coverage: ["repo", "slice", "log"], status: ["repo"], report: [] };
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
    else options[name] = value;
  }
  if (options.target === undefined || options.target.trim() === "") throw new UsageError(`${command} needs a ${command === "init" ? "repository" : "record"}`);
  for (const name of NEEDS[command]) if (options[name] === undefined || options[name].length === 0) throw new UsageError(`${command} needs --${name}`);
  if (options.passes !== undefined && !/^[1-9]\d{0,3}$/.test(options.passes)) throw new UsageError(`--passes is '${options.passes}'; use a whole number above 0`);
  if (options.stage !== undefined && !["finished", "building"].includes(options.stage)) throw new UsageError(`unknown stage '${options.stage}'; use finished or building`);
  if (options.auto && options.stage === undefined) throw new UsageError("--auto needs --stage, because only the owner knows whether the project is finished");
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

function openGit(root) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !ELSEWHERE.includes(name)));
  const git = (...args) => execFileSync("git", [...SAFE_GIT, "-C", root, ...args], { encoding: "utf8", env, maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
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
  const contains = once((commit, older) => commitOf(commit) !== "" && commitOf(older) !== "" && attempt(null, "merge-base", "--is-ancestor", commitOf(older), commitOf(commit)) !== null);
  /**
   * Where a commit left its base, or nothing where the base already has it. The local copy
   * of a branch may be older than the remote's, which was merged in, so the later point of
   * the two counts. A copy that the branch was merged into shows no point any more.
   */
  const leftAt = once((base, commit) => {
    const name = /^refs\/heads\/(.+)$/.exec(base)?.[1];
    const copies = name === undefined ? [] : remotes().map((remote) => `refs/remotes/${remote}/${name}`).filter((ref) => commitOf(ref) !== "");
    return [base, ...copies].filter((ref) => !contains(ref, commit)).map((ref) => attempt("", "merge-base", commitOf(ref), commitOf(commit)).trim()).filter((point) => point !== "").reduce((best, point) => (best === "" || contains(point, best) ? point : best), "");
  });
  const split = (listed) => listed.split("\0").filter((path) => path !== "");
  const textAt = once((commit, path) => attempt(null, "cat-file", "blob", `${commit}:${path}`));
  /** Plain files with text only: a link, a submodule, or an image has none to review. */
  const listed = once((paths, base) => {
    let from = git("hash-object", "-t", "tree", "--stdin").trim(); // An empty tree.
    let deleted = [];
    let files = split(git("ls-tree", "-r", "-z", "--full-tree", "HEAD")).filter((entry) => entry.startsWith("100")).map((entry) => entry.slice(entry.indexOf("\t") + 1));
    if (base !== null) {
      if (commitOf(base) === "") throw new InputError(`the base '${base}' is not a commit in this repository`);
      if (contains(base, head)) throw new InputError(`the base '${base}' already has everything on this branch, so there is no changeset; if it was merged, set base to the commit where the branch began`);
      const point = leftAt(base, head);
      if (point === "") throw new InputError(`the base '${base}' shares no history with the current commit; name another, or fetch the full history`);
      const changed = new Set(split(git("diff", "--name-only", "--no-renames", "-z", point, "HEAD")));
      const there = new Set(split(git("ls-tree", "-r", "-z", "--full-tree", "--name-only", "HEAD")));
      deleted = [...changed].filter((path) => !there.has(path));
      files = files.filter((path) => changed.has(path));
      from = point;
    }
    const wanted = (path) => paths.length === 0 || paths.some((entry) => within(path, entry));
    files = files.filter(wanted);
    // The repository's attributes may call a text file binary, so its content decides.
    const marked = new Set(split(git("diff", "--numstat", "--no-renames", "--no-ext-diff", "--no-textconv", "-z", from, "HEAD")).filter((entry) => entry.startsWith("-\t-\t")).map((entry) => entry.slice(4)));
    const isBinary = (path) => marked.has(path) && (textAt("HEAD", path) ?? "").includes("\0");
    return { files: files.filter((path) => !isBinary(path)), binary: files.filter(isBinary), deleted: deleted.filter(wanted) };
  });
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
      const [found] = ["origin", ...others.filter((name) => name !== "origin")].flatMap((remote) => {
        const named = attempt("", "symbolic-ref", "--quiet", "--short", `refs/remotes/${remote}/HEAD`).trim();
        return [named, `${remote}/main`, `${remote}/master`].filter((name) => name !== "" && commitOf(`refs/remotes/${name}`) !== "").map((ref) => ({ remote, ref }));
      });
      if (found === undefined) return { ref: null, count: 0, unknown: others.length > 0 };
      const { remote, ref } = found;
      const local = commitOf(`refs/heads/${ref.slice(remote.length + 1)}`) || head;
      const counts = [head, local].map((commit) => Number(git("rev-list", "--count", `${commit}..${commitOf(`refs/remotes/${ref}`)}`)));
      return { ref, count: Math.max(...counts), unknown: false };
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
    blob: once((commit, path) => attempt("", "rev-parse", "--verify", "--quiet", "--end-of-options", `${commit}:${path}`).trim() || null),
    /** A file's text at a commit, or null where it did not exist. */
    textAt,
    /** Whether a file at `path` would be seen as a change to this worktree. */
    holds(path) {
      const folder = dirname(resolve(path));
      if (!existsSync(folder)) return false;
      // The native call gives the letter case on the disk, which may differ from the one typed.
      const full = join(realpathSync.native(folder), basename(path));
      return within(full, realpathSync.native(root)) && attempt(null, "check-ignore", "--quiet", "--", full) === null;
    },
    /** In a changeset, a file counts from the commit that first changed it. */
    wasInScope: (commit, path, base) => {
      const point = base === null ? "" : leftAt(base, commit);
      return view.blob(commit, path) !== null && (point === "" || view.blob(commit, path) !== view.blob(point, path));
    },
    known: (commit) => /^[0-9a-f]{40,64}$/.test(commit) && commitOf(commit) === commit,
    changedIn: once((commit) => {
      const full = commitOf(commit);
      const listed = full === "" ? null : attempt(null, "diff-tree", "--root", "-r", "-z", "--no-commit-id", "--name-only", "--no-renames", "--diff-merges=first-parent", full);
      // An empty list would read as proof that every changed file was looked at.
      if (listed === null) throw new InputError(`Git cannot list the files that '${commit}' changed; this needs Git 2.31 or later`);
      return split(listed);
    }),
    commitsTo: once((since, path) => {
      // Only full hashes go on: Git could take other text from the record for an option.
      const [from, to] = [since, "HEAD"].map(commitOf);
      return from === "" || to === "" ? [] : attempt("", "rev-list", `${from}..${to}`, "--", `:(literal)${path}`).split("\n").filter((commit) => commit !== "");
    }),
    contains,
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
  const { ref, count, unknown } = repo.behind();
  if (count > 0 && options["behind-ok"] !== true) {
    throw new RefusedError(`'${options.target}' is ${count} commit${count === 1 ? "" : "s"} behind ${ref}; ask the owner to sync it, or to review it as it is with --behind-ok`);
  }
  if (unknown) io.stderr.write("Warning: the remote has no default branch on this computer, so whether the repository is behind is not known; fetch it and look\n");
  const base = options.base === undefined ? null : repo.baseOf(options.base);
  const named = options.path.map((path) => path.replace(/^(\.\/+)+/, "").replace(/(?<=.)\/+$/, ""));
  const paths = named.some((path) => path === "" || path === ".") ? [] : named;
  const noText = "binary or not saved as UTF-8";
  for (const path of paths) {
    if (repo.scope([path], null).length > 0) continue;
    throw new InputError(repo.binaries([path], null).length > 0 ? `--path '${path}' holds only files with no text to review: they are ${noText}` : `no committed file matches --path '${path}'`);
  }
  const files = repo.scope(paths, base);
  const [binary, deleted] = [repo.binaries(paths, base), repo.deleted(paths, base)];
  if (files.length === 0) throw new InputError(`no committed file is in that scope${binary.length > 0 ? `; ${noText}: ${binary.join(", ")}` : ""}${deleted.length > 0 ? `; the changeset ${binary.length > 0 ? "also" : "only"} deletes files: ${deleted.join(", ")}` : ""}`);
  const record = {
    version: 1,
    subject: basename(resolve(options.target)),
    paths,
    base,
    bar: { agreed: null, stage: options.stage ?? "finished", by: options.auto ? "auto" : "owner", max_passes: options.passes === undefined ? null : Number(options.passes), gate: { command: null, passed_at: null } },
    excluded: [],
    slices: [{ name: "unsorted", files }],
    seams: [],
    unfinished: [],
    choices: [],
    redesigns: [],
    passes: [],
    findings: [],
  };
  try {
    writeFileSync(options.out, `${JSON.stringify(record, null, 2)}\n`, { flag: "wx" });
  } catch (error) {
    if (error.code === "EEXIST") throw new RefusedError(`'${options.out}' exists; init never overwrites a record`);
    throw new InputError(`cannot write '${options.out}' (${error.code})`);
  }
  io.stdout.write(`${options.out}: ${files.length} files in scope at ${repo.head}\n`);
  if (binary.length > 0) io.stdout.write(`Left out, as ${noText}: ${binary.join(", ")}\n`);
  if (deleted.length > 0) io.stdout.write(`Deleted by this changeset, so in no slice; check what still needs them: ${deleted.join(", ")}\n`);
  return 0;
}

function coverage(options, io) {
  const record = readRecord(options.target);
  const slice = options.slice === SEAMS ? { files: record.seams } : record.slices.find((entry) => entry.name === options.slice);
  if (slice === undefined) throw new InputError(`the record has no slice '${options.slice}'; it has ${record.slices.map((entry) => entry.name).join(", ")}`);
  if (slice.files.length === 0) throw new InputError(`'${options.slice}' names no files, so there is nothing to compare`);
  const logs = options.log.map(readText);
  const shownBy = (counts) => new Set(logs.flatMap((log) => [...linesShown(log, counts)]));
  const shown = shownBy();
  const at = options.commit === undefined ? null : openGit(options.repo);
  if (at !== null && at.commitOf(options.commit) === "") throw new InputError(`'${options.commit}' is not a commit in '${options.repo}'`);
  // A file that a later fix created was not there for the pass to read.
  const paths = at === null ? slice.files : slice.files.filter((path) => at.blob(options.commit, path) !== null);
  if (paths.length === 0) throw new InputError(`no file of '${options.slice}' existed at '${options.commit}'`);
  const sourceOf = (path) => {
    if (at !== null) return at.textAt(options.commit, path);
    const full = join(options.repo, path);
    // A symbolic link may lead outside the repository, so it is never followed.
    return existsSync(full) && lstatSync(full).isFile() ? readText(full) : null;
  };
  const sources = new Map([...new Set([...paths, ...record.slices.flatMap((entry) => entry.files), ...record.seams])].map((path) => [path, sourceOf(path)]));
  const shared = linesShared([...sources.values()].filter((source) => source !== null));
  /** Whether a tool call names a file, and not one whose path only ends or begins the same way. */
  const names = (path) => {
    const longer = [...sources.keys()].filter((other) => other.endsWith(`/${path}`));
    const pattern = new RegExp(`(?<![\\w.-])${path.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}(?![\\w-]|\\.\\w)`);
    return (input) => pattern.test(longer.reduce((rest, other) => rest.replaceAll(other, ""), input));
  };
  /** An exact copy shows the same text, so naming either will do. */
  const copies = (source) => [...sources].filter(([, other]) => other === source).map(([path]) => names(path));
  const files = paths.map((path) => {
    const source = sources.get(path);
    if (source === null) throw new InputError(`'${path}' is not a file ${at === null ? "in" : "at"} '${options.commit ?? options.repo}'`);
    return { path, ...coverageOf(source, shown, shared, () => shownBy((input) => copies(source).some((counts) => counts(input)))) };
  });
  const missing = files.filter((file) => !file.read);
  print(options, io, { read: files.filter((file) => file.read).map((file) => file.path), not_read: missing.map(({ path, share }) => ({ path, share })) }, () => [
    ...missing.map((file) => `not read: ${file.path} (${Math.floor(file.share * 100)}% of its lines were shown)`),
    `${files.length - missing.length} of ${files.length} files read`,
  ]);
  return missing.length === 0 ? 0 : 1;
}

function status(options, io) {
  const record = readRecord(options.target);
  const repo = openGit(options.repo);
  const view = { ...repo, files: repo.scope(record.paths, record.base), wasInScope: (commit, path) => repo.wasInScope(commit, path, record.base) };
  const missing = gaps(record, view);
  const step = nextStep(record, view);
  const passes = { used: passesUsed(record), max: record.bar.max_passes ?? null };
  const settled = isSettled(record, missing);
  const ignored = uncounted(record, view);
  print(options, io, { healthy: missing.length === 0, settled, ...step, commit: repo.head, passes, missing: missing.map(({ about, message, later }) => ({ about, message, later })), uncounted: ignored }, () => [
    ...missing.map((gap) => `${gap.about}: ${gap.message}`),
    ...ignored.map(({ about, message }) => `${about} does not count: ${message}`),
    `Passes: ${passes.used} of ${passes.max ?? "no agreed number"}`,
    missing.length === 0 ? `Healthy at ${repo.head}` : settled ? `Settled at ${repo.head}: pause here until the project is finished` : `Not healthy yet: ${missing.length} open`,
    `Next: ${step.next}`,
    `May stop: ${step.may_stop ? "yes" : "no"}`,
  ]);
  return missing.length === 0 ? 0 : 1;
}

function print(options, io, data, pretty) {
  const machine = options.format === "json" || (options.format === undefined && !io.stdout.isTTY);
  io.stdout.write(machine ? `${JSON.stringify(data, null, 2)}\n` : `${pretty().join("\n")}\n`);
}

const PROBLEMS = [
  [UsageError, "usage", "The command line is not valid", 400, 2, "run with --help to see the commands"],
  [RefusedError, "refused", "The record was not written", 409, 3, "do what the message says, then run init again"],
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
    else return { init, coverage, status }[options.command](options, io);
    return 0;
  } catch (error) {
    const details = problem(error);
    const format = args.includes("--format") ? args[args.indexOf("--format") + 1] : undefined;
    const machine = format === "json" || (format !== "pretty" && !io.stderr.isTTY);
    io.stderr.write(machine ? `${JSON.stringify(details)}\n` : `Error: ${details.detail}\n  Fix: ${details.suggested_fix.description}\n`);
    return details.exit_code;
  }
}
