// The rules of a health review: what a valid record is, and what is still
// missing before its subject is healthy. No files, no Git: callers pass both in.

export const LEVELS = ["low", "medium", "high", "xhigh", "max", "ultra"];
export const SEAMS = "(seams)";
/** A part goes up one level once a round confirms fewer important findings than this. */
const CLIMB_BELOW = 3;
const SAME_LEVEL_ROUNDS = 3;
const READ_SHARE = 0.95;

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

/** Refuse a record that a typing mistake could make look healthy. */
export function validate(record) {
  if (record?.version !== 1) throw new InputError("the record's version is not 1");
  if (!text(record.subject)) throw new InputError("subject is empty");
  if (typeof record.bar?.gate !== "object" || record.bar.gate === null) throw new InputError("bar.gate is missing");
  const limit = record.bar.max_passes ?? null;
  if (limit !== null && !(Number.isInteger(limit) && limit > 0)) throw new InputError(`bar.max_passes is '${limit}'; use a whole number above 0`);
  oneOf(record.bar.by ?? "owner", ["owner", "auto"], "bar.by");
  oneOf(record.bar.stage ?? "finished", ["finished", "building"], "bar.stage");
  for (const part of listOf(record.unfinished ?? [], "unfinished")) if (!text(part)) throw new InputError("unfinished holds an empty entry");
  for (const choice of objectsOf(record.choices ?? [], "choices")) {
    if (record.bar.by !== "auto") throw new InputError("choices are only for a review started with --auto");
    if (!text(choice.about) || !text(choice.chosen) || !text(choice.passed_over)) throw new InputError("each choice needs about, chosen, and passed_over");
  }
  for (const path of listOf(record.paths, "paths")) if (!text(path)) throw new InputError("paths holds an empty path");
  for (const entry of objectsOf(record.excluded, "excluded")) {
    if (!text(entry.path) || !text(entry.reason)) throw new InputError("each excluded entry needs a path and a reason");
  }
  const names = new Set();
  for (const slice of objectsOf(record.slices, "slices")) {
    if (!text(slice.name) || slice.name === SEAMS || names.has(slice.name)) throw new InputError(`slice name '${slice.name}' is empty, reserved, or used twice`);
    names.add(slice.name);
    oneOf(slice.risk, ["normal", "high"], `the risk of slice '${slice.name}'`);
    for (const path of listOf(slice.files, `the files of slice '${slice.name}'`)) if (!text(path)) throw new InputError(`the files of slice '${slice.name}' hold an empty path`);
  }
  for (const path of listOf(record.seams, "seams")) if (!text(path)) throw new InputError("seams holds an empty path");
  for (const merge of objectsOf(record.merges ?? [], "merges")) {
    oneOf(merge.slice, [...names, SEAMS], "the slice of a merge");
    if (!text(merge.head) || !text(merge.commit)) throw new InputError(`the merge of '${merge.slice}' needs head and commit`);
  }
  const passes = new Set();
  for (const pass of objectsOf(record.passes, "passes")) {
    if (!text(pass.id) || passes.has(pass.id)) throw new InputError(`pass id '${pass.id}' is empty or used twice`);
    passes.add(pass.id);
    oneOf(pass.slice, [...names, SEAMS], `the slice of pass ${pass.id}`);
    oneOf(pass.kind, ["review", "fixes"], `the kind of pass ${pass.id}`);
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
    oneOf(finding.check, ["unchecked", "confirmed", "rejected"], `the check of finding ${finding.id}`);
    oneOf(finding.decision, ["pending", "fix", "accept"], `the decision of finding ${finding.id}`);
  }
  return record;
}

/** Passes run against the budget. One from before the plan was agreed is free. */
export const passesUsed = (record) => record.passes.filter((pass) => pass.prior !== true).length;

/** Whether `path` is the entry itself or inside it. */
export const within = (path, entry) => path === entry || path.startsWith(entry.endsWith("/") ? entry : `${entry}/`);

const isExcluded = (record, path) => record.excluded.some((entry) => (entry.path.endsWith("/") ? path.startsWith(entry.path) : path === entry.path));

