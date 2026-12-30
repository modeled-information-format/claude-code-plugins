#!/usr/bin/env node
// Finds what keeps going wrong across Claude Code sessions, remembers it between runs, and says whether a fix helped.

import { copyFileSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { foldersOf, merged, problems } from "./lib/count.mjs";
import { DETECTORS } from "./lib/problems.mjs";
import { turnsOf } from "./lib/read.mjs";
import { rulesOf } from "./lib/rules.mjs";
import { statusOf } from "./lib/status.mjs";
import { claudeDir, load, save, stateDir } from "./lib/store.mjs";

const HELP = `Usage: sessions.mjs <command> [options]

  scan                       read new and changed session logs
  status                     show what needs a decision, and whether fixes helped
  list                       show everything that repeats, most widespread first
  where <problem>            show the folders where a problem happened
  rules <folder>             list the rules and memories that load in a project
  record <problem> <answer>  keep the owner's decision: fixed, ignored, or reopened.
                             For a rule without a counted problem: rule/<short name>
  separate <text>            leave projects whose folder name holds <text> out of
                             the results, unless --only asks for them

  --note TEXT       with record: what was decided, and why
  --old FILE        with record: keep a copy of this file as it is now; can be repeated
  --only TEXT       count only projects whose folder name holds TEXT
  --all             with list: show problems of a single session too
  --logs DIR        the session logs; kept for later scans (default ~/.claude/projects)
  --state-dir DIR   where the counts are kept (default ~/.local/state/session-review)
  --format FORMAT   pretty or json`;

const ANSWERS = ["fixed", "ignored", "reopened"];
// Folders that tests and helper runs leave behind. They are not the owner's work.
const TEMPORARY = /^-(?:private-)?(?:tmp|var)(?:[-/]|$)/;
const STALE = 60 * 60_000;
const SHOWN = 10;

class UsageError extends Error {}
class BusyError extends Error {}

const projectOf = (folder) => folder.replace(/--claude-worktrees.*|-worktrees-.*/, "");
const holds = (project, text) => project.toLowerCase().includes(text.toLowerCase());

function logsIn(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".jsonl"))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => {
      const inside = path.slice(root.length + 1);
      // Sessions lie directly in a project's folder, and helpers under subagents. Other files there are not logs.
      return !TEMPORARY.test(inside) && (inside.split("/").length === 2 || /\/subagents\/(?:.*\/)?agent-[^/]*$/.test(inside));
    })
    .sort();
}

