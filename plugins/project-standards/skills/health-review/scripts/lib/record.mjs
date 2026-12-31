// The rules of a health review: what a valid record is, and what is still
// missing before its subject is healthy. No files, no Git: callers pass both in.

import { CHECKS, KINDS, nextPass, START, STEPS } from "./change.mjs";

export const LEVELS = ["low", "medium", "high", "xhigh", "max", "ultra"];
export const SEAMS = "(seams)";
/** The levels a review climbs by itself. The ones above are the owner's to start. */
const CLIMB = LEVELS.slice(0, LEVELS.indexOf("xhigh") + 1);
/** A round that confirms this many important findings is repeated at the same level. */
const REPEAT_FROM = 3;
/** After this many rounds at medium or above that found important defects, the owner is asked whether to go on. */
const STALLED = 3;
/** What the owner can answer when a review is closed. Only `more passes` lets it go on. */
const CLOSINGS = ["go ahead", "more passes", "hold"];
/** This many repeats in a row at one level put the design in question. */
const REPEATS = 3;
const READ_SHARE = 0.95;
export const FULL_HASH = /^[0-9a-f]{40,64}$/;

/** The record, the log, or the repository cannot be used. */
export class InputError extends Error {}

const oneOf = (value, allowed, where) => {
  if (!allowed.includes(value)) throw new InputError(`${where} is '${value}'; use ${allowed.join(", ")}`);
};
const listOf = (value, where) => {
  if (!Array.isArray(value)) throw new InputError(`${where} is not a list`);
  return value;
};
const objectsOf = (value, where) => {
  for (const entry of listOf(value, where)) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) throw new InputError(`${where} holds an entry that is not an object`);
  }
  return value;
};
const text = (value) => typeof value === "string" && value.trim() !== "";