/** The level a part must climb to. The points where slices meet climb as well. */
const topOf = (part) => (part.risk === "high" ? "xhigh" : "high");
const atLeast = (level, wanted) => LEVELS.indexOf(level) >= LEVELS.indexOf(wanted);
const confirmedIn = (record, passes) => record.findings.filter((finding) => finding.check === "confirmed" && finding.decision !== "accept" && passes.some((pass) => pass.id === finding.pass));
const importantIn = (record, passes) => confirmedIn(record, passes).filter((finding) => finding.severity === "important");

/**
 * What still stands between the subject and its bar, as a list of
 * `{ about, message, later }`. Empty means healthy. `later` marks what waits until a
 * project that is still being built is finished; see `isSettled`.
 *
 * `repo` answers: `head`, `clean`, `files` in scope, `blob(commit, path)`,
 * `known(commit)`, whether it is the full hash of a commit that exists,
 * `contains(commit, older)`, whether a commit has another in its history, and
 * `commitsTo(since, path)`, the commits after `since` that changed a file.
 */
export function gaps(record, git) {
  // A squash merge replaces a part's commits with one new commit. Whatever has the
  // new commit has everything that the merged branch had.
  const merges = record.merges ?? [];
  const contains = (commit, older) => git.contains(commit, older) || merges.some((merge) => git.contains(commit, merge.commit) && git.contains(merge.head, older));
  const repo = { ...git, contains };
  const found = [];
  const building = record.bar.stage === "building";
  const add = (about, message, later = false) => found.push({ about, message, later: building && later });

  if (building) add("stage", "the project is still being built, so it can be settled but not healthy", true);

  if (!text(record.bar.agreed)) add("bar", record.bar.by === "auto" ? "the plan has not been shown and started" : "the owner has not agreed the plan");
  if (!text(record.bar.gate.command)) add("gate", "no gate command is recorded");
  else if (record.bar.gate.passed_at !== repo.head) add("gate", `'${record.bar.gate.command}' has not passed at the current commit`);
  if (!repo.clean) add("tree", "there are uncommitted changes, which no pass has seen");

  const inScope = repo.files.filter((path) => !isExcluded(record, path));
  if (inScope.length === 0) add("scope", "no file is in scope");
  for (const path of inScope) {
    const owners = record.slices.filter((slice) => slice.files.includes(path));
    if (owners.length === 0) add(path, "is in no slice and is not excluded");
    if (owners.length > 1) add(path, `is in ${owners.length} slices: ${owners.map((slice) => slice.name).join(", ")}`);
  }

  // A name such as HEAD moves with the branch, so it would always look up to date.
  const vague = (about, commit) => {
    if (repo.known(commit)) return false;
    add(about, `names the commit '${commit}', which is not the full hash of a commit in this repository`);
    return true;
  };
  for (const pass of record.passes) vague(pass.id, pass.commit);
  for (const merge of merges) for (const commit of [merge.head, merge.commit]) vague(merge.slice, commit);

  for (const finding of record.findings) {
    if (finding.check === "unchecked") add(finding.id, "has not been checked against the code");
    else if (!text(finding.evidence)) add(finding.id, `is ${finding.check} with no evidence`);
    if (finding.check !== "confirmed") continue;
    if (finding.decision === "pending") {
      add(finding.id, finding.severity === "minor" ? "is minor, so choose the fix yourself; never put it to the owner" : "waits for the owner's answer");
    }
    if (finding.decision === "accept" && !text(finding.reason)) add(finding.id, "is left unfixed without the owner's own words");
    if (finding.decision === "fix") {
      const seen = record.passes.find((pass) => pass.id === finding.pass).commit;
      if (!text(finding.fixed_in)) add(finding.id, "is to be fixed and is not");
      else if (vague(finding.id, finding.fixed_in)) continue;
      else if (!repo.contains(repo.head, finding.fixed_in)) add(finding.id, `is fixed in ${finding.fixed_in}, which this branch does not contain`);
      else if (repo.contains(seen, finding.fixed_in)) add(finding.id, `names ${finding.fixed_in} as its fix, but the pass that found it already had that commit`);
    }
  }

  const parts = [...record.slices];
  if (record.slices.length > 1) {
    parts.push({ name: SEAMS, risk: "normal", files: record.seams });
    if (record.seams.length === 0) add(SEAMS, "no files are named for the points where slices meet");
  }
  for (const part of parts) {
    const files = part.files.filter((path) => inScope.includes(path));
    const unknown = part.files.filter((path) => !inScope.includes(path));
    if (unknown.length > 0 && inScope.length > 0) add(part.name, `names files that are not in scope: ${unknown.join(", ")}`);
    for (const { message, later } of climb(record, repo, part, files)) add(part.name, message, later);
  }

  // A changeset has one pull request already, and every part's fixes go into it.
  if (record.base === null) for (const { about, message } of stacked(record, repo, parts)) add(about, message);

  // Last, because a spent budget matters only while something else is open.
  const limit = record.bar.max_passes ?? null;
  const used = passesUsed(record);
  if (limit === null) add("budget", "no pass budget is agreed");
  else if (used > limit) add("budget", `${used} passes were run and the owner agreed ${limit}`);
  else if (used === limit && found.some((gap) => !gap.later)) add("budget", `all ${limit} passes are used; stop and take what is open to the owner`);
  return found;
}

