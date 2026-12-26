// The rules of a health review: what a valid record is, and what is still
// missing before its subject is healthy. No files, no Git: callers pass both in.

export const LEVELS = ["low", "medium", "high", "xhigh", "max", "ultra"];
export const SEAMS = "(seams)";
/** A part goes up one level once a round confirms fewer important findings than this. */
const CLIMB_BELOW = 3;
const SAME_LEVEL_ROUNDS = 3;
const READ_SHARE = 0.95;
const FULL_HASH = /^[0-9a-f]{40,64}$/;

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
    if (!text(choice.about) || !text(choice.chosen) || !text(choice.passed_over)) throw new InputError("each choice needs about, chosen, and passed_over");
  }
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
const isImportant = (finding) => finding.severity === "important";

/**
 * What still stands between the subject and its bar, as a list of
 * `{ kind, about, message, later }`. Empty means healthy. `later` marks what waits until
 * a project that is still being built is finished; see `isSettled`.
 *
 * `kind` says what settles it, and `nextStep` goes by nothing else, so that the two
 * cannot disagree: `check`, `fix`, or `ask` for a finding; `tree`, `record`, `plan`,
 * `gate`, `budget`, or `stage`; `design` for a redesign; `pass` for a pass; `merge` for a
 * merge; and `past` for a step that was wrong when it was taken, which nothing settles.
 *
 * `repo` answers: `head`, `clean`, `files` in scope, `blob(commit, path)`,
 * `wasInScope(commit, path)`, whether a file was there to review at a commit,
 * `known(commit)`, whether it is the full hash of a commit that exists,
 * `contains(commit, older)`, whether a commit has another in its history,
 * `changedIn(commit)`, the files that a commit changed, and
 * `commitsTo(since, path, until)`, the commits after `since` that changed a file, up to
 * `until` or, without it, `head`.
 */
