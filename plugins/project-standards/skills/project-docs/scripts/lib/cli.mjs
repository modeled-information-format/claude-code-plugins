// The command line: arguments, files, and output. The rules are in the other modules.

import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

import { auditReport } from "./audit.mjs";
import { CHECKS, scan } from "./checks.mjs";
import { planConversion } from "./mif.mjs";
import { addPass, checkReaders, checkRecord, close, nextStep, RecordError, RefusedError, report, ROUNDS, settle, wordsIn } from "./record.mjs";
import { hash, InputError, openRepo } from "./repo.mjs";
import { checkStack } from "./stack.mjs";

export const HELP = `usage: docs.mjs scan [REPO] [--path PATH]... [--base REF] [--only CHECK]... [--advice]
       docs.mjs convert [REPO] [--path PATH]... [--write]
       docs.mjs audit REPO --out REPORT --results FILE [--path PATH]... [--base REF]
       docs.mjs init REPO --out RECORD --readers FILE [--path PATH]... [--base REF]
                     [--rounds N]
       docs.mjs status RECORD --repo REPO
       docs.mjs pass RECORD --repo REPO --results FILE
       docs.mjs settle RECORD --repo REPO --results FILE
       docs.mjs close RECORD --repo REPO --decision DECISION --words TEXT [--rounds N]
       docs.mjs report RECORD --repo REPO [--out REPORT]
       docs.mjs stack REPO --base REF --finished REF --branch BRANCH...

Check, convert, and review a project's documents.

  scan       check every document, or those that a change affects; changes nothing
  convert    list the MIF front matter that pages under docs/ lack; with --write,
             add it
  audit      write the report file of an audit, from what its readers found; it names
             the documents that nobody read
  init       start the record of a review, once the owner has agreed the plan
  status     say what comes next, and whether the review may stop here
  pass       add what one reading found
  settle     record what became of findings
  close      record the owner's answer: "go ahead", "more rounds", "hold", or "resume"
  report     print the review as a MIF document, in Markdown; with --out, save it
  stack      check branches that are to become stacked pull requests: each builds on
             the one before, is right by itself, and nothing is lost; changes nothing

  REPO              a folder in a Git repository (default: the current folder)
  --path PATH       only documents under this folder, or this file
  --base REF        only documents that the work since this branch or commit
                    affects, with work that is not committed yet
  --only CHECK      only findings of this check
  --advice          list every piece of advice (default: count it by document)
  --readers FILE    JSON: who reads the documents, and what each must be able to do
  --results FILE    JSON: what an audit or a pass found, or what became of findings
  --out FILE        where the report or record goes: outside the repository, or
                    ignored by Git
  --finished REF    the branch or commit that holds all of the finished work
  --branch BRANCH   a branch of the stack; give the lowest first
  --rounds N        the most rounds the owner allows (default: ${ROUNDS.change} with --base, else
                    ${ROUNDS.project}); for close, how many more
  --write           let convert change files
  --no-schema       do not run mif-cli, which checks the full MIF schema
  --format FORMAT   pretty or json (default: pretty on a terminal, else json)
  --help            show this text

Exit codes: 0 done, with nothing to correct or do; 1 something to correct or do; 2 usage;
3 refused; 4 a file or the repository cannot be read; 70 internal.
`;

class UsageError extends Error {}

const FLAGS = {
  scan: ["path", "base", "only", "advice", "no-schema"],
  convert: ["path", "write"],
  audit: ["out", "results", "path", "base", "no-schema"],
  init: ["out", "readers", "path", "base", "rounds"],
  status: ["repo", "no-schema"],
  pass: ["repo", "results", "no-schema"],
  settle: ["repo", "results", "no-schema"],
  close: ["repo", "decision", "words", "rounds", "no-schema"],
  report: ["repo", "out", "no-schema"],
  stack: ["base", "finished", "branch"],
};
const NEEDS = { audit: ["out", "results"], init: ["out", "readers"], status: ["repo"], pass: ["repo", "results"], settle: ["repo", "results"], close: ["repo", "decision", "words"], report: ["repo"], stack: ["base", "finished"] };
const MANY = ["path", "only", "branch"];
const SWITCHES = ["advice", "write", "no-schema"];
const DECISIONS = ["go ahead", "more rounds", "hold", "resume"];