/**
 * Whether a project that is still being built has gone as far as it should for now:
 * the last round of each part confirmed few important findings, and all are fixed.
 */
export const isSettled = (record, found) => record.bar.stage === "building" && found.every((gap) => gap.later);

/** Parts that began before an earlier part was finished and its fixes were merged. */
function stacked(record, repo, parts) {
  const started = parts
    .map((part) => ({ ...part, first: record.passes.findIndex((pass) => pass.slice === part.name && pass.prior !== true) }))
    .filter((part) => part.first >= 0)
    .sort((a, b) => a.first - b.first);
  return started.flatMap((part, index) => {
    const commit = record.passes[part.first].commit;
    return started.slice(0, index).flatMap((earlier) => {
      const before = record.passes.filter((pass, at) => pass.slice === earlier.name && at < part.first);
      const passes = before.filter((pass) => pass.prior !== true);
      const enough = record.bar.stage === "building" ? "low" : topOf(earlier);
      const unread = earlier.files.filter((path) => repo.blob(passes.at(-1).commit, path) !== null && !passes.some((pass) => atLeast(pass.level, enough) && pass.read.includes(path)));
      if (unread.length > 0) return [{ about: part.name, message: `began before '${earlier.name}' had finished its climb; finish one part before the next` }];
      const landed = (record.merges ?? []).some((merge) => merge.slice === earlier.name && repo.contains(commit, merge.commit));
      if (landed || confirmedIn(record, before).length === 0) return [];
      return [{ about: part.name, message: `began before the fixes of '${earlier.name}' were merged; each part has its own pull request, and none is stacked` }];
    });
  });
}

/**
 * Passes at one level that together read the part once. A pass belongs to the round
 * before it when it only makes up for files that one missed, or when it read the same
 * commit, because nothing was fixed in between. So a round split in two does not look
 * like diminishing findings. One that read nothing makes up for nothing.
 */
function roundsOf(passes) {
  const rounds = [];
  for (const pass of passes) {
    const last = rounds.at(-1);
    if (last !== undefined && last.level === pass.level && (last.passes.at(-1).commit === pass.commit || (pass.read.length > 0 && !pass.read.some((path) => last.read.has(path))))) {
      last.passes.push(pass);
      for (const path of pass.read) last.read.add(path);
    } else rounds.push({ level: pass.level, passes: [pass], read: new Set(pass.read) });
  }
  return rounds;
}

/**
 * Where a part breaks the climb. It starts at low, runs every level in order,
 * reads every file at each one, fixes everything a round confirmed before the
 * next, and goes up only once the findings diminish.
 */