export function gaps(record, git) {
  // A squash merge replaces a part's commits with one new commit. Whatever has the
  // new commit has everything that the merged branch had.
  const merges = record.merges ?? [];
  const contains = (commit, older) => git.contains(commit, older) || merges.some((merge) => git.contains(commit, merge.commit) && git.contains(merge.head, older));
  const repo = { ...git, contains };
  const found = [];
  const building = record.bar.stage === "building";
  const add = (kind, about, message, later = false) => found.push({ kind, about, message, later: building && later });

  if (building) add("stage", "stage", "the project is still being built, so it can be settled but not healthy", true);

  if (!text(record.bar.agreed)) add("plan", "bar", record.bar.by === "auto" ? "the plan has not been shown and started" : "the owner has not agreed the plan");
  if (!text(record.bar.gate.command)) add("gate", "gate", "no gate command is recorded");
  else if (record.bar.gate.passed_at !== repo.head) add("gate", "gate", `'${record.bar.gate.command}' has not passed at the current commit`);
  if (!repo.clean) add("tree", "tree", "there are uncommitted changes, which no pass has seen");

  const inScope = repo.files.filter((path) => !isExcluded(record, path));
  if (inScope.length === 0) add("record", "scope", "no file is in scope");
  for (const path of inScope) {
    const owners = record.slices.filter((slice) => slice.files.includes(path));
    if (owners.length === 0) add("record", path, "is in no slice and is not excluded");
    if (owners.length > 1) add("record", path, `is in ${owners.length} slices: ${owners.map((slice) => slice.name).join(", ")}`);
  }

  // A name such as HEAD moves with the branch, so it would always look up to date.
  const vague = (kind, about, commit, hint = "") => {
    if (repo.known(commit)) return false;
    add(kind, about, `names the commit '${commit}', which is not the full hash of a commit in this repository${hint}`);
    return true;
  };
  // A short hash or a name can be corrected. A full one that Git no longer has cannot.
  const wrong = (commit) => (FULL_HASH.test(commit) ? "past" : "record");
  // A pass from before the plan proves nothing, so nothing is lost with its commit.
  for (const pass of record.passes) if (pass.prior !== true || !FULL_HASH.test(pass.commit)) vague(wrong(pass.commit), pass.id, pass.commit);
  for (const merge of merges) {
    vague(wrong(merge.head), merge.slice, merge.head);
    // The default branch keeps this one, so a commit that is missing has not been fetched.
    vague("record", merge.slice, merge.commit, "; fetch it, or correct it");
  }

  for (const finding of record.findings) {
    if (finding.check === "unchecked") add("check", finding.id, "has not been checked against the code");
    else if (!text(finding.evidence)) add("check", finding.id, `is ${finding.check} with no evidence`);
    if (finding.check !== "confirmed") continue;
    if (finding.decision === "pending") {
      const mine = !isImportant(finding) || record.bar.by === "auto";
      add(mine ? "fix" : "ask", finding.id, !isImportant(finding) ? "is minor, so choose the fix yourself; never put it to the owner" : record.bar.by === "auto" ? "is not fixed; choose the fix yourself, and log it in choices" : "waits for the owner's answer");
    }
    if (finding.decision === "accept" && !text(finding.reason)) add("fix", finding.id, "is left unfixed without the owner's own words");
    if (finding.decision === "fix") {
      const seen = record.passes.find((pass) => pass.id === finding.pass).commit;
      if (!text(finding.fixed_in)) add("fix", finding.id, "is to be fixed and is not");
      else if (vague("fix", finding.id, finding.fixed_in)) continue;
      else if (!repo.contains(repo.head, finding.fixed_in)) add("fix", finding.id, `is fixed in ${finding.fixed_in}, which this branch does not contain`);
      else if (repo.contains(seen, finding.fixed_in)) add("fix", finding.id, `names ${finding.fixed_in} as its fix, but the pass that found it already had that commit`);
      else if (repo.changedIn(finding.fixed_in).length === 0) add("fix", finding.id, `names ${finding.fixed_in} as its fix, which changed no file`);
    }
  }

  const parts = [...record.slices];
  if (record.slices.length > 1) {
    parts.push({ name: SEAMS, risk: "normal", files: record.seams });
    if (record.seams.length === 0) add("record", SEAMS, "no files are named for the points where slices meet");
  }
  for (const pass of record.passes) if (!parts.some((part) => part.name === pass.slice)) add("past", pass.id, "is for the points where slices meet, and there is only one slice");
  for (const part of parts) {
    const unknown = part.files.filter((path) => !inScope.includes(path));
    if (unknown.length > 0 && inScope.length > 0) add("record", part.name, `names files that are not in scope: ${unknown.join(", ")}`);
  }
  const known = parts.map((part) => ({ ...part, files: part.files.filter((path) => inScope.includes(path)) }));
  for (const gap of replay(record, repo, known)) found.push({ ...gap, later: building && gap.later });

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
 * the last round of each part confirmed few important findings, and all are fixed.
 */
export const isSettled = (record, found) => record.bar.stage === "building" && found.every((gap) => gap.later);

/**
 * The one thing to do now, and whether the review may stop here. It may not while a
 * finding is unchecked or a confirmed defect is unfixed: a fix uses no pass, so a spent
 * budget is no reason to leave one. Only a question for the owner waits, and never in a
 * review started with `--auto`. Everything here is read from `gaps`, by its kind.
 */
export function nextStep(record, git) {
  const found = gaps(record, git);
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
  // A merge that the record has wrong makes the fixes it brought look wrong too.
  if (of("fix").length > 0 && of("record").length > 0 && of("tree").length === 0) return go(correct());
  if (of("fix").length > 0) return go(`correct fixed_in of ${names(of("fix"))}, add the merge that replaced it to merges, or fix it now: status says what is wrong with the commit it names`);
  if (of("ask").length > 0) return stop(`ask the owner how to fix ${names(of("ask"))}, all together, with a recommendation`);

  if (found.length === 0) return stop("report that it is healthy");
  // First, because a file that is not committed yet looks like one that is not in scope.
  if (of("tree").length > 0) return go("commit the changes, once the gate passes");
  if (of("record").length > 0) return go(correct());
  if (!text(record.bar.gate.command)) return auto ? go("put the project's gate command in bar.gate and go on; only a project that has none ends here") : stop("put the project's gate command in bar.gate and go on; if it has none, propose one to the owner");
  if (of("gate").length > 0) return go("run the gate at this commit, and fix what fails");
  if (isSettled(record, found)) return stop("report that it is settled");
  const limit = record.bar.max_passes ?? null;
  if (limit === null) return stop("ask the owner for the number of passes");
  if (found.every((gap) => gap.kind === "budget" || gap.later)) return stop("report that nothing is open but the budget: more passes ran than were agreed, and only the owner can raise the number");
  if (passesUsed(record) >= limit) return stop("report that everything found is fixed, that the passes are used, and that the review is not finished: name the levels and fixes that no pass has looked at");
  const [design] = of("design");
  if (design !== undefined) {
    const log = `log it in redesigns, with '${design.after}' as after`;
    return auto ? go(`look for the shared cause in '${design.about}', make the redesign you recommend, and ${log}`) : stop(`ask the owner to choose a redesign of '${design.about}', with a recommendation, and ${log}`);
  }
  const pass = nextPass(record, git, found);
  if (pass !== null) return pass;
  const never = `report that this record cannot ${record.bar.stage === "building" ? "be settled" : "become healthy"}`;
  if (of("merge").length > 0) return stop(`add the earlier part's merge to merges, if it was made before ${names(of("merge"))} began; if it was not, ${never}, and that it takes a new one`);
  return stop(`${never}, because what status lists for ${names(found.filter((gap) => gap.kind !== "stage" && !gap.later))} cannot be made up, and that it takes a new one`);
}

/**
 * Try each pass that could come next against the rules, so that they are written only
 * once. The next pass is one that no rule refuses and that settles something.
 */
function nextPass(record, git, found) {
  const inScope = git.files.filter((path) => !isExcluded(record, path));
  const parts = [...record.slices, ...(record.slices.length > 1 ? [{ name: SEAMS, risk: "normal", files: record.seams }] : [])];
  const openFor = (part, list) => list.filter((gap) => gap.kind === "pass" && gap.about === part.name && !gap.later);
  const open = parts.filter((part) => openFor(part, found).length > 0);
  const begun = (part) => record.passes.some((pass) => pass.slice === part.name && pass.prior !== true);
  let merge = null;
  for (const part of [...open.filter(begun), ...open.filter((part) => !begun(part))]) {
    const files = part.files.filter((path) => inScope.includes(path));
    // A look at the fixes reads what they changed, inside the part or not.
    const passes = record.passes.filter((pass) => pass.slice === part.name);
    const changed = confirmedIn(record, passes).flatMap((finding) => git.changedIn(finding.fixed_in));
    const climb = record.bar.stage === "building" ? ["low"] : LEVELS.slice(0, LEVELS.indexOf(topOf(part)) + 1).reverse();
    // The last round may be above those, where the owner started it, and still be open.
    const current = passes.findLast((pass) => pass.kind === "review" && pass.prior !== true)?.level;
    const levels = [...new Set([...climb, ...(current === undefined ? [] : [current])])];
    const tries = [{ kind: "fixes", level: topOf(part), read: [...new Set([...files, ...changed])] }, ...levels.map((level) => ({ kind: "review", level, read: files }))];
    for (const { kind, level, read } of tries) {
      const trial = { id: "(next)", slice: part.name, kind, level, commit: git.head, read };
      const after = gaps({ ...record, passes: [...record.passes, trial] }, git);
      const refusals = after.filter((gap) => gap.pass === trial);
      const left = openFor(part, after);
      const settles = openFor(part, found).some((gap) => !left.some((other) => other.label === gap.label && other.items.length >= gap.items.length));
      if (refusals.length === 0 && settles) return { may_stop: false, next: `run a ${kind === "fixes" ? "look at the fixes" : "review"} of '${part.name}' at ${level}` };
      if (refusals.length > 0 && refusals.every((gap) => gap.kind === "merge")) merge ??= { next: part.name, ...refusals[0].waits };
    }
  }
  return merge === null ? null : { may_stop: true, next: `ask the owner for the pull request with the fixes of '${merge.name}' to be merged (${merge.fixes.map((finding) => finding.id).join(", ")}), or, if it was merged already, add that merge to merges for '${merge.name}'; '${merge.next}' begins after that` };
}

/**
 * Go through the passes once, in the order they ran. `refused` and `turn` know the allowed
 * next steps, and any other pass is reported, so that no mistake has to be foreseen. A
 * part starts at low, runs every level in order, reads every file at each one, fixes
 * everything a round confirmed before the next, and goes up only once the findings
 * diminish. What a pass made up for too late stays reported, because each rule is held to
 * what was known when the pass ran.
 *
 * A round is the passes at one level that together read the part once. A pass joins the
 * round before it when it only makes up for files that one missed, or when it read the
 * commit that round began with, because nothing was fixed in between. A file that a fix created or moved
 * was not there to be missed, so reading it begins a new round.
 */
function replay(record, repo, parts) {
  const building = record.bar.stage === "building";
  const states = new Map(parts.map((part) => [part.name, { ...part, top: topOf(part), round: null, levels: new Map(), steps: [], reads: new Map(), confirmed: [], owed: [], ahead: new Set(), start: null, last: null, out: [] }]));
  for (const pass of record.passes) {
    const state = states.get(pass.slice);
    if (state === undefined) continue; // Reported by the caller.
    const found = confirmedIn(record, [pass]);
    if (pass.prior !== true) {
      turn(state, pass);
      state.start ??= pass;
      step(state, pass, found.filter(isImportant).length);
      state.confirmed.push(...found);
    }
    state.owed.push(...found);
  }
  return [...states.values()].flatMap((state) => {
    finish(state);
    return state.out.map((gap) => ({ about: state.name, ...gap }));
  });

  /** `more` holds `later`, the `pass` that a rule refused, or the `items` still open, such as files. */
  function push(state, kind, label, { items = [], later = false, ...more } = {}) {
    const message = items.length === 0 ? label : `${label}: ${items.join(", ")}`;
    if (!state.out.some((gap) => gap.message === message)) state.out.push({ kind, label, message, items, later, ...more });
  }
  function complete(state, round) {
    return state.files.every((path) => round.read.has(path) || !repo.wasInScope(round.commit, path));
  }
  /** Important findings since the part was last read in full: a partial repeat replaces nothing. */
  function weight(state) {
    return state.round.important + (complete(state, state.round) ? 0 : state.round.carried);
  }
  /** Files no round at a level read, though they were in scope. One that a later fix created or brought in was not. */
  function unread(state, level) {
    const { read, commits } = state.levels.get(level);
    return state.files.filter((path) => !read.has(path) && commits.some((commit) => repo.wasInScope(commit, path)));
  }

  function reachedTop(state) {
    return state.steps.some((entry) => atLeast(entry.level, state.top));
  }

  /** Whether a part has gone as far as it must before another may begin. */
  function isFinished(state, commit) {
    // A fix may have deleted or moved every file, and then no level is left to run.
    if (state.files.length === 0) return state.confirmed.every((finding) => isFixed(finding, commit)) && (!reachedTop(state) || state.owed.length === 0);
    const goal = building ? "low" : state.top;
    if (!state.levels.has(goal) || unread(state, goal).length > 0) return false;
    if (!building) return state.owed.length === 0;
    return weight(state) < CLIMB_BELOW && state.confirmed.every((finding) => isFixed(finding, commit));
  }
  function isFixed(finding, commit) {
    return text(finding.fixed_in) && repo.contains(commit, finding.fixed_in);
  }

  /** Parts are taken one at a time, the points where slices meet last. A finished part may be looked at again. */
  function turn(state, pass) {
    if (isFinished(state, pass.commit)) return;
    const begins = state.last === null;
    for (const other of states.values()) {
      const earlier = other.last !== null && (begins || record.passes.indexOf(other.start) < record.passes.indexOf(state.start));
      const waited = state.name === SEAMS && other.files.length > 0;
      if (other === state || !(earlier || waited)) continue;
      if (!isFinished(other, pass.commit)) {
        if (!state.ahead.has(other)) push(state, "past", `pass ${pass.id} ran before '${other.name}' had finished its climb; finish one part before the next`, { pass });
        state.ahead.add(other);
      } else if (begins && record.base === null) {
        // A changeset has one pull request already, and every part's fixes go into it.
        const merges = (record.merges ?? []).filter((merge) => merge.slice === other.name && repo.contains(pass.commit, merge.commit));
        const fixes = confirmedIn(record, record.passes.slice(0, record.passes.indexOf(pass)).filter((entry) => entry.slice === other.name));
        if (!fixes.every((finding) => merges.some((merge) => isFixed(finding, merge.head)))) push(state, "merge", `began before the fixes of '${other.name}' were merged; each part has its own pull request, and none is stacked`, { pass, waits: { name: other.name, fixes: fixes.filter((finding) => !merges.some((merge) => isFixed(finding, merge.head))) } });
      }
    }
  }

  /** Why a pass that opens a new round, or a new look at the fixes, is not an allowed next step; null when it is. */
  function refused(state, { kind, level }) {
    const { round, top } = state;
    if (kind === "fixes") return round !== null && atLeast(round.level, top) && atLeast(level, top) ? null : `it comes only after ${top}, and at that level`;
    if (round === null) return level === "low" ? null : "every climb starts at low";
    if (level === round.level) return null;
    const rise = LEVELS.indexOf(level) - LEVELS.indexOf(round.level);
    if (rise < 0) return `the part had already reached ${round.level}`;
    // Above the top, each level is the owner's to start, in any order.
    if (rise > 1 && !atLeast(round.level, top)) return `${LEVELS[LEVELS.indexOf(round.level) + 1]} comes after ${round.level}, and no level is skipped`;
    const paths = unread(state, round.level);
    if (paths.length > 0) return `${round.level} did not read ${paths.join(", ")}`;
    const important = weight(state);
    return important < CLIMB_BELOW ? null : `${round.level} confirmed ${important} important findings; repeat ${round.level} first`;
  }

  /** Hold a pass to the next step. One that only completes the round or the look before it needs no check. */
  function allow(state, pass) {
    const why = refused(state, pass);
    const what = pass.kind === "fixes" ? "look at the fixes" : "review";
    if (why !== null) push(state, "past", `pass ${pass.id} is a ${what} at ${pass.level}, which was not the next step: ${why}`, { pass });
    const late = state.confirmed.filter((finding) => !isFixed(finding, pass.commit));
    if (late.length > 0) push(state, "past", `pass ${pass.id} ran before these were fixed`, { items: late.map((finding) => finding.id), pass });
  }

  function step(state, pass, important) {
    let looked = pass.commit;
    if (pass.kind === "review") {
      const { round } = state;
      const joins = round !== null && round.level === pass.level && (round.first === pass.commit || (!pass.read.some((path) => round.read.has(path)) && pass.read.some((path) => repo.wasInScope(round.commit, path))));
      if (!joins) begin(state, pass);
      const level = state.levels.get(pass.level) ?? { read: new Set(), commits: [] };
      state.levels.set(pass.level, level);
      level.commits.push(pass.commit);
      for (const path of pass.read) for (const read of [level.read, state.round.read]) read.add(path);
      state.round.commit = pass.commit;
      state.round.important += important;
      state.round.step.important += important;
      state.round.step.ids.push(pass.id);
      // A round looks at a fix only when it read everything, and had the fix from its start.
      // A pass that read everything by itself is judged alone, whatever came before it.
      const alone = complete(state, { commit: pass.commit, read: new Set(pass.read) });
      looked = alone ? pass.commit : complete(state, state.round) ? state.round.first : null;
    } else {
      // At the top level a look at the fixes is a round too: patch after patch shows there.
      const last = state.steps.at(-1);
      if (last?.kind !== "fixes" || last.level !== pass.level || last.commit !== pass.commit) {
        allow(state, pass);
        const wanted = state.owed.filter((finding) => isFixed(finding, pass.commit)).flatMap((finding) => repo.changedIn(finding.fixed_in));
        state.steps.push({ kind: "fixes", level: pass.level, commit: pass.commit, read: new Set(), wanted, important: 0, ids: [] });
      }
      state.steps.at(-1).ids.push(pass.id);
      state.steps.at(-1).important += important;
      for (const path of pass.read) state.steps.at(-1).read.add(path);
    }
    const high = atLeast(pass.level, state.top);
    if (high && looked !== null) state.owed = state.owed.filter((finding) => !isFixed(finding, looked) || !saw(state, pass.kind, finding));
    for (const path of pass.read) state.reads.set(path, [...(state.reads.get(path) ?? []), { commit: pass.commit, high }]);
    state.last = pass;
  }

  /**
   * Whether a pass was shown a fix. A look at the fixes read each file the fix changed. A
   * round read the whole part, so it saw a fix to the part, and none that is all elsewhere.
   */
  function saw({ round, steps }, kind, finding) {
    const changed = repo.changedIn(finding.fixed_in);
    if (kind === "fixes") return changed.every((path) => steps.at(-1).read.has(path));
    return changed.some((path) => round.read.has(path));
  }

  function begin(state, pass) {
    const { round: before } = state;
    const { level } = pass;
    allow(state, pass);
    const counted = { kind: "review", level, important: 0, ids: [] };
    state.steps.push(counted);
    state.round = { level, first: pass.commit, commit: pass.commit, read: new Set(), important: 0, carried: before?.level === level ? weight(state) : 0, step: counted };
    counted.round = state.round;
  }

  function missed(state) {
    const paths = unread(state, state.round.level);
    if (paths.length > 0) push(state, "pass", `was not read in full at ${state.round.level}`, { items: paths });
    return paths;
  }

  /** What is still open after the last pass. */
  function finish(state) {
    const { files, top } = state;
    const known = state.round === null ? [] : missed(state);
    if (files.length > 0) for (const level of LEVELS.slice(0, LEVELS.indexOf(top) + 1)) if (!state.levels.has(level)) push(state, "pass", `has had no pass at ${level}`, { later: level !== "low" });

    const now = (path) => repo.blob(repo.head, path);
    if (reachedTop(state)) {
      const changed = files.filter((path) => !known.includes(path) && !(state.reads.get(path) ?? []).some((read) => read.high && repo.blob(read.commit, path) === now(path)));
      if (changed.length > 0) push(state, "pass", `has changed since its last pass at ${top}`, { items: changed, later: true });
      // A fix can be outside the part's files, so its own look is asked for.
      const unseen = state.owed.filter((finding) => text(finding.fixed_in));
      if (unseen.length > 0) push(state, "pass", `no pass at ${top} has looked at the fix of`, { items: unseen.map((finding) => finding.id), later: true });
    }

    if (building && state.round !== null) {
      // Only the fixes may differ from what was read. The higher levels wait, so nothing else would see it.
      const fixes = new Set(record.findings.filter((finding) => finding.check === "confirmed" && finding.decision === "fix").map((finding) => finding.fixed_in));
      // A merge explains a file only when it took it as it was on the branch, where each change was explained.
      const explains = (since, path, commit, merges = record.merges ?? []) =>
        fixes.has(commit) ||
        merges.some((merge) => merge.commit === commit && repo.blob(commit, path) === repo.blob(merge.head, path) && repo.commitsTo(since, path, merge.head).every((older) => explains(since, path, older, merges.filter((other) => other !== merge))));
      const strange = files.filter((path) => {
        const since = state.reads.get(path)?.at(-1).commit ?? state.last.commit;
        if (repo.blob(since, path) === now(path)) return false;
        const commits = repo.commitsTo(since, path);
        return commits.length === 0 || commits.some((commit) => !explains(since, path, commit));
      });
      if (strange.length > 0) push(state, "pass", "holds code that no pass has read and no fix explains", { items: strange });
    }
    if (files.length > 0 && state.round !== null && weight(state) >= CLIMB_BELOW && (building || !atLeast(state.round.level, top))) {
      const { level } = state.round;
      push(state, "pass", `its last round, at ${level}, confirmed ${weight(state)} important findings; look for a shared cause, then repeat ${level}`);
    }

    // A redesign starts the count again: the rounds before it judged the old design.
    const redesigned = state.steps.findLastIndex((entry) => (record.redesigns ?? []).some(({ after }) => entry.ids.includes(after)));
    // A round or a look that was cut off and found nothing says nothing about the design.
    const whole = (entry) => (entry.kind === "fixes" ? entry.wanted.every((path) => entry.read.has(path)) : complete(state, entry.round));
    const counts = (entry) => entry.important > 0 || whole(entry);
    const recent = state.steps.slice(redesigned + 1).filter(counts).slice(-SAME_LEVEL_ROUNDS);
    if (files.length > 0 && recent.length === SAME_LEVEL_ROUNDS && recent.every((entry) => entry.level === recent[0].level && entry.important > 0)) {
      push(state, "design", `${SAME_LEVEL_ROUNDS} rounds in a row at ${recent[0].level} each confirmed an important finding; ${record.bar.by === "auto" ? "look for the shared cause, take the redesign you recommend, log it in choices and redesigns, and go on" : "take the design to the owner, and log the answer in redesigns"}`, { later: true, after: state.last.id });
    }
  }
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
 */
export function coverageOf(source, shown, shared = new Set()) {
  const lines = [...linesOf(source)];
  const own = lines.filter((line) => !shared.has(line));
  const share = Math.min(...[lines, own].map((list) => (list.length === 0 ? 1 : list.filter((line) => shown.has(line)).length / list.length)));
  return { share, read: share >= READ_SHARE };
}

/** Every finding in full, for the owner to decide on. */
export function report(record) {
  const out = [`# Health review: ${record.subject}`, ""];
  if (record.bar.stage === "building") {
    out.push("This project is still being built. The review looks for weak design early; it does not show that the project is healthy.", "");
    if ((record.unfinished ?? []).length > 0) out.push("Known to be unfinished, and so not counted as defects:", "", ...record.unfinished.map((part) => `- ${part}`), "");
  }
  const choices = record.choices ?? [];
  if (record.bar.by === "auto" || choices.length > 0) {
    out.push(`## Chosen without asking the owner (${choices.length})`, "", record.bar.by !== "auto" ? "The owner let this review run without questions for a time." : `The owner started this review with \`--auto\` and ${(record.bar.max_passes ?? null) === null ? "no agreed number of passes" : `a limit of ${record.bar.max_passes} passes`}.`, "");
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