function parse(args) {
  if (args.includes("--help") || args.includes("-h")) return { command: "help" };
  const [command, ...rest] = args;
  if (!Object.hasOwn(FLAGS, command ?? "")) throw new UsageError(`unknown command '${command ?? ""}'; use ${Object.keys(FLAGS).join(", ")}`);
  const options = { command, target: undefined, path: [], only: [], branch: [] };
  while (rest.length > 0) {
    const arg = rest.shift();
    if (!arg.startsWith("-")) {
      if (options.target !== undefined) throw new UsageError(`unexpected argument '${arg}'`);
      options.target = arg;
      continue;
    }
    const name = arg.replace(/^--/, "");
    if (!arg.startsWith("--") || ![...FLAGS[command], "format"].includes(name)) throw new UsageError(`${command} has no option '${arg}'`);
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
  if (options.target === undefined && !["scan", "convert"].includes(command)) throw new UsageError(`${command} needs a ${["init", "audit", "stack"].includes(command) ? "repository" : "record"}`);
  for (const name of NEEDS[command] ?? []) if (options[name] === undefined) throw new UsageError(`${command} needs --${name}`);
  if (command === "stack" && options.branch.length === 0) throw new UsageError("stack needs --branch, once for each branch, the lowest first");
  if (options.rounds !== undefined && !/^[1-9]\d*$/.test(options.rounds)) throw new UsageError(`--rounds is '${options.rounds}'; use a whole number above 0`);
  if (options.format !== undefined && !["pretty", "json"].includes(options.format)) throw new UsageError(`unknown format '${options.format}'; use pretty or json`);
  if (options.decision !== undefined && !DECISIONS.includes(options.decision)) throw new UsageError(`unknown decision '${options.decision}'; use ${DECISIONS.map((one) => `"${one}"`).join(", ")}`);
  if (options.decision === "more rounds" && options.rounds === undefined) throw new UsageError("more rounds needs --rounds, how many the owner added");
  for (const only of options.only) if (!CHECKS.some((check) => check.id === only)) throw new UsageError(`unknown check '${only}'; use ${CHECKS.map((check) => check.id).join(", ")}`);
  return options;
}

function readJson(path, what) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    throw new InputError(`${what} '${path}' cannot be read: ${error.code}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new InputError(`${what} '${path}' is not valid JSON: ${error.message}`);
  }
}

/** Written beside the record and then moved over it, so that a failure cannot leave half a file. */
function save(path, record) {
  writeFileSync(`${path}.new`, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(`${path}.new`, path);
}

/** Paths are given from the current folder, or from the repository's root. */
function scopePaths(repo, target, paths) {
  return paths.map((given) => {
    const candidates = [given, relative(realpathSync(repo.root), resolve(realpathSync(target), given))].map((path) => path.replace(/^\.\//, "").replace(/\/$/, "") || ".");
    const found = candidates.find((path) => path === "." || repo.files.includes(path) || repo.files.some((file) => file.startsWith(`${path}/`)));
    if (found === undefined) throw new InputError(`--path '${given}' holds no file of the repository`);
    return found;
  });
}

/** The state of the documents under review, for the rules in record.mjs. */
function look(repo, record, options, now) {
  const found = scan(repo, { paths: record.paths, base: record.base, now, schema: !options["no-schema"] });
  const texts = Object.fromEntries(repo.docs.map((path) => [path, hash(repo.read(path) ?? "")]));
  const hashOf = (path) => (repo.read(path) === null ? null : hash(repo.read(path)));
  const sources = Object.fromEntries(found.scope.map((path) => [path, Object.fromEntries(found.described.get(path).map((file) => [file, hashOf(file)]))]));
  return {
    scope: found.scope, required: found.required, texts, sources, hashOf, focus: found.focus,
    words: Object.fromEntries(found.scope.map((path) => [path, wordsIn(repo.read(path))])),
  };
}

/** A new file outside what Git would commit. With an `id`, the earlier report of the same review may be replaced. */
function placeFor(repo, given, id) {
  const out = resolve(given);
  if (existsSync(out) && statSync(out).isDirectory()) throw new InputError(`'${given}' is a folder; name a file in it`);
  if (existsSync(out) && (id == null || !readFileSync(out, "utf8").includes(`\nid: ${id}\n`))) throw new RefusedError(`'${given}' exists; ${id === undefined ? "continue that review, or name another file" : "name another file"}`);
  if (!existsSync(dirname(out))) throw new InputError(`the folder of '${given}' does not exist`);
  // The real folder: a linked one, such as /tmp on macOS, would look as if it were elsewhere.
  const inside = relative(realpathSync(repo.root), join(realpathSync(dirname(out)), basename(out)));
  if (!inside.startsWith("..") && !isAbsolute(inside)) {
    let ignored = true;
    try {
      repo.git("check-ignore", "-q", "--", inside);
    } catch {
      ignored = false;
    }
    if (!ignored) throw new RefusedError("the file would be committed with the project; keep it outside the repository, or have Git ignore it");
  }
  return out;
}

function audit(repo, options, now) {
  const out = placeFor(repo, options.out, null);
  const paths = scopePaths(repo, options.target, options.path);
  const found = scan(repo, { paths, base: options.base ?? null, now, schema: !options["no-schema"] });
  const commit = repo.hasCommits() ? repo.git("rev-parse", "--short", "HEAD").trim() : null;
  const { text, view } = auditReport(readJson(options.results, "the results file"), found, { id: randomUUID(), subject: repo.webAddress() ?? repo.name, commit, on: now.toISOString().slice(0, 10), paths, files: repo.files });
  writeFileSync(out, text);
  return { report: out, ...view };
}

function init(repo, options, now) {
  const out = placeFor(repo, options.out);
  const base = options.base ?? null;
  const record = {
    version: 1, id: randomUUID(), subject: repo.webAddress() ?? repo.name, created: now.toISOString(), base, paths: scopePaths(repo, options.target, options.path),
    readers: checkReaders(readJson(options.readers, "the readers file")), rounds_allowed: Number(options.rounds ?? (base === null ? ROUNDS.project : ROUNDS.change)), passes: [], findings: [], closings: [],
  };
  const { scope, required } = scan(repo, { paths: record.paths, base, now, schema: false });
  if (scope.length === 0) throw new RefusedError(base === null ? "there is no document to review; write the first ones, then review them" : "no document is affected by this change; write what it needs, then review that");
  save(out, record);
  return { record: options.out, documents: scope.length, rounds_allowed: record.rounds_allowed, required };
}

const place = ({ path, line }) => `${path}${line ? `:${line}` : ""}`;

function scanView(found, options) {
  const wanted = (finding) => options.only.length === 0 || options.only.includes(finding.check);
  const findings = found.findings.filter(wanted);
  const advice = findings.filter((finding) => finding.level === "advice");
  const count = (key) => Object.fromEntries(Object.entries(Object.groupBy(advice, key)).map(([name, list]) => [name, list.length]).sort((a, b) => b[1] - a[1]));
  const listAll = options.advice || options.only.length > 0;
  return {
    documents: found.scope.length,
    focus: {
      first: listAll ? found.focus.first : found.focus.first.slice(0, 10),
      more: listAll ? 0 : Math.max(0, found.focus.first.length - 10),
      not_ranked: listAll ? found.focus.not_ranked : found.focus.not_ranked.length,
      busy_undescribed: found.focus.busy_undescribed.slice(0, 10),
      commits_read: found.focus.commits_read,
      shallow: found.focus.shallow,
    },
    required: findings.filter((finding) => finding.level === "required"),
    advice: listAll ? advice : { total: advice.length, by_check: count((finding) => finding.check), by_document: count((finding) => finding.path) },
    excepted: found.excepted.map(({ check, path, reason }) => ({ check, path, reason })),
    mif_schema: found.mif_schema,
    not_checked: found.unchecked,
    ...(found.impact && { change: found.impact }),
  };
}

function scanPretty(view) {
  const out = [];
  if (view.change) {
    out.push(`Documents that the change affects (${view.change.affected.length})`, ...view.change.affected.map(({ path, because }) => `  ${path}: ${because.join("; ")}`));
    if (view.change.noted.length > 0) out.push("", `Names that are gone from the code (${view.change.noted.length}): correct each, unless it tells readers about the change`, ...view.change.noted.map(({ doc, lines, name }) => `  ${doc}:${lines.join(",")}: ${name}`));
    if (view.change.unmentioned.length > 0) out.push("", `Changed files that no document names (${view.change.unmentioned.length})`, ...view.change.unmentioned.map((path) => `  ${path}`));
    out.push("");
  }
  const { focus } = view;
  if (focus.first.length > 0) out.push("Look here first", ...focus.first.map(({ path, why }) => `  ${path}: ${why.join("; ")}`), ...(focus.more > 0 ? [`  and ${focus.more} more; add --advice to list them`] : []), "");
  if (focus.busy_undescribed.length > 0) out.push("Code that changes often and that no document describes", ...focus.busy_undescribed.map(({ path, commits }) => `  ${path}: ${commits} commits`), "");
  if (view.required.length > 0) out.push(`Required (${view.required.length})`, ...view.required.map((finding) => `  ${place(finding)}: ${finding.message} [${finding.check}]`), "");
  if (Array.isArray(view.advice)) {
    if (view.advice.length > 0) out.push(`Advice (${view.advice.length})`, ...view.advice.map((finding) => `  ${place(finding)}: ${finding.message} [${finding.check}]`), "");
  } else if (view.advice.total > 0) out.push(`Advice (${view.advice.total}); add --advice to list it`, ...Object.entries(view.advice.by_check).map(([check, number]) => `  ${check}: ${number}`), "");
  for (const { check, path, reason } of view.excepted) out.push(`Excepted: ${check} in ${path} (${reason})`);
  out.push(`${view.documents} documents, ${view.required.length} required, ${Array.isArray(view.advice) ? view.advice.length : view.advice.total} advice`);
  const unranked = Array.isArray(focus.not_ranked) ? focus.not_ranked.length : focus.not_ranked;
  out.push(`History: ${focus.commits_read} commits read${focus.shallow ? ", from a shallow copy, so older changes are missing" : ""}; ${unranked} documents name no code, so history cannot rank them`);
  out.push(`MIF schema: ${view.mif_schema}`, `Not checked: ${view.not_checked.external_links} links to other sites, ${view.not_checked.site_links} links from a site's root`);
  return `${out.join("\n")}\n`;
}

function convertPretty(view) {
  const out = [];
  for (const { path, set } of view.changes) out.push(`${path}: ${Object.entries(set).map(([key, value]) => `${key} ${value}`).join(", ")}`);
  for (const { path, field, reason } of view.undecided) out.push(`${path}: read it and set '${field}' yourself; ${reason}`);
  out.push(`${view.changes.length} documents ${view.written ? "changed" : "to change; add --write to change them"}, ${view.undecided.length} left to decide`);
  return `${out.join("\n")}\n`;
}

const statusPretty = (step) => {
  const out = [`${step.state}: ${step.next}`];
  for (const path of step.files ?? []) out.push(`  ${path}${step.why?.[path] ? `: ${step.why[path]}` : ""}`);
  for (const path of step.not_read_since_change ?? []) out.push(`  changed since it was last read: ${path}`);
  for (const need of step.needs ?? []) out.push(`  a reader must be able to: ${need}`);
  out.push(`round ${step.rounds} of ${step.rounds_allowed}, ${step.open} findings open, ${step.may_stop ? "may stop here" : "do not stop here"}`);
  return `${out.join("\n")}\n`;
};

const stackPretty = ({ ready, stack, problems, not_committed }) => `${[...stack.map(({ branch, base, files }, index) => `${index + 1}. ${branch}, on ${base}: ${files.length} ${files.length === 1 ? "file" : "files"}`), ...problems.map((one) => `  ${one}`), ...(not_committed.length > 0 ? [`not committed, and not part of the stack: ${not_committed.join(", ")}`] : []), ready ? "ready" : "not ready"].join("\n")}\n`;

const objectPretty = (view) => `${Object.entries(view).map(([key, value]) => `${key.replaceAll("_", " ")}: ${value}`).join("\n")}\n`;

const PROBLEMS = [
  [UsageError, "usage", "The command line is not valid", 400, 2, "run with --help to see the commands"],
  [RefusedError, "refused", "The command was refused", 409, 3, "do what the message says first"],
  [RecordError, "input-invalid", "A file has the wrong contents", 400, 4, "correct the entry that the message names"],
  [InputError, "input-unreadable", "A file or the repository cannot be read", 404, 4, "correct the path or file that the message names"],
];

function problem(error) {
  const known = PROBLEMS.find(([type]) => error instanceof type);
  const [, slug, title, status, exitCode, fix] = known ?? [null, "internal", "The program failed", 500, 70, "report this with the command you ran"];
  return {
    type: `https://github.com/modeled-information-format/claude-code-plugins/blob/main/plugins/project-standards/skills/project-docs/references/record.md#${slug}`,
    title, status, detail: error.message, exit_code: exitCode, retry_after: null, suggested_fix: { description: fix, applicability: "unspecified" }, code_actions: [],
  };
}

function run(options, io) {
  const { command } = options;
  const folder = ["scan", "convert", "audit", "init", "stack"].includes(command) ? (options.target ?? ".") : options.repo;
  if (!existsSync(folder)) throw new InputError(`the folder '${folder}' does not exist`);
  const repo = openRepo(folder);
  if (command === "scan") {
    const view = scanView(scan(repo, { paths: scopePaths(repo, folder, options.path), base: options.base ?? null, now: io.now, schema: !options["no-schema"] }), options);
    return { view, pretty: scanPretty, code: view.required.length > 0 ? 1 : 0 };
  }
  if (command === "convert") {
    const paths = scopePaths(repo, folder, options.path);
    const wanted = repo.docs.filter((path) => paths.length === 0 || paths.some((one) => one === "." || path === one || path.startsWith(`${one}/`)));
    const { edits, undecided } = planConversion(repo, wanted, io.now);
    const changes = [...edits].filter(([path, edit]) => edit.text !== repo.read(path));
    if (options.write) for (const [path, edit] of changes) writeFileSync(join(repo.root, path), edit.text);
    const view = { written: options.write === true, changes: changes.map(([path, { set }]) => ({ path, set })), undecided };
    return { view, pretty: convertPretty, code: undecided.length > 0 || (!options.write && changes.length > 0) ? 1 : 0 };
  }
  if (command === "stack") {
    const view = checkStack(repo, { base: options.base, finished: options.finished, branches: options.branch, now: io.now });
    return { view, pretty: stackPretty, code: view.ready ? 0 : 1 };
  }
  if (command === "audit") return { view: audit(repo, options, io.now), pretty: objectPretty, code: 0 };
  if (command === "init") return { view: init(repo, options, io.now), pretty: objectPretty, code: 0 };

  const record = checkRecord(readJson(options.target, "the record"));
  const now = look(repo, record, options, io.now);
  const on = io.now.toISOString().slice(0, 10);
  if (command === "report") {
    const text = report(record, now);
    if (options.out === undefined) return { text, code: 0 };
    const out = placeFor(repo, options.out, record.id);
    writeFileSync(out, text);
    return { view: { report: out }, pretty: objectPretty, code: 0 };
  }
  if (command === "pass") addPass(record, now, readJson(options.results, "the results file"), on);
  if (command === "settle") settle(record, now, readJson(options.results, "the decisions file"));
  if (command === "close") close(record, now, { decision: options.decision, words: options.words, rounds: Number(options.rounds ?? 0), on });
  if (command !== "status") save(options.target, record);
  const { asked, ...step } = nextStep(record, now);
  const findings = record.findings.filter((finding) => ["open", "ask"].includes(finding.state)).map(({ after, described, ...finding }) => finding);
  // Why these come first, for a reader who has to divide their attention.
  const why = Object.fromEntries(now.focus.first.filter((entry) => step.files?.includes(entry.path)).map((entry) => [entry.path, entry.why.join("; ")]));
  const done = step.state === "closed" || (step.state === "ready" && step.healthy === true);
  return { view: { ...step, ...(Object.keys(why).length > 0 && { why }), ...(findings.length > 0 && { findings }) }, pretty: statusPretty, code: command !== "status" || done ? 0 : 1 };
}

/** Run one command. `io` holds the streams and the time, so that tests can give their own. */
export function main(args, io) {
  let format = args[args.indexOf("--format") + 1];
  try {
    const options = parse(args);
    if (options.command === "help") {
      io.stdout.write(HELP);
      return 0;
    }
    format = options.format;
    const { view, text, pretty, code } = run(options, io);
    const machine = format === "json" || (format === undefined && !io.stdout.isTTY);
    io.stdout.write(text ?? (machine ? `${JSON.stringify(view, null, 2)}\n` : pretty(view)));
    return code;
  } catch (error) {
    const details = problem(error);
    const machine = format === "json" || (format !== "pretty" && !io.stderr.isTTY);
    io.stderr.write(machine ? `${JSON.stringify(details)}\n` : `Error: ${details.detail}\n  Fix: ${details.suggested_fix.description}\n`);
    return details.exit_code;
  }
}