function climb(record, repo, part, files) {
  const found = [];
  const out = { push: (message, later = false) => found.push({ message, later }) };
  const top = topOf(part);
  const passes = record.passes.filter((pass) => pass.slice === part.name && pass.prior !== true);
  const reviews = passes.filter((pass) => pass.kind === "review");
  const rounds = roundsOf(reviews);
  const complete = (round) => files.every((path) => round.read.has(path) || repo.blob(round.passes.at(-1).commit, path) === null);
  // A repeat that did not read everything adds to the round before it, and does not replace it.
  const importantAt = (index) => {
    let from = index;
    while (from > 0 && rounds[from - 1].level === rounds[index].level && !complete(rounds[from])) from -= 1;
    return importantIn(record, rounds.slice(from, index + 1).flatMap((round) => round.passes)).length;
  };

  rounds.forEach((round, index) => {
    const id = round.passes[0].id;
    const step = LEVELS.indexOf(round.level);
    if (index === 0) {
      if (step > 0) out.push(`pass ${id} starts at ${round.level}; every climb starts at low`);
      return;
    }
    const before = rounds[index - 1];
    const rise = step - LEVELS.indexOf(before.level);
    if (rise > 1) out.push(`pass ${id} jumps from ${before.level} to ${round.level}; no level is skipped`);
    const important = importantAt(index - 1);
    if (rise > 0 && important >= CLIMB_BELOW) out.push(`pass ${id} went up to ${round.level} although ${before.level} confirmed ${important} important findings; repeat ${before.level} first`);
    const late = confirmedIn(record, passes.slice(0, passes.indexOf(round.passes[0]))).filter((finding) => !text(finding.fixed_in) || !repo.contains(round.passes[0].commit, finding.fixed_in));
    if (late.length > 0) out.push(`pass ${id} ran before these were fixed: ${late.map((finding) => finding.id).join(", ")}`);
  });

  for (const level of LEVELS.slice(0, LEVELS.indexOf(top) + 1)) {
    const at = reviews.filter((pass) => pass.level === level);
    // A file that a later fix created did not exist to be read at the lower levels.
    const missed = files.filter((path) => !at.some((pass) => pass.read.includes(path)) && (level === top || at.length === 0 || at.some((pass) => repo.blob(pass.commit, path) !== null)));
    if (missed.length > 0) out.push(at.length === 0 ? `has had no pass at ${level}` : `was not read in full at ${level}: ${missed.join(", ")}`, at.length === 0 && level !== "low");
  }

  const final = passes.filter((pass) => atLeast(pass.level, top));
  if (final.length > 0) {
    const changed = files.filter((path) => !final.some((pass) => pass.read.includes(path) && repo.blob(pass.commit, path) === repo.blob(repo.head, path)));
    if (changed.length > 0) out.push(`has changed since its last pass at ${top}: ${changed.join(", ")}`, true);
    // A fix can be outside the part's files, so its own look is asked for, whichever pass found
    // the defect: a pass of kind `fixes`, or a later round that read everything.
    const unseen = confirmedIn(record, record.passes.filter((pass) => pass.slice === part.name)).filter((finding) => text(finding.fixed_in)).filter((finding) => {
      const foundAt = record.passes.findIndex((pass) => pass.id === finding.pass);
      return !final.some((pass) => {
        const round = rounds.find((entry) => entry.passes.includes(pass));
        const looked = round === undefined ? pass.read.length > 0 : complete(round) && !round.passes.some((entry) => entry.id === finding.pass);
        return looked && record.passes.indexOf(pass) > foundAt && repo.contains(pass.commit, finding.fixed_in);
      });
    });
    if (unseen.length > 0) out.push(`no pass at ${top} has looked at the fix of: ${unseen.map((finding) => finding.id).join(", ")}`, true);
  }
  if (record.bar.stage === "building" && rounds.length > 0) {
    const last = rounds.at(-1);
    const important = importantAt(rounds.length - 1);
    // Only the fixes may differ from what was read. The higher levels wait, so nothing else would see it.
    const explained = new Set([...record.findings.map((finding) => finding.fixed_in), ...(record.merges ?? []).map((merge) => merge.commit)]);
    const unread = files.filter((path) => {
      const since = (passes.findLast((pass) => pass.read.includes(path)) ?? passes.at(-1)).commit;
      if (repo.blob(since, path) === repo.blob(repo.head, path)) return false;
      const commits = repo.commitsTo(since, path);
      return commits.length === 0 || commits.some((commit) => !explained.has(commit));
    });
    if (unread.length > 0) out.push(`holds code that no pass has read and no fix explains: ${unread.join(", ")}`);
    if (important >= CLIMB_BELOW) out.push(`its last round, at ${last.level}, confirmed ${important} important findings; look for a shared cause, then repeat ${last.level}`);
  }
  // At the top level a look at the fixes is a round too: patch after patch shows there.
  const looks = passes.filter((pass) => pass.kind === "fixes").map((pass) => ({ level: pass.level, passes: [pass] }));
  const recent = [...rounds, ...looks].sort((a, b) => passes.indexOf(a.passes[0]) - passes.indexOf(b.passes[0])).slice(-SAME_LEVEL_ROUNDS);
  if (recent.length === SAME_LEVEL_ROUNDS && recent.every((round) => round.level === recent[0].level && importantIn(record, round.passes).length > 0)) {
    out.push(`${SAME_LEVEL_ROUNDS} rounds in a row at ${recent[0].level} each confirmed an important finding; take the design to the owner`, true);
  }
  return found;
}