const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00Z`).getUTCDate() === Number(value.slice(8));
/** A defect that the owner chose to leave: with their words, and the day they said them. */
const isAccepted = (finding) => finding.decision === "accept" && text(finding.reason) && (finding.accepted_on ?? null) !== null;
/** The confirmed defects that the owner chose to leave. */
export const accepted = (record) => record.findings.filter((finding) => finding.check === "confirmed" && isAccepted(finding));

/** A review of a change goes through counted steps. A record with only a base is an older kind. */
export const isChange = (record) => (record.bar.steps ?? null) !== null;
/** An older defect that a review of a change may leave for separate work. */
const isListed = (record, finding) => isChange(record) && finding.decision === "list" && finding.origin === "older" && (record.bar.older === "list" || (record.bar.older !== "all" && finding.severity === "minor"));

/** Refuse a record that a typing mistake could make look healthy. */
export function validate(record) {
  if (record?.version !== 1) throw new InputError("the record's version is not 1");
  if (!text(record.subject)) throw new InputError("subject is empty");
  if (typeof record.bar?.gate !== "object" || record.bar.gate === null) throw new InputError("bar.gate is missing");
  oneOf(record.bar.gate.none ?? false, text(record.bar.gate.command) ? [false] : [true, false], "bar.gate.none");
  const check = record.bar.check ?? null;
  if (check !== null && (typeof check !== "object" || !((check.command ?? null) === null || text(check.command)))) throw new InputError("bar.check needs a command, or null where the project has one command for everything");
  const limit = record.bar.max_passes ?? null;
  if (limit !== null && !(Number.isInteger(limit) && limit > 0)) throw new InputError(`bar.max_passes is '${limit}'; use a whole number above 0`);
  const agreed = record.bar.agreed ?? null;
  if (agreed !== null && !isDate(agreed)) throw new InputError(`bar.agreed is '${agreed}'; use the date of the agreement, such as 2026-01-15, or null`);
  oneOf(record.bar.by ?? "owner", ["owner", "auto"], "bar.by");
  oneOf(record.bar.stage ?? "finished", ["finished", "building"], "bar.stage");
  if (isChange(record)) {
    oneOf(record.bar.steps, Object.keys(STEPS), "bar.steps");
    oneOf(record.bar.older ?? "important", ["important", "all", "list"], "bar.older");
    if ((record.base ?? null) === null) throw new InputError("bar.steps is for the review of a change, which needs a base");
    if (record.bar.stage === "building") throw new InputError("bar.stage is 'building', which is for a whole project; for one phase of a change, use 'phase' in bar.steps");
  }
  for (const part of listOf(record.unfinished ?? [], "unfinished")) if (!text(part)) throw new InputError("unfinished holds an empty entry");
  for (const choice of objectsOf(record.choices ?? [], "choices")) {
    if (!text(choice.about) || !text(choice.chosen) || !text(choice.passed_over)) throw new InputError("each choice needs about, chosen, and passed_over");
  }
  if (record.base !== null && !text(record.base)) throw new InputError("base is missing or empty; use null where the review is not of a changeset");
  for (const path of listOf(record.paths, "paths")) if (!text(path)) throw new InputError("paths holds an empty path");
  for (const entry of objectsOf(record.excluded, "excluded")) {
    if (!text(entry.path) || !text(entry.reason)) throw new InputError("each excluded entry needs a path and a reason");
  }
  const names = new Set();
  objectsOf(record.passes, "passes");
  for (const entry of objectsOf(record.redesigns ?? [], "redesigns")) {
    if (!text(entry.after) || !text(entry.chosen)) throw new InputError("each entry in redesigns needs after and chosen");
    oneOf(entry.after, record.passes.map((pass) => pass?.id), "after in redesigns");
  }
  for (const entry of objectsOf(record.closings ?? [], "closings")) {
    oneOf(entry.after, record.passes.map((pass) => pass?.id), "after in closings");
    oneOf(entry.decision, CLOSINGS, "decision in closings");
    if (!text(entry.words) || !text(entry.commit) || !isDate(entry.on)) throw new InputError("each entry in closings needs the owner's words, the commit, and the date in on, such as 2026-01-15");
  }
  for (const slice of objectsOf(record.slices, "slices")) {
    if (!text(slice.name) || slice.name === SEAMS || names.has(slice.name)) throw new InputError(`slice name '${slice.name}' is empty, reserved, or used twice`);
    names.add(slice.name);
    for (const path of listOf(slice.files, `the files of slice '${slice.name}'`)) if (!text(path)) throw new InputError(`the files of slice '${slice.name}' hold an empty path`);
  }
  for (const path of listOf(record.seams, "seams")) if (!text(path)) throw new InputError("seams holds an empty path");
  for (const move of objectsOf(record.moved ?? [], "moved")) {
    for (const name of listOf(move.lost, "lost in moved")) if (!FULL_HASH.test(name)) throw new InputError("lost in moved needs full hashes; only the moved command writes it");
    for (const kind of ["same", "changed"]) {
      const pairs = Object.entries(typeof move[kind] === "object" && move[kind] !== null ? move[kind] : { "": "" });
      if (pairs.some((names) => !names.every((name) => FULL_HASH.test(name)))) throw new InputError("each entry in moved needs same and changed, with full hashes; only the moved command writes them");
    }
  }
  const passes = new Set();
  for (const pass of objectsOf(record.passes, "passes")) {
    if (!text(pass.id) || passes.has(pass.id)) throw new InputError(`pass id '${pass.id}' is empty or used twice`);
    passes.add(pass.id);
    oneOf(pass.slice, [...names, SEAMS], `the slice of pass ${pass.id}`);
    oneOf(pass.kind ?? "review", isChange(record) ? Object.keys(KINDS) : ["review"], `the kind of pass ${pass.id}`);
    oneOf(pass.level, LEVELS, `the level of pass ${pass.id}`);
    if (!text(pass.commit)) throw new InputError(`pass ${pass.id} has no commit`);
    for (const path of listOf(pass.read, `the read list of pass ${pass.id}`)) if (!text(path)) throw new InputError(`the read list of pass ${pass.id} holds an empty path`);
    oneOf(pass.prior ?? false, [true, false], `prior of pass ${pass.id}`);
  }
  const ids = new Set();
  for (const finding of objectsOf(record.findings, "findings")) {
    if (!text(finding.id) || ids.has(finding.id)) throw new InputError(`finding id '${finding.id}' is empty or used twice`);
    ids.add(finding.id);
    if (!text(finding.file) || !text(finding.summary)) throw new InputError(`finding ${finding.id} needs a file and a summary`);
    oneOf(finding.pass, [...passes], `the pass of finding ${finding.id}`);
    oneOf(finding.severity, ["important", "minor"], `the severity of finding ${finding.id}`);
    if ((finding.origin ?? null) !== null) oneOf(finding.origin, ["change", "fix", "older"], `the origin of finding ${finding.id}`);
    oneOf(finding.check, ["unchecked", "confirmed", "rejected"], `the check of finding ${finding.id}`);
    if ((finding.accepted_on ?? null) !== null && !isDate(finding.accepted_on)) throw new InputError(`accepted_on of finding ${finding.id} is '${finding.accepted_on}'; use the date on which the owner said to leave it`);
    if (finding.check === "confirmed" || (finding.decision ?? null) !== null) oneOf(finding.decision, ["pending", "fix", "accept", ...(isChange(record) ? ["list"] : [])], `the decision of finding ${finding.id}`);
  }
  return record;
}

/** Passes run against the budget. One from before the plan was agreed is free. */
export const passesUsed = (record) => record.passes.filter((pass) => pass.prior !== true).length;

/** Whether `path` is the entry itself or inside it. */
export const within = (path, entry) => path === entry || path.startsWith(entry.endsWith("/") ? entry : `${entry}/`);

const isExcluded = (record, path) => record.excluded.some((entry) => (entry.path.endsWith("/") ? path.startsWith(entry.path) : path === entry.path));

const confirmedIn = (record, passes) => record.findings.filter((finding) => finding.check === "confirmed" && !isAccepted(finding) && !isListed(record, finding) && passes.some((pass) => pass.id === finding.pass));
const isImportant = (finding) => finding.severity === "important";
/** Whether the project has a quick level, so that the gate can wait until nothing else is open. */
const hasLevels = (record) => text(record.bar.check?.command) && text(record.bar.gate.command);
/** Whether a finding decides what comes next. In a change, a defect that was there before it does not. */
const isCounted = (record, finding) => isImportant(finding) && !(isChange(record) && finding.origin === "older");

/**
 * What still stands between the subject and its bar, as a list of
 * `{ kind, about, message, later }`. Empty means healthy. `later` marks what waits until
 * a project that is still being built is finished; see `isSettled`.
 *
 * `kind` says what settles it, and `nextStep` goes by nothing else, so that the two
 * cannot disagree: `check`, `fix`, or `ask` for a finding; `tree`, `record`, `plan`,
 * `quick`, `gate`, `budget`, or `stage`; `design` for a redesign; `unread` for last fixes that no
 * pass has read; and `pass` for a pass, with the `level` it takes and, in a change, its
 * `step` and `files`.
 *
 * `repo` answers: `head`, `clean`, `files` in scope, `blob(commit, path)`,
 * `wasInScope(commit, path)`, whether a file with text was there to review at a commit,
 * `known(commit)`, whether it is the full hash of a commit that exists,
 * `contains(commit, older)`, whether a commit has another in its history,
 * `changedIn(commit)`, the files that a commit changed, and
 * `commitsTo(since, path)`, the commits after `since` that changed a file on this branch,
 * where a merge counts as one commit, and, where the record has moves,
 * `lostSince(commit, since, path)`, whether a commit lacks a change to a file that `since` had.
 * After a rebase, `contains` and `commitsTo` know a commit under each name it has had.
 */
export function gaps(record, repo) {
  const found = [];
  const building = record.bar.stage === "building";
  const add = (kind, about, message, more = {}) => found.push({ kind, about, message, later: false, ...more });

  if (building) add("stage", "stage", "the project is still being built, so it can be settled but not healthy", { later: true });

  if (record.bar.steps === "phase") add("stage", "stage", "one full read of all phases together comes after the last one", { later: true });

  if (!text(record.bar.agreed)) add("plan", "bar", record.bar.by === "auto" ? "the plan has not been shown and started" : "the owner has not agreed the plan");
  if (!text(record.bar.gate.command)) add("gate", "gate", "no gate command is recorded");
  // Running the gate again would not help where only the hash is wrong.
  else if (text(record.bar.gate.passed_at) && !repo.known(record.bar.gate.passed_at)) add("record", "gate", `names the commit '${record.bar.gate.passed_at}', which is not the full hash of a commit in this repository`);
  else if (record.bar.gate.passed_at !== repo.head) add("gate", "gate", `'${record.bar.gate.command}' has not passed at the current commit`);
  if (hasLevels(record) && record.bar.gate.passed_at !== repo.head) {
    const { command, passed_at: at } = record.bar.check;
    if (text(at) && !repo.known(at)) add("record", "check", `names the commit '${at}', which is not the full hash of a commit in this repository`);
    else if (at !== repo.head) add("quick", "check", `'${command}' has not passed at the current commit`);
  }
  if (!repo.clean) add("tree", "tree", "there are uncommitted changes, which no pass has seen");

  const inScope = repo.files.filter((path) => !isExcluded(record, path));
  if (inScope.length === 0) add("record", "scope", "no file is in scope");
  for (const path of inScope) {
    const owners = record.slices.filter((slice) => slice.files.includes(path));
    if (owners.length === 0) add("record", path, "is in no slice and is not excluded");
    if (owners.length > 1) add("record", path, `is in ${owners.length} slices: ${owners.map((slice) => slice.name).join(", ")}`);
  }

  // A name such as HEAD moves with the branch, so it would always look up to date.
  const vague = (kind, about, commit) => {
    if (repo.known(commit)) return false;
    add(kind, about, `names the commit '${commit}', which is not the full hash of a commit in this repository`);
    return true;
  };
  // A full hash that Git no longer has cannot be corrected: that pass proves nothing.
  for (const pass of record.passes) if (!FULL_HASH.test(pass.commit)) vague("record", pass.id, pass.commit);

  for (const finding of record.findings) {
    if (finding.check === "unchecked") add("check", finding.id, "has not been checked against the code");
    else if (!text(finding.evidence)) add("check", finding.id, `is ${finding.check} with no evidence`);
    if (finding.check !== "confirmed") continue;
    if (isChange(record) && !text(finding.origin)) add("check", finding.id, "does not say in origin whether it came with the change, with a fix, or is older");
    if (finding.decision === "list" && !isListed(record, finding)) add("fix", finding.id, "cannot be left on a list: only an older defect can, as bar.older says");
    if (finding.decision === "pending") {
      const mine = !isImportant(finding) || record.bar.by === "auto";
      add(mine ? "fix" : "ask", finding.id, !isImportant(finding) ? "is minor, so choose the fix yourself; never put it to the owner" : record.bar.by === "auto" ? "is not fixed; choose the fix yourself, and log it in choices" : "waits for the owner's answer");
    }
    if (finding.decision === "accept" && !isAccepted(finding)) add("fix", finding.id, "is left unfixed without the owner's own words and the date, in reason and accepted_on");
    if (finding.decision === "fix") {
      const seen = record.passes.find((pass) => pass.id === finding.pass).commit;
      if (!text(finding.fixed_in)) add("fix", finding.id, "is to be fixed and is not");
      else if (vague("fix", finding.id, finding.fixed_in)) continue;
      else if (!repo.contains(repo.head, finding.fixed_in)) add("fix", finding.id, `is fixed in ${finding.fixed_in}, which this branch does not contain; after a rebase, run moved`);
      else if (repo.contains(seen, finding.fixed_in)) add("fix", finding.id, `names ${finding.fixed_in} as its fix, but the pass that found it already had that commit`);
      else if (repo.changedIn(finding.fixed_in).length === 0) add("fix", finding.id, `names ${finding.fixed_in} as its fix, which changed no file`);
    }
  }

  const parts = partsOf(record);
  if (!isChange(record) && parts.length > 1 && record.seams.length === 0) add("record", SEAMS, "no files are named for the points where slices meet");
  for (const part of parts) {
    const unknown = part.files.filter((path) => !inScope.includes(path));
    if (unknown.length > 0 && inScope.length > 0) add("record", part.name, `names files that are not in scope: ${unknown.join(", ")}`);
    const { open, design, unread = null } = progress(record, repo, part.name);
    if (open !== null) add("pass", part.name, open.message, { level: open.level, step: open.step, files: open.files });
    if (unread !== null) add("unread", part.name, unread);
    if (design !== null) add("design", part.name, design.message, { after: design.after });
  }

  // Last, because a spent budget matters only while something else is open.
  const limit = record.bar.max_passes ?? null;
  const used = passesUsed(record);
  if (limit === null) add("budget", "budget", "no pass budget is agreed");
  else if (used > limit) add("budget", "budget", `${used} passes were run and the owner agreed ${limit}`);
  else if (used === limit && found.some((gap) => !gap.later)) add("budget", "budget", `all ${limit} passes are used; fix everything found, then report what no pass has looked at`);
  return found;
}

/**
 * Whether a project that is still being built has gone as far as it should for now:
 * the last round of each part confirmed few important findings, and all are fixed. The
 * same goes for a phase of a change, which waits for the full read of all phases.
 */
export const isSettled = (record, found) => (record.bar.stage === "building" || record.bar.steps === "phase") && found.every((gap) => gap.later);

/**
 * The one thing to do now, and whether the review may stop here. It may not while a
 * finding is unchecked or a confirmed defect is unfixed: a fix uses no pass, so a spent
 * budget is no reason to leave one. Only a question for the owner waits, and never in a
 * review started with `--auto`. `ready` is there when everything found is fixed and the
 * owner is to decide how the review closes.
 */
export function nextStep(record, git) {
  const found = gaps(record, git);
  const open = hasLevels(record) ? found.filter((gap) => gap.kind !== "gate") : found;
  const step = stepFor(record, git, open);
  // The long level runs once, when nothing else is open, and not after each batch of fixes.
  const isLast = step.ready || (isSettled(record, open) && closing(record, git) === null);
  return open.length < found.length && isLast ? { may_stop: false, next: "run the gate at this commit, and fix what fails" } : step;
}

/** The next step, given what is open. */
function stepFor(record, git, found) {
  const go = (next) => ({ may_stop: false, next });
  const stop = (next) => ({ may_stop: true, next });
  const of = (kind) => found.filter((gap) => gap.kind === kind);
  const names = (list) => [...new Set(list.map((gap) => gap.about))].join(", ");
  const auto = record.bar.by === "auto";
  const correct = () => `correct the record for ${names(of("record"))}: status says what is wrong`;

  if (of("check").length > 0) return go(`check ${names(of("check"))} against the code, and record the evidence`);
  // Reading is free, but nothing is changed before the plan is agreed.
  if (of("plan").length > 0) {
    if (of("record").length > 0) return go(correct());
    return auto ? go("show the plan, put today's date in bar.agreed, and start") : stop("ask the owner to agree the plan");
  }
  const claimed = (gap) => record.findings.some((finding) => finding.id === gap.about && finding.decision === "fix" && text(finding.fixed_in));
  const unfixed = of("fix").filter((gap) => !claimed(gap));
  if (unfixed.length > 0) {
    const chosen = auto && record.findings.some((finding) => finding.decision === "pending" && isImportant(finding) && unfixed.some((gap) => gap.about === finding.id));
    return go(`fix ${names(unfixed)} now${chosen ? ", choosing each fix yourself" : ""}; a fix uses no pass`);
  }
  if (of("fix").length > 0) return go(`correct fixed_in of ${names(of("fix"))}, or fix it now: status says what is wrong with the commit it names`);
  if (of("ask").length > 0) return stop(`ask the owner how to fix ${names(of("ask"))}, all together, with a recommendation`);

  const closed = closing(record, git);
  if (closed !== null) return stop(`report that the owner closed the review on ${closed.on}: ${closed.decision}`);
  const close = (why, more = "") => ({ ...stop(`share the facts and ask the owner how to close the review: ${why}${more}`), ready: true });
  if (found.length === 0) return close("it is healthy");
  // First, because a file that is not committed yet looks like one that is not in scope.
  if (of("tree").length > 0) return go(`commit the changes, once the ${hasLevels(record) ? "check" : "gate"} passes`);
  if (of("record").length > 0) return go(correct());
  if (record.bar.gate.none === true) return stop("report that the project has no gate, and propose one");
  if (!text(record.bar.gate.command)) return auto ? go("put the project's gate command in bar.gate and go on; if the project has none, set bar.gate.none to true") : stop("put the project's gate command in bar.gate and go on; if it has none, propose one to the owner");
  if (of("quick").length > 0) return go("run the check at this commit, and fix what fails; the gate waits until nothing else is open");
  if (of("gate").length > 0) return go("run the gate at this commit, and fix what fails");
  if (record.bar.steps === "phase" && isSettled(record, found)) return close("this phase has settled, and one full read of all phases comes after the last one");
  if (isSettled(record, found)) return stop("report that it is settled");
  const limit = record.bar.max_passes ?? null;
  if (limit === null) return stop("ask the owner for the number of passes");
  const [design] = of("design");
  const redesign = design === undefined ? "" : `; more passes would start with a redesign, so say which one you recommend, and log it in redesigns, with '${design.after}' as after`;
  if (of("unread").length > 0 && found.every((gap) => ["budget", "unread"].includes(gap.kind) || gap.later)) return close(`every step is done and everything found is fixed, but no pass has read the last fixes in ${names(of("unread"))}`);
  if (found.every((gap) => gap.kind === "budget" || gap.later)) return close("nothing is open but the budget, as more passes ran than were agreed");
  if (passesUsed(record) >= limit) return close("everything found is fixed, and the passes are used", redesign);
  const stalled = auto ? undefined : partsOf(record).find((part) => troubled(record, git, part.name) >= STALLED);
  if (stalled !== undefined) return close(`everything found is fixed, but round after round of '${stalled.name}' finds important defects`, redesign);
  if (design !== undefined) {
    const log = `log it in redesigns, with '${design.after}' as after`;
    return auto ? go(`look for the shared cause in '${design.about}', make the redesign you recommend, and ${log}`) : stop(`ask the owner to choose a redesign of '${design.about}', with a recommendation, and ${log}`);
  }
  // One part at a time: first the one that was begun, and the points where slices meet last,
  // because a pass over them does not count before every slice is done.
  const ignored = uncounted(record, git).map((entry) => entry.about);
  const begun = (gap) => record.passes.some((pass) => pass.slice === gap.about && pass.prior !== true && !ignored.includes(pass.id));
  // The full read of a change waits for the other slices, whose fixes it has to see.
  const slices = of("pass").filter((gap) => gap.about !== SEAMS).sort((a, b) => (a.step === "full") - (b.step === "full"));
  const early = slices.filter((gap) => (gap.step === "full") === (slices[0]?.step === "full"));
  const { about, level, step, files } = early.find(begun) ?? slices[0] ?? of("pass")[0];
  if (step !== undefined) return go(`${KINDS[step]} '${about}' at ${level}, and record the pass with kind ${step}; it has to read ${files.join(", ")}`);
  return go(`run a review of '${about}' at ${level}`);
}

/** The slices, and the points where they meet when there is more than one. A change has none: each pass over it follows the callers. */
const partsOf = (record) => [...record.slices, ...(record.slices.length > 1 && !isChange(record) ? [{ name: SEAMS, files: record.seams }] : [])];

/**
 * The owner's answer that closed the review, or null. It holds for the code it was given
 * for: another pass, or a change to a file in the slices, opens the review again.
 */
export function closing(record, repo) {
  const last = (record.closings ?? []).at(-1);
  if (last === undefined || last.decision === "more passes" || last.after !== record.passes.at(-1).id || !repo.known(last.commit)) return null;
  const files = new Set([...repo.files.filter((path) => !isExcluded(record, path)), ...partsOf(record).flatMap((part) => part.files)]);
  return [...files].every((path) => repo.blob(last.commit, path) === repo.blob(repo.head, path)) ? last : null;
}

/** How many rounds at medium or above found important defects since the owner last chose to go on. */
function troubled(record, repo, name) {
  const since = record.passes.findIndex((pass) => pass.id === (record.closings ?? []).at(-1)?.after);
  return progress(record, repo, name).rounds.filter((round) => round.level !== "low" && round.important > 0 && record.passes.findIndex((pass) => pass.id === round.ids.at(-1)) > since).length;
}

/** Passes that proved nothing, each with the reason. Their findings still have to be fixed. */
export const uncounted = (record, repo) => [
  ...record.passes.filter((pass) => pass.prior !== true && !partsOf(record).some((part) => part.name === pass.slice)).map((pass) => ({ about: pass.id, message: isChange(record) ? "a review of a change has no pass over the points where slices meet" : "it is for the points where slices meet, and there is only one slice" })),
  ...partsOf(record).flatMap((part) => progress(record, repo, part.name).uncounted),
];

/** Whether a commit after `since` changed a file and is no recorded fix. */
function strangeIn(record, repo, head) {
  const fixes = new Set(record.findings.filter((finding) => finding.check === "confirmed" && finding.decision === "fix").map((finding) => finding.fixed_in));
  return (path, since) => {
    const same = repo.blob(since, path) === repo.blob(head, path);
    // Where the branch has lost that commit, the commits since do not show what was lost.
    if (!repo.contains(head, since)) return !same;
    // Where it is the same, the commits since still have to be looked at: one may undo a fix.
    if (!same && repo.lostSince?.(head, since, path)) return true;
    const commits = repo.commitsTo(since, path).filter((commit) => repo.contains(head, commit));
    if (same && !commits.some((commit) => fixes.has(commit))) return false;
    return commits.length === 0 || commits.some((commit) => !fixes.has(commit));
  };
}

/** The level that a round's important findings call for next. */
const climbFrom = ({ level, important }) => (important >= REPEAT_FROM || (important === 0 && level !== "low") ? level : CLIMB[Math.min(CLIMB.indexOf(level) + 1, CLIMB.length - 1)]);

/**
 * What the passes over one slice of a change have proved. The steps are counted: two reviews
 * of the change, at most two looks at the fixes, one full read, and one look at its fixes.
 * The first step with no important defect is the last one.
 * Only important defects of the change or of a fix lead to a look at the fixes. A pass that
 * was not the next step proves nothing.
 */
function changeProgress(record, repo, name) {
  const inScope = repo.files.filter((path) => !isExcluded(record, path));
  const files = record.slices.find((slice) => slice.name === name).files.filter((path) => inScope.includes(path));
  const steps = [];
  const ignored = [];
  const confirmed = [];
  const readAt = new Map();
  let looked;
  const isFixed = (finding, commit) => text(finding.fixed_in) && repo.contains(commit, finding.fixed_in);
  const toCheck = (step) => [...new Set(step.found.filter((finding) => isCounted(record, finding) && text(finding.fixed_in) && repo.known(finding.fixed_in)).flatMap((finding) => repo.changedIn(finding.fixed_in)))].filter((path) => inScope.includes(path));
  const placeOf = (id) => record.passes.findIndex((pass) => pass.id === id);
  /** Whether the owner chose more passes since this step began and before the pass at `turn`. It holds for every slice, whichever ran last. */
  const asked = (step, turn) => (record.closings ?? []).some(({ after, decision }) => decision === "more passes" && placeOf(after) >= placeOf(step.ids[0]) && placeOf(after) < turn);
  const expected = (turn) => nextPass(steps, record.bar.steps, { climb: climbFrom, toCheck, more: (step) => step !== undefined && asked(step, turn) });
  /** Whether nothing but a look is left: all steps are done, or every file of the slice is gone and the next step would read them. */
  const isOver = (next) => next === null || (files.length === 0 && next.kind !== "fixes");
  /** Files with a commit, up to `head`, that is no recorded fix and that no pass has read. */
  const strangeAt = (head) => {
    const isStrange = strangeIn(record, repo, head);
    return files.filter((path) => isStrange(path, readAt.get(path) ?? steps.at(-1).commit));
  };
  /** What a look after the last step has to read: such files, and last fixes that no pass has read. */
  const extra = (head) => [...new Set([...strangeAt(head), ...toCheck(steps.at(-1))])];
  /** What a pass over the whole slice reads: its files, and those of other slices that the last important fixes changed. */
  const whole = () => [...new Set([...files, ...(steps.length > 0 ? toCheck(steps.at(-1)) : [])])];
  const needs = (kind, commit, turn) => (kind !== "fixes" ? whole() : isOver(expected(turn)) ? extra(commit) : toCheck(steps.at(-1))).filter((path) => repo.wasInScope(commit, path));
  /** Whether another pass, at this step's commit or later, read a file of another slice. */
  const readByOther = (step, path) => !files.includes(path) && record.passes.some((pass) => pass.prior !== true && pass.read.includes(path) && repo.known(pass.commit) && repo.contains(pass.commit, step.commit));
  const missed = (step) => step.needs.filter((path) => repo.files.includes(path) && !step.read.has(path) && !readByOther(step, path));

  /** Why a pass cannot begin a step; null when it can. */
  function refused(pass, kind, turn) {
    const open = confirmed.filter((finding) => !isFixed(finding, pass.commit));
    if (open.length > 0) return `${open.map((finding) => finding.id).join(", ")} had to be fixed first`;
    const last = steps.at(-1);
    if (last !== undefined && missed(last).length > 0) return `the pass before it had not read ${missed(last).join(", ")}`;
    const next = expected(turn);
    // After the last step, a look at code that no recorded fix explains is still allowed.
    if (last !== undefined && isOver(next) && kind === "fixes" && pass.level === last.level && pass.read.length > 0) return null;
    // One full read more than the steps ask for counts, so that what it finds is not lost.
    if (next === null && kind === "full" && record.bar.steps !== "phase" && !steps.some((step) => step.kind === "full") && CLIMB.indexOf(pass.level) >= CLIMB.indexOf(last.level)) return null;
    if (next === null) return "every step was done";
    // Records from before 0.8.0 began at low.
    if (last === undefined && kind === "review" && next.kind === "review" && pass.level === "low") return null;
    const high = next.asked === true && CLIMB.indexOf(pass.level) > CLIMB.indexOf(next.level);
    return kind === next.kind && (pass.level === next.level || high) ? null : `the next step was ${next.kind} at ${next.level}`;
  }

  for (const [turn, pass] of record.passes.entries()) {
    if (pass.slice !== name || pass.prior === true) continue;
    const found = confirmedIn(record, [pass]);
    const kind = pass.kind ?? "review";
    const last = steps.at(-1);
    if (FULL_HASH.test(pass.commit) && !repo.known(pass.commit)) ignored.push({ about: pass.id, message: "its commit is no longer in this repository" });
    else if (CLIMB.includes(pass.level)) {
      // A second pass at the same commit, or one that reads what the first one missed.
      const joins = last !== undefined && kind === last.kind && pass.level === last.level && (missed(last).length > 0 || (pass.commit === last.commit && expected(turn)?.asked !== true));
      const why = joins ? null : refused(pass, kind, turn);
      if (why !== null) ignored.push({ about: pass.id, message: why });
      else {
        if (!joins) steps.push({ kind, level: pass.level, commit: pass.commit, needs: needs(kind, pass.commit, turn), read: new Set(), found: [], important: 0, ids: [] });
        const step = steps.at(-1);
        step.ids.push(pass.id);
        step.found.push(...found);
        step.important += found.filter((finding) => isCounted(record, finding)).length;
        for (const path of pass.read) {
          step.read.add(path);
          readAt.set(path, pass.commit);
        }
        if (pass.read.length > 0) looked = pass.commit;
      }
    }
    confirmed.push(...found);
  }

  const last = steps.at(-1);
  const open = files.length === 0 && last === undefined ? null : stillOpen();
  const full = steps.some((step) => step.kind === "full");
  const checks = steps.filter((step) => step.kind === "fixes");
  const bad = !full && checks.length >= CHECKS && checks.slice(-CHECKS).every((step) => step.important > 0) && missed(last).length === 0;
  const after = last?.ids.at(-1);
  const design = bad && !(record.redesigns ?? []).some((entry) => last.ids.includes(entry.after)) ? { after, message: `${CHECKS} looks in a row found that a fix was itself bad; ${record.bar.by === "auto" ? "choose a redesign, and log it in choices and redesigns" : "take a redesign to the owner, and log the answer in redesigns"}` } : null;
  /** Whether a later pass over another slice, which holds the file, read it with the fixes in. */
  const readElsewhere = (path) => !files.includes(path) && record.passes.slice(placeOf(after) + 1).some((pass) => pass.prior !== true && pass.read.includes(path) && last.found.every((finding) => !isCounted(record, finding) || isFixed(finding, pass.commit)));
  const unread = open === null && last !== undefined && toCheck(last).some((path) => !readElsewhere(path)) ? `the last step found ${last.important} important defect${last.important === 1 ? "" : "s"}; the fixes are in, but no pass has read them` : null;
  return { confirmed, rounds: [], open, design, unread, uncounted: ignored };

  function stillOpen() {
    if (last !== undefined && missed(last).length > 0) return { step: last.kind, level: last.level, files: missed(last), message: `was not read in full at ${last.level}: ${missed(last).join(", ")}` };
    const next = expected(record.passes.length);
    if (!isOver(next)) return { step: next.kind, level: next.level, files: next.kind === "fixes" ? toCheck(last) : whole(), message: `needs a pass of kind ${next.kind} at ${next.level}` };
    const strange = strangeAt(repo.head);
    if (strange.length > 0) return { step: "fixes", level: last.level, files: extra(repo.head), message: `holds code that no pass has read and no fix explains: ${strange.join(", ")}` };
    const isStrange = strangeIn(record, repo, repo.head);
    const gone = [...readAt.keys()].filter((path) => !repo.files.includes(path) && !isExcluded(record, path) && isStrange(path, looked));
    return gone.length === 0 ? null : { step: "fixes", level: last.level, files: [...extra(repo.head), "what used the deleted files"], message: `no longer holds ${gone.join(", ")}, which no fix explains: look at what used it` };
  }
}

/**
 * What the passes over a part have proved, and so the level it needs next.
 *
 * A round is the passes at one level that together read the whole part. Its important
 * findings decide what follows: three or more repeat the level; one or two go up; none
 * ends the climb, however many minor ones there are. It starts at medium, or at low where
 * the project is still being built. A record from before 0.8.0 may have begun at low; a
 * clean round there still goes up, because low reports few findings. A pass that was not the next step proves nothing, so it costs a pass and spoils
 * nothing. `count` and `head` give the answer as it was after that many passes, at that
 * commit.
 */
function progress(record, repo, name, count = record.passes.length, head = repo.head) {
  if (isChange(record)) return changeProgress(record, repo, name);
  const building = record.bar.stage === "building";
  const start = building ? "low" : START;
  const files = partsOf(record).find((part) => part.name === name).files.filter((path) => repo.files.includes(path) && !isExcluded(record, path));
  const rounds = [];
  const ignored = [];
  const readAt = new Map();
  let looked; // The commit of the last pass that read anything.
  const confirmed = [];

  /**
   * Whether a file that a round could not see took the place of one it had not read. A file
   * that another part read is left out, and so is one that is still there.
   */
  const replaced = (round, path) =>
    round.commits.every((commit) => !repo.wasInScope(commit, path)) &&
    round.commits.some((commit) =>
      repo.commitsTo(commit, path).some((change) =>
        repo.changedIn(change).some((old) => !repo.files.includes(old) && !isExcluded(record, old) && !round.read.has(old) && repo.wasInScope(commit, old) && !record.passes.some((pass) => pass.slice !== name && pass.read.includes(old))),
      ),
    );
  const missed = (round) => files.filter((path) => !round.read.has(path) && (round.commits.some((commit) => repo.wasInScope(commit, path)) || replaced(round, path)));
  const isFixed = (finding, commit) => text(finding.fixed_in) && repo.contains(commit, finding.fixed_in);
  /** The level after a round that read everything, or null when the climb ends with it. */
  function follows({ level, important }) {
    if (files.length === 0) return null; // Nothing is left to climb with.
    if (important < REPEAT_FROM && (building || (important === 0 && level !== "low"))) return null;
    return climbFrom({ level, important });
  }
  /** Why a pass cannot begin a round; null when it can. */
  function refused(pass, round) {
    const open = confirmed.filter((finding) => !isFixed(finding, pass.commit));
    if (open.length > 0) return `${open.map((finding) => finding.id).join(", ")} had to be fixed first`;
    if (name === SEAMS) {
      const at = record.passes.indexOf(pass);
      const waits = record.slices.filter((slice) => {
        const part = progress(record, repo, slice.name, at, pass.commit);
        return part.open !== null || part.confirmed.some((finding) => !isFixed(finding, pass.commit));
      });
      if (waits.length > 0) return `${waits.map((slice) => `'${slice.name}'`).join(", ")} had to be finished first`;
    }
    if (round === undefined) return [start, "low"].includes(pass.level) ? null : `every climb starts at ${start}`;
    if (missed(round).length > 0) return pass.level === round.level ? null : `${round.level} had not read ${missed(round).join(", ")}`;
    const next = follows(round);
    if (next !== null) return pass.level === next ? null : `${next} was the next step after ${round.level}`;
    // The climb had ended. The owner may ask for one more level, or for another look.
    const above = CLIMB[CLIMB.indexOf(round.level) + 1];
    return pass.level === round.level || pass.level === above ? null : `the part had ended its climb at ${round.level}`;
  }

  for (const pass of record.passes.slice(0, count)) {
    if (pass.slice !== name || pass.prior === true) continue;
    const found = confirmedIn(record, [pass]);
    if (FULL_HASH.test(pass.commit) && !repo.known(pass.commit)) ignored.push({ about: pass.id, message: "its commit is no longer in this repository" });
    else {
      const round = rounds.at(-1);
      const whole = missed({ read: new Set(pass.read), commits: [pass.commit] }).length === 0;
      // Another look at the commit that a round began with, or a partial one that adds to it.
      const joins = round !== undefined && pass.level === round.level && ([round.commits[0], round.lookedAt].includes(pass.commit) || (!whole && (missed(round).length > 0 || follows(round) === null)));
      const why = joins || !CLIMB.includes(pass.level) ? null : refused(pass, round);
      if (why !== null) ignored.push({ about: pass.id, message: why });
      else {
        // What a level above the climb finds is not counted, so what it read is not either.
        if (CLIMB.includes(pass.level)) {
          for (const path of pass.read) readAt.set(path, pass.commit);
          if (!joins) rounds.push({ level: pass.level, commits: [], lookedAt: null, read: new Set(), important: 0, ids: [] });
          const current = rounds.at(-1);
          // A round that had read everything stays complete, and a later look at part of it is
          // judged by what that look found: what the round found was fixed before it.
          const later = joins && pass.commit !== current.commits[0] && missed(current).length === 0;
          if (!later) current.commits.push(pass.commit);
          else if (pass.commit !== current.lookedAt) Object.assign(current, { lookedAt: pass.commit, important: 0 });
          if (pass.read.length > 0) looked = pass.commit;
          current.ids.push(pass.id);
          current.important += found.filter(isImportant).length;
          for (const path of pass.read) current.read.add(path);
        }
      }
    }
    confirmed.push(...found);
  }

  const last = rounds.at(-1);
  return { confirmed, rounds, open: stillOpen(), design: inQuestion(), uncounted: ignored };

  /** The pass that is needed next, or null. */
  function stillOpen() {
    if (files.length === 0) return last === undefined ? null : unexplained();
    if (last === undefined) return { level: start, message: `has had no pass at ${start} that counts` };
    const paths = missed(last);
    if (paths.length > 0) return { level: last.level, message: `was not read in full at ${last.level}: ${paths.join(", ")}` };
    const level = follows(last);
    if (level === last.level) return { level, message: `${level} confirmed ${last.important} important finding${last.important === 1 ? "" : "s"}, so it is repeated` };
    if (level !== null) return { level, message: last.important === 0 ? `goes up to ${level}: a clean ${last.level} is not enough` : `goes up to ${level}: ${last.level} confirmed ${last.important} important finding${last.important === 1 ? "" : "s"}` };
    return unexplained();
  }

  /**
   * Once the climb is over, every later commit on the branch that changed the part has to be
   * a recorded fix, or to have been looked at. The commits decide, and not the content alone:
   * code that is the same as what was read may be code that lost a fix. A file that is gone
   * cannot be read, so the last look at the part stands for it.
   */
  function unexplained() {
    const isStrange = strangeIn(record, repo, head);
    const strange = files.filter((path) => isStrange(path, readAt.get(path) ?? last.commits[0]));
    if (strange.length > 0) return { level: last.level, message: `holds code that no pass has read and no fix explains: ${strange.join(", ")}` };
    const gone = [...readAt.keys()].filter((path) => !repo.files.includes(path) && !isExcluded(record, path) && isStrange(path, looked));
    return gone.length === 0 ? null : { level: last.level, message: `no longer holds ${gone.join(", ")}, which no fix explains: look at what used it` };
  }

  /** Repeats in a row at one level, since the last redesign. */
  function inQuestion() {
    if (files.length === 0) return null;
    const redesigned = rounds.findLastIndex((round) => (record.redesigns ?? []).some(({ after }) => round.ids.includes(after)));
    const recent = rounds.slice(redesigned + 1).filter((round) => missed(round).length === 0).slice(-REPEATS);
    if (recent.length < REPEATS || recent.some((round) => round.level !== recent[0].level || follows(round) !== round.level)) return null;
    return {
      after: recent.at(-1).ids.at(-1),
      message: `${REPEATS} rounds in a row at ${recent[0].level} each had to be repeated; ${record.bar.by === "auto" ? "look for the shared cause, take the redesign you recommend, log it in choices and redesigns, and go on" : "take the design to the owner, and log the answer in redesigns"}`,
    };
  }
}

/** Distinct lines worth comparing. A lone bracket proves nothing, unless a file has only such lines. */
function linesOf(source) {
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");
  const long = lines.filter((line) => line.length > 3);
  return new Set(long.length > 0 ? long : lines);
}

/** What each tool returned, with the call that asked for it, from a JSON Lines log. */
function* resultsOf(log) {
  const calls = new Map();
  for (const row of log.split("\n")) {
    let entry;
    try {
      entry = JSON.parse(row);
    } catch {
      continue; // The last row may be half written.
    }
    const content = entry?.message?.content;
    for (const block of Array.isArray(content) ? content : []) {
      if (block?.type === "tool_use") calls.set(block.id, block);
      if (block?.type === "tool_result") yield { call: calls.get(block.tool_use_id) ?? {}, content: block.content };
    }
  }
}

/** Whether a log shows any tool output, without which it proves nothing. */
export const hasOutput = (log) => !resultsOf(log).next().done;

/** Every line that a reviewer's tools returned. `counts` may choose the calls. */
export function linesShown(log, counts = () => true) {
  const shown = new Set();
  const take = (value) => {
    if (typeof value === "string") {
      for (const line of value.split(/\r?\n/)) {
        shown.add(line.trim());
        // Tools print a line number first, then a tab, an arrow, or a colon.
        shown.add(line.replace(/^\s*\d+[\t\u2192:]/, "").trim());
        // A diff puts a plus before a line that was added, and a saved diff may have both.
        const bare = line.replace(/^\s*\d+[\t\u2192:]/, "");
        if (bare.startsWith("+")) shown.add(bare.slice(1).trim());
      }
    } else if (Array.isArray(value)) value.forEach(take);
    else if (value !== null && typeof value === "object") take(value.text ?? null);
  };
  for (const { call, content } of resultsOf(log)) if (counts(call)) take(content);
  return shown;
}

/** Lines that more than one of these files holds. They do not show which file was read. */
export function linesShared(sources) {
  const seen = new Set();
  const shared = new Set();
  for (const source of sources) for (const line of linesOf(source)) (seen.has(line) ? shared : seen).add(line);
  return shared;
}

/**
 * The share of a file's lines that were shown, and whether that is a read. The lines that
 * only this file holds must have been shown as well, or a near-copy would pass for it.
 * Where it holds no such line, only `opened` counts: what opening that very file showed.
 */
export function coverageOf(source, shown, shared = new Set(), opened = () => shown) {
  const lines = [...linesOf(source)];
  const own = lines.filter((line) => !shared.has(line));
  const shareOf = (list, seen) => (list.length === 0 ? 1 : list.filter((line) => seen.has(line)).length / list.length);
  const share = own.length === 0 ? shareOf(lines, opened()) : Math.min(shareOf(lines, shown), shareOf(own, shown));
  const read = share >= READ_SHARE;
  return { share, read, ...(own.length === 0 && !read ? { needs_read_tool: true } : {}) };
}

/** Every finding in full, for the owner to decide on. */
export function report(record) {
  const out = [`# Health review: ${record.subject}`, ""];
  if (record.bar.stage === "building") {
    out.push("This project is still being built. The review looks for weak design early; it does not show that the project is healthy.", "");
    if ((record.unfinished ?? []).length > 0) out.push("Known to be unfinished, and so not counted as defects:", "", ...record.unfinished.map((part) => `- ${part}`), "");
  }
  if (isChange(record)) {
    out.push({ all: "This is the review of a change.", phase: "This is the review of one phase of a change. One full read of all phases comes after the last one.", full: "This is the full read of a change after its last phase." }[record.bar.steps], "");
    if ((record.unfinished ?? []).length > 0) out.push("Left for later phases, and so not counted as defects:", "", ...record.unfinished.map((part) => `- ${part}`), "");
  }
  const choices = record.choices ?? [];
  if (record.bar.by === "auto" || choices.length > 0) {
    out.push(`## Chosen without asking the owner (${choices.length})`, "", record.bar.by !== "auto" ? "The owner let this review run without questions for a time." : `The owner started this review with \`--auto\` and ${(record.bar.max_passes ?? null) === null ? "no agreed number of passes" : `a limit of ${record.bar.max_passes} passes`}.`, "");
    for (const choice of choices) out.push(`- **${choice.about}:** ${choice.chosen} Passed over: ${choice.passed_over}`);
    if (choices.length > 0) out.push("");
  }
  const closings = record.closings ?? [];
  if (closings.length > 0) out.push("## How the owner closed it", "", ...closings.map(({ after, decision, on, words }) => `- After ${after}, on ${on}: ${decision}. "${words}"`), "");
  const counted = (pass) => {
    const found = record.findings.filter((finding) => finding.pass === pass.id && finding.check === "confirmed");
    const important = found.filter(isImportant).length;
    return `${important} important, ${found.length - important} minor`;
  };
  const redesigns = record.redesigns ?? [];
  if (redesigns.length > 0) out.push(`## Redesigns (${redesigns.length})`, "", ...redesigns.map(({ after, chosen }) => `- After ${after}: ${chosen}`), "");
  const settled = (finding) => finding.check === "rejected";
  const sections = [
    ["Important", (finding) => !settled(finding) && !isListed(record, finding) && finding.severity === "important"],
    ["Minor", (finding) => !settled(finding) && !isListed(record, finding) && finding.severity === "minor"],
    ...(isChange(record) ? [["Older, left for separate work", (finding) => !settled(finding) && isListed(record, finding)]] : []),
    ["Rejected after checking", settled],
  ];
  for (const [title, belongs] of sections) {
    const findings = record.findings.filter(belongs);
    out.push(`## ${title} (${findings.length})`, "");
    for (const finding of findings) {
      out.push(`### ${finding.id}. \`${finding.file}${finding.line ? `:${finding.line}` : ""}\``, "", finding.summary, "");
      if (text(finding.failure)) out.push(`- **What goes wrong:** ${finding.failure}`);
      if (isChange(record)) out.push(`- **Rated:** ${finding.severity}${text(finding.origin) ? `. ${{ change: "It came with the change.", fix: "It came with a fix of this review.", older: "It was there before the change." }[finding.origin]}` : ""}`);
      out.push(`- **Check:** ${finding.check}${text(finding.evidence) ? `. ${finding.evidence}` : ""}`);
      if (!settled(finding) && text(finding.decision)) out.push(`- **Decision:** ${finding.decision}${text(finding.reason) ? `. ${finding.reason}` : ""}${isAccepted(finding) ? ` (${finding.accepted_on})` : ""}${text(finding.fixed_in) ? ` (${finding.fixed_in})` : ""}`);
      out.push("");
    }
  }
  const parts = partsOf(record);
  out.push(`## Passes (${passesUsed(record)} of ${record.bar.max_passes ?? "no agreed number"})`, "", "`status` says which of these count towards a level.", "");
  for (const { name, files } of parts) {
    const ran = record.passes.filter((pass) => pass.slice === name && pass.prior !== true);
    const unread = files.filter((path) => !isExcluded(record, path) && !ran.some((pass) => pass.read.includes(path)));
    out.push(`- **${name}:** ${ran.length === 0 ? "no pass" : ran.map((pass) => `${pass.level}${isChange(record) ? ` ${pass.kind ?? "review"}` : ""} (${pass.id}: ${counted(pass)})`).join(", ")}.${unread.length === 0 ? "" : ` No pass has read: ${unread.map((path) => `\`${path}\``).join(", ")}`}`);
  }
  out.push("");
  out.push(`## Excluded (${record.excluded.length})`, "", ...record.excluded.map((entry) => `- \`${entry.path}\`: ${entry.reason}`));
  return `${out.join("\n").trimEnd()}\n`;
}