function holderOf(lock) {
  try {
    return { pid: Number(readFileSync(lock, "utf8")), age: Date.now() - statSync(lock).mtimeMs };
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function runs({ pid, age }) {
  if (!pid || age > STALE) return false; // a number that has since gone to another program must not block for ever
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

/** Lets one scan run at a time. A lock whose scan has died is moved aside. */
async function locked(folder, work) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const lock = join(folder, "scan.lock");
  const holder = holderOf(lock);
  if (holder && !runs(holder)) {
    renameSync(lock, `${lock}.${process.pid}`);
    rmSync(`${lock}.${process.pid}`, { force: true });
  }
  try {
    writeFileSync(lock, String(process.pid), { flag: "wx" });
  } catch (error) {
    if (error.code === "EEXIST") throw new BusyError("another scan is running; try again when it is done");
    throw error;
  }
  const held = () => holderOf(lock)?.pid === process.pid;
  try {
    return await work(held);
  } finally {
    if (held()) rmSync(lock, { force: true });
  }
}

/** Why the last scan gave no counts, or null. A scan that was killed leaves only its lock. */
function failedScan(folder) {
  const holder = holderOf(join(folder, "scan.lock"));
  if (holder && !runs(holder)) return "it was stopped before it finished";
  return load(folder, "last-scan.json", {}).failed ?? null;
}

async function scan(folder, given, held) {
  const facts = load(folder, "facts.json", { files: {} });
  const same = facts.detectors === DETECTORS;
  const logs = realpathSync(given ?? facts.logs ?? join(claudeDir(), "projects"));
  const paths = logsIn(logs);
  const todo = [];
  for (const path of paths) {
    const { size, mtimeMs } = statSync(path);
    const known = same ? facts.files[path] : null;
    if (known?.size !== size || known.mtimeMs !== mtimeMs) todo.push({ path, size, mtimeMs });
  }
  const unknown = [];
  const next = todo.values();
  const work = async () => {
    for (const { path, size, mtimeMs } of next) {
      const read = await turnsOf(path);
      const name = path.slice(logs.length + 1).split("/")[0];
      if (read.unknown) unknown.push(path);
      else facts.files[path] = { size, mtimeMs, project: projectOf(name), folder: name, turns: read.turns };
    }
  };
  await Promise.all(Array.from({ length: 8 }, work));
  if (unknown.length > 0) throw new Error(`the format of ${unknown.length} log(s) is not known, so nothing was saved. The first: ${unknown.sort()[0]}`);
  if (!held()) throw new Error("another scan took over, so this one saved nothing");
  save(folder, "facts.json", { files: facts.files, logs, detectors: DETECTORS, scanned: new Date().toISOString() });
  return { read: todo.length, unchanged: paths.length - todo.length, kept: Object.keys(facts.files).length - paths.length };
}

/** The turns that count, after leaving out what the owner keeps separate. */
function counted(folder, only) {
  const facts = load(folder, "facts.json", null);
  if (!facts) {
    const failed = failedScan(folder);
    throw new Error(`nothing has been scanned yet; run scan first${failed ? `. The last scan failed: ${failed}` : ""}`);
  }
  const { separate } = load(folder, "settings.json", { separate: [] });
  const turns = merged(facts.files).filter((turn) => (only ? holds(turn.folder, only) : !separate.some((text) => holds(turn.folder, text))));
  return { scanned: facts.scanned, turns };
}

const decisionsIn = (folder) => load(folder, "decisions.json", { decisions: [] }).decisions;

/** The decisions in force: "reopened" takes back the one before it. */
export function inForce(decisions) {
  const latest = new Map(decisions.map((entry) => [entry.problem, entry]));
  return [...latest.values()].filter((entry) => entry.answer !== "reopened");
}

function status(folder, only) {
  const { scanned, turns } = counted(folder, only);
  return { scanned, failed: failedScan(folder), ...statusOf(turns, inForce(decisionsIn(folder)), new Date()) };
}

function record(folder, [problem, answer], { note, old = [] }) {
  if (!problem || !ANSWERS.includes(answer)) throw new UsageError(`record needs a problem and one of: ${ANSWERS.join(", ")}`);
  if (!note) throw new UsageError("record needs --note, so that the reason is known later");
  if (!problem.startsWith("rule/") && !counted(folder, "").turns.some((turn) => turn.did.has(problem)))
    throw new UsageError(`no session had the problem ${problem}; see list --all, or use rule/<short name> for a rule`);
  const at = new Date().toISOString();
  const kept = old.map((path, index) => {
    const copy = join(folder, "old", at.replaceAll(":", "-"), `${index + 1}-${basename(path)}`);
    mkdirSync(join(copy, ".."), { recursive: true, mode: 0o700 });
    copyFileSync(path, copy);
    return { path: realpathSync(path), copy };
  });
  const entry = { problem, answer, note, at, kept };
  save(folder, "decisions.json", { decisions: [...decisionsIn(folder), entry] });
  return entry;
}

function separate(folder, [text]) {
  if (!text) throw new UsageError("separate needs the text that the folder names hold");
  const settings = load(folder, "settings.json", { separate: [] });
  const all = [...new Set([...settings.separate, text])];
  save(folder, "settings.json", { separate: all });
  return { separate: all };
}

const line = (row) => `  ${`${row.sessions} of ${row.eligible}`.padStart(12)} sessions  ${String(row.projects).padStart(3)} projects  ${row.name}`;
const section = (title, lines) => (lines.length > 0 ? [title, ...lines, ""] : []);
const rate = ({ sessions, eligible }) => `${sessions} of ${eligible}`;

const PRETTY = {
  scan: (it) => `Read ${it.read} logs. ${it.unchanged} had not changed. Kept the counts of ${it.kept} that are gone.`,
  list: (it) => [`${it.sessions} sessions, scanned ${it.scanned.slice(0, 16)}`, ...it.problems.map(line)].join("\n"),
  where: (it) => it.folders.map((row) => `  ${String(row.sessions).padStart(4)} sessions  ${row.folder}`).join("\n"),
  status: (it) =>
    [
      `Scanned ${it.scanned.slice(0, 16)}`,
      ...(it.failed ? [`The last scan FAILED: ${it.failed}`] : []),
      "",
      ...section("Hooks that failed in the last 7 days", it.hooks.map(line)),
      ...section("Repeats in the last 30 days, with no decision yet", [...it.undecided.slice(0, SHOWN).map(line), ...(it.undecided.length > SHOWN ? [`  and ${it.undecided.length - SHOWN} more; --format json has them all`] : [])]),
      ...section("Fixes: sessions with the problem, in the 30 days before and since", it.controls.map((row) => `  ${rate(row.before)} before, ${rate(row.after)} since ${row.since.slice(0, 10)}  ${row.problem}`)),
    ].join("\n").trimEnd(),
  rules: (it) =>
    [
      ...section("Rules that load here", it.files.map((file) => `  ${String(file.lines).padStart(5)} lines  ${file.changed}  ${file.path}`)),
      ...section("Memories", it.memories.map((file) => `  ${String(file.lines).padStart(5)} lines  ${file.changed}  ${file.path}`)),
      ...section("Faults", it.faults.map((entry) => `  ${entry.fault}: ${entry.path}`)),
    ].join("\n").trimEnd(),
  record: (it) => `Recorded: ${it.problem} is ${it.answer}.${it.kept.map((file) => `\nKept ${file.copy}`).join("")}`,
  separate: (it) => `Kept separate: ${it.separate.join(", ")}`,
};

const OPTIONS = {
  logs: { type: "string" },
  "state-dir": { type: "string" },
  note: { type: "string" },
  old: { type: "string", multiple: true },
  only: { type: "string" },
  all: { type: "boolean" },
  format: { type: "string", default: "pretty" },
  help: { type: "boolean", short: "h" },
};

async function run(command, rest, values) {
  const folder = stateDir(values["state-dir"]);
  if (command === "scan") {
    try {
      const result = await locked(folder, (held) => scan(folder, values.logs, held));
      save(folder, "last-scan.json", { at: new Date().toISOString() });
      return result;
    } catch (error) {
      // The hook runs this with nobody watching, so the failure has to be there for the next status.
      if (!(error instanceof BusyError)) save(folder, "last-scan.json", { at: new Date().toISOString(), failed: error.message });
      throw error;
    }
  }
  if (command === "status") return status(folder, values.only);
  if (command === "list") {
    const { scanned, turns } = counted(folder, values.only);
    return { scanned, sessions: new Set(turns.map((turn) => turn.session)).size, problems: problems(turns).filter((row) => values.all || row.sessions > 1) };
  }
  if (command === "where") {
    if (!rest[0]) throw new UsageError("where needs a problem, as list names it");
    return { problem: rest[0], folders: foldersOf(counted(folder, values.only).turns, rest[0]) };
  }
  if (command === "rules") return rulesOf(rest[0] ?? ".", claudeDir());
  if (command === "record") return record(folder, rest, values);
  return separate(folder, rest);
}

export async function main(args) {
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: OPTIONS });
  } catch (error) {
    throw new UsageError(error.message);
  }
  const { values, positionals: [command, ...rest] } = parsed;
  if (values.help) return HELP;
  if (!Object.hasOwn(PRETTY, command ?? "")) throw new UsageError(HELP);
  if (!["pretty", "json"].includes(values.format)) throw new UsageError("--format is pretty or json");
  const result = await run(command, rest, values);
  return values.format === "json" ? JSON.stringify(result) : PRETTY[command](result);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (text) => process.stdout.write(`${text}\n`),
    (error) => {
      process.stderr.write(`${error instanceof UsageError ? "" : "sessions: "}${error.message}\n`);
      process.exitCode = error instanceof UsageError ? 2 : 1;
    },
  );
}