/** Distinct lines worth comparing. A lone bracket proves nothing, unless a file has only such lines. */
function linesOf(source) {
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");
  const long = lines.filter((line) => line.length > 3);
  return new Set(long.length > 0 ? long : lines);
}

/** Every line that a reviewer's tools returned, from its JSON Lines log. */
export function linesShown(log) {
  const shown = new Set();
  let results = 0;
  const take = (value) => {
    if (typeof value === "string") {
      for (const line of value.split(/\r?\n/)) {
        shown.add(line.trim());
        // Tools print a line number first, then a tab, an arrow, or a colon.
        shown.add(line.replace(/^\s*\d+[\t\u2192:]/, "").trim());
      }
    } else if (Array.isArray(value)) value.forEach(take);
    else if (value !== null && typeof value === "object") take(value.text ?? null);
  };
  for (const row of log.split("\n")) {
    let entry;
    try {
      entry = JSON.parse(row);
    } catch {
      continue; // The last row may be half written.
    }
    const content = entry?.message?.content;
    for (const block of Array.isArray(content) ? content : []) {
      if (block?.type !== "tool_result") continue;
      results += 1;
      take(block.content);
    }
  }
  if (results === 0) throw new InputError("the log holds no tool output; check that it is the log of the review pass");
  return shown;
}

/** The share of a file's lines that were shown, and whether that is a read. */
export function coverageOf(source, shown) {
  const lines = [...linesOf(source)];
  const share = lines.length === 0 ? 1 : lines.filter((line) => shown.has(line)).length / lines.length;
  return { share, read: share >= READ_SHARE };
}

/** Every finding in full, for the owner to decide on. */
export function report(record) {
  const out = [`# Health review: ${record.subject}`, ""];
  if (record.bar.stage === "building") {
    out.push("This project is still being built. The review looks for weak design early; it does not show that the project is healthy.", "");
    if ((record.unfinished ?? []).length > 0) out.push("Known to be unfinished, and so not counted as defects:", "", ...record.unfinished.map((part) => `- ${part}`), "");
  }
  if (record.bar.by === "auto") {
    const choices = record.choices ?? [];
    out.push(`## Chosen without asking the owner (${choices.length})`, "", `The owner started this review with \`--auto\` and a limit of ${record.bar.max_passes} passes.`, "");
    for (const choice of choices) out.push(`- **${choice.about}:** ${choice.chosen} Passed over: ${choice.passed_over}`);
    if (choices.length > 0) out.push("");
  }
  const settled = (finding) => finding.check === "rejected";
  const sections = [
    ["Important", (finding) => !settled(finding) && finding.severity === "important"],
    ["Minor", (finding) => !settled(finding) && finding.severity === "minor"],
    ["Rejected after checking", settled],
  ];
  for (const [title, belongs] of sections) {
    const findings = record.findings.filter(belongs);
    out.push(`## ${title} (${findings.length})`, "");
    for (const finding of findings) {
      out.push(`### ${finding.id}. \`${finding.file}${finding.line ? `:${finding.line}` : ""}\``, "", finding.summary, "");
      if (text(finding.failure)) out.push(`- **What goes wrong:** ${finding.failure}`);
      out.push(`- **Check:** ${finding.check}${text(finding.evidence) ? `. ${finding.evidence}` : ""}`);
      if (!settled(finding)) out.push(`- **Decision:** ${finding.decision}${text(finding.reason) ? `. ${finding.reason}` : ""}${text(finding.fixed_in) ? ` (${finding.fixed_in})` : ""}`);
      out.push("");
    }
  }
  out.push(`## Excluded (${record.excluded.length})`, "", ...record.excluded.map((entry) => `- \`${entry.path}\`: ${entry.reason}`));
  return `${out.join("\n").trimEnd()}\n`;
}
