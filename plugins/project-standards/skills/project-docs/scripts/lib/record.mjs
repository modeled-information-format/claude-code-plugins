// The record of a documentation review, and the rules that say what comes next. Nothing here
// reads a file: `now` is what the command line found in the repository.

import { frontMatter } from "./markdown.mjs";

export class RecordError extends Error {}
export class RefusedError extends Error {}

/** From the lightest look to the deepest. Each level includes the ones before it. */
export const LEVELS = ["low", "medium", "high"];
/** The level of the first round. A lower one finds too little for a clean round to show health. */
const START = "medium";
export const ROUNDS = { change: 3, project: 5 };
/** This many important defects in one round mean that the same level is read again. */
export const MANY = 3;
/** About as many words as one reader can hold at once. More documents than this go into the next pass. */
export const PASS_WORDS = 25_000;

export const isText = (value) => typeof value === "string" && value.trim() !== "";
const up = (level) => LEVELS[Math.min(LEVELS.indexOf(level) + 1, LEVELS.length - 1)];

export function fields(entry, allowed, where) {
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) throw new RecordError(`${where} must be an object`);
  for (const key of Object.keys(entry)) if (!allowed.includes(key)) throw new RecordError(`${where} has an unknown field '${key}'; use ${allowed.join(", ")}`);
}

/** The readers, and what each must be able to do with the documents. */
export function checkReaders(readers) {
  if (!Array.isArray(readers) || readers.length === 0) throw new RecordError("the readers file must hold a list with at least one reader");
  readers.forEach((reader, index) => {
    const where = `reader ${index + 1}`;
    fields(reader, ["who", "needs"], where);
    if (!isText(reader.who)) throw new RecordError(`${where} needs 'who'`);
    if (!Array.isArray(reader.needs) || reader.needs.length === 0 || !reader.needs.every(isText)) throw new RecordError(`${where} needs 'needs', a list of what they must be able to do`);
  });
  const all = readers.flatMap((reader) => reader.needs);
  if (new Set(all).size !== all.length) throw new RecordError("two readers have the same need in the same words; word them apart, so that each can be answered");
  return readers;
}

export const needsOf = (record) => record.readers.flatMap((reader) => reader.needs);
export const isOpen = (finding) => finding.state === "open";
const counts = (finding) => finding.severity === "important" && !["rejected", "accepted"].includes(finding.state);

/** The rounds so far. Passes with one number share a level and together read what was asked. */
function roundsOf(record) {
  const rounds = [];
  record.passes.forEach((pass, index) => {
    let round = rounds.at(-1);
    if (round?.number !== pass.round) rounds.push((round = { number: pass.round, level: pass.level, asked: pass.asked, read: new Set(), passes: [] }));
    for (const path of Object.keys(pass.read)) round.read.add(path);
    round.passes.push(index);
  });
  for (const round of rounds) round.important = record.findings.filter((finding) => round.passes.includes(finding.pass - 1) && counts(finding)).length;
  return rounds;
}

const sameFiles = (hashes, now) => Object.entries(hashes).every(([file, was]) => now.hashOf(file) === was);

/** Whether everything is as it was when the owner answered. */
const unchanged = (closing, now) => Object.keys(closing.texts).length === now.scope.length && now.scope.every((path) => closing.texts[path] === now.texts[path]) && sameFiles(closing.files, now);

/** Documents that no pass has read as they are now, leaving out what a recorded fix explains. */
function unread(record, now) {
  return now.scope.filter((path) => {
    const index = record.passes.findLastIndex((pass) => Object.hasOwn(pass.read, path));
    if (index < 0) return true;
    const seen = record.passes[index].read[path];
    // The files are compared, not the list of them: a file elsewhere can change which ones are listed.
    if (seen.text === now.texts[path]) return !sameFiles(seen.sources, now);
    const fix = record.findings.findLast((finding) => finding.state === "fixed" && finding.pass - 1 >= index && finding.after[path] === now.texts[path]);
    if (fix === undefined || !sameFiles(fix.described[path] ?? {}, now)) return true;
    // A fix may stop naming a file, but code that changed or went after the page was read is news.
    return Object.entries(seen.sources).some(([file, was]) => now.hashOf(file) !== was && (Object.hasOwn(fix.described[path] ?? {}, file) || now.hashOf(file) === null));
  });
}

/**
 * What to do now. `now` holds `scope`, the documents under review; `texts`, a hash of
 * each document; `sources`, hashes of the files that each one describes; `hashOf`, the hash of any file; `words`, their lengths; and `required`, how many
 * facts the scan still finds wrong.
 */
export function nextStep(record, now) {
  const rounds = roundsOf(record);
  const last = rounds.at(-1);
  const open = record.findings.filter(isOpen);
  const asked = record.findings.filter((finding) => finding.state === "ask");
  // Going on after a hold brings back the answer that was given before it.
  const closing = record.closings.at(-1)?.decision === "resume" ? record.closings.findLast((entry) => !["hold", "resume"].includes(entry.decision)) : record.closings.at(-1);
  const answered = closing?.after === record.passes.length && unchanged(closing, now);
  const base = { rounds: rounds.length, rounds_allowed: record.rounds_allowed, open: open.length, important_last_round: last?.important ?? 0 };
  const step = (state, next, more = {}) => ({ state, may_stop: ["ask", "ready", "held", "closed"].includes(state), next, ...base, ...more });
  // A question to the owner does not hold up the reading. It holds up only the end.
  const ready = (next, more) => {
    if (asked.length === 0) return step("ready", next, more);
    const unreadToo = (more.not_read_since_change ?? []).length > 0;
    return step("ask", `ask the owner about ${asked.map((finding) => finding.id).join(", ")}, all at once, with a recommendation${unreadToo ? "; the agreed rounds are used, so tell them also which documents changed since they were last read" : ""}`, { ...more, healthy: false });
  };
  const read = (level, paths, number, whole) => {
    const files = [];
    let words = 0;
    for (const path of paths) {
      if (files.length > 0 && words + (now.words[path] ?? 0) > PASS_WORDS) break;
      files.push(path);
      words += now.words[path] ?? 0;
    }
    const rest = paths.length - files.length;
    return step("read", `read these ${files.length} documents at '${level}'${rest > 0 ? `; ${rest} more follow in the same round` : ""}`, { level, files, needs: level === "low" ? [] : needsOf(record), round: number, asked: whole });
  };

  if (answered && closing.decision === "go ahead") return step("closed", "the owner closed this review", { healthy: closing.healthy });
  if (answered && closing.decision === "hold") return step("held", "the owner put this review on hold; when they want to go on, record it with close --decision resume");
  if (open.length > 0) return step("fix", `fix these findings, run scan until nothing required is left, then settle them: ${open.map((finding) => finding.id).join(", ")}`);
  if (now.required > 0) return step("scan", `correct what the scan calls required (${now.required}) before anyone reads: a script has already decided these`);
  if (now.scope.length === 0) return ready("no document is left in scope; say so, and ask the owner to close", { empty: true });
  if (last === undefined) return read(START, now.scope, 1, now.scope);

  const missing = last.asked.filter((path) => now.scope.includes(path) && !last.read.has(path));
  if (missing.length > 0) return read(last.level, missing, last.number, last.asked);

  const changed = unread(record, now);
  const asking = record.closings.findLast((entry) => ["go ahead", "more rounds"].includes(entry.decision));
  const more = asking?.after === record.passes.length && asking.decision === "more rounds";
  // Records from before 0.8.0 began at low, where a clean round is not enough.
  const settled = last.important === 0 && last.level !== "low";
  const healthy = settled && changed.length === 0;
  if (healthy && !more) return ready("the documents are healthy: share the report and ask the owner to close the review", { healthy });
  if (rounds.length >= record.rounds_allowed) return ready("the agreed rounds are used and everything found is settled: share the report and ask the owner to close the review", { healthy: false, not_read_since_change: changed });
  const number = last.number + 1;
  if (settled && !healthy) return read(last.level, changed, number, changed);
  const level = last.important >= MANY ? last.level : up(last.level);
  return read(level, now.scope, number, now.scope);
}

/** Add what one pass found. The rules decide what it had to read; it cannot choose its own level. */
export function addPass(record, now, results, on) {
  fields(results, ["level", "read", "fresh", "needs", "findings"], "the results");
  const step = nextStep(record, now);
  if (step.state !== "read") throw new RefusedError(`no pass is due: ${step.next}`);
  if (results.level !== step.level) throw new RefusedError(`the next pass is at '${step.level}', not '${results.level}'`);
  if (typeof results.fresh !== "boolean") throw new RecordError("the results need 'fresh': true if the reader had not seen this work before, else false");
  if (!Array.isArray(results.read) || results.read.length === 0) throw new RecordError("the results need 'read', the list of documents that were read in full");
  const due = step.asked.filter((path) => now.scope.includes(path));
  for (const path of results.read) if (!due.includes(path)) throw new RecordError(`'${path}' was not asked for in this round`);
  if (!Array.isArray(results.findings)) throw new RecordError("the results need 'findings', an empty list if there were none");

  const number = record.passes.length + 1;
  const found = results.findings.map((entry, index) => {
    const where = `finding ${index + 1}`;
    fields(entry, ["file", "line", "severity", "summary", "evidence", "recommendation", "need"], where);
    for (const key of ["file", "summary", "evidence", "recommendation"]) if (!isText(entry[key])) throw new RecordError(`${where} needs '${key}'`);
    if (!["important", "minor"].includes(entry.severity)) throw new RecordError(`${where} has severity '${entry.severity}'; use important or minor`);
    if (entry.line !== undefined && entry.line !== null && !(Number.isInteger(entry.line) && entry.line > 0)) throw new RecordError(`${where} has line '${entry.line}'; use a whole number, or leave it out`);
    if (entry.need !== undefined && !needsOf(record).includes(entry.need)) throw new RecordError(`${where} names a need that no reader has: '${entry.need}'`);
    return { id: `F${record.findings.length + index + 1}`, pass: number, file: entry.file, line: entry.line ?? null, severity: entry.severity, summary: entry.summary, evidence: entry.evidence, recommendation: entry.recommendation, ...(entry.need && { need: entry.need }), state: "open", reason: null, after: {}, described: {} };
  });
  const answers = results.needs ?? [];
  if (!Array.isArray(answers)) throw new RecordError("'needs' must be a list");
  answers.forEach((answer, index) => {
    fields(answer, ["need", "met", "where"], `need ${index + 1}`);
    if (!needsOf(record).includes(answer.need)) throw new RecordError(`need ${index + 1} is not one that a reader has: '${answer.need}'`);
    if (typeof answer.met !== "boolean" || !isText(answer.where)) throw new RecordError(`need ${index + 1} needs 'met', true or false, and 'where': the page that meets it, or where the reader got stuck`);
    if (!answer.met && !found.some((finding) => finding.need === answer.need && finding.severity === "important")) throw new RecordError(`'${answer.need}' was not met, so it needs an important finding with that 'need'`);
  });
  // Only the last pass of a round can say what the whole set lets a reader do.
  const before = record.passes.filter((pass) => pass.round === step.round).flatMap((pass) => Object.keys(pass.read));
  const complete = due.every((path) => before.includes(path) || results.read.includes(path));
  if (complete) for (const need of step.needs) if (!answers.some((answer) => answer.need === need)) throw new RecordError(`this pass completes the round, so 'needs' must say whether a reader can do this: '${need}'`);

  record.passes.push({
    round: step.round, level: step.level, on, fresh: results.fresh, asked: step.asked, needs: answers,
    read: Object.fromEntries(results.read.map((path) => [path, { text: now.texts[path], sources: now.sources[path] }])),
    // What a later fix is compared with.
    texts: { ...Object.fromEntries(Object.values(now.sources).flatMap((files) => Object.entries(files))), ...now.texts, ...Object.fromEntries(found.map((finding) => [finding.file, now.hashOf(finding.file)])) },
  });
  record.findings.push(...found);
  return found;
}

/** Record what became of findings. */
export function settle(record, now, decisions) {
  if (!Array.isArray(decisions) || decisions.length === 0) throw new RecordError("the decisions file must hold a list");
  const planned = decisions.map((entry, index) => {
    fields(entry, ["id", "state", "reason", "changed_in"], `decision ${index + 1}`);
    const finding = record.findings.find((one) => one.id === entry.id);
    if (finding === undefined) throw new RecordError(`there is no finding '${entry.id}'`);
    if (!["fixed", "rejected", "accepted", "ask"].includes(entry.state)) throw new RecordError(`${entry.id} has state '${entry.state}'; use fixed, rejected, accepted, or ask`);
    if (!isOpen(finding) && finding.state !== "ask") throw new RefusedError(`${entry.id} is already ${finding.state}`);
    if (!isText(entry.reason)) throw new RecordError(`${entry.id} needs 'reason': ${{ fixed: "what was changed", rejected: "what shows that it is not a defect", accepted: "the owner's words", ask: "the question for the owner" }[entry.state]}`);
    if (entry.state !== "fixed") return { finding, entry, after: {} };
    if (now.required > 0) throw new RefusedError(`the scan still finds ${now.required} required; correct them before you call ${entry.id} fixed`);
    const paths = entry.changed_in ?? [finding.file];
    if (!Array.isArray(paths) || paths.length === 0 || !paths.every(isText)) throw new RecordError(`${entry.id}: 'changed_in' must be a list of files`);
    const seen = record.passes[finding.pass - 1].texts;
    const unknown = paths.find((path) => !Object.hasOwn(seen, path) && !/\.mdx?$/i.test(path));
    if (unknown !== undefined) throw new RefusedError(`${entry.id}: nothing shows whether '${unknown}' changed, because the pass did not record it; name the documents or the finding's own file`);
    const moved = paths.some((path) => (seen[path] ?? null) !== now.hashOf(path));
    if (!moved) throw new RefusedError(`${entry.id} is not fixed: ${paths.join(", ")} is as it was when the finding was made`);
    return { finding, entry, after: Object.fromEntries(paths.map((path) => [path, now.hashOf(path)])) };
  });
  for (const { finding, entry, after } of planned) Object.assign(finding, { state: entry.state, reason: entry.reason, after, described: Object.fromEntries(Object.keys(after).filter((path) => now.sources[path]).map((path) => [path, now.sources[path]])) });
}

export function close(record, now, { decision, words, rounds, on }) {
  const beneath = { ...record, closings: record.closings.filter((entry) => !["hold", "resume"].includes(entry.decision)) };
  const step = nextStep(beneath, now);
  if (decision === "resume" && nextStep(record, now).state !== "held") throw new RefusedError("the review is not on hold");
  if (!["hold", "resume"].includes(decision) && step.state !== "ready") throw new RefusedError(`the review is not ready to close: ${step.next}`);
  if (!isText(words)) throw new RecordError("--words is empty; give what the owner said");
  if (decision === "more rounds") {
    if (!(rounds > 0)) throw new RecordError("more rounds needs --rounds, how many the owner added");
    record.rounds_allowed = Math.max(record.rounds_allowed, step.rounds) + rounds;
  }
  record.closings.push({ decision, words, on, after: record.passes.length, healthy: step.healthy ?? false, texts: Object.fromEntries(now.scope.map((path) => [path, now.texts[path]])), files: Object.assign({}, ...Object.values(now.sources)) });
}

export function checkRecord(record) {
  if (record?.version !== 1) throw new RecordError("the record is not version 1");
  for (const key of ["readers", "passes", "findings", "closings", "paths"]) if (!Array.isArray(record[key])) throw new RecordError(`the record needs '${key}', a list`);
  if (!Number.isInteger(record.rounds_allowed) || record.rounds_allowed < 1) throw new RecordError("'rounds_allowed' must be a whole number above 0");
  checkReaders(record.readers);
  return record;
}

const bullet = (finding) => `- **${finding.id}**, ${finding.severity}, \`${finding.file}${finding.line === null ? "" : `:${finding.line}`}\`: ${finding.summary}\n  - Evidence: ${finding.evidence}\n  - ${{ open: "Proposed", fixed: "Fixed", rejected: "Not a defect", accepted: "Left as it is, by the owner", ask: "Question for the owner" }[finding.state]}: ${finding.reason ?? finding.recommendation}`;

/** Text for one cell of a table, where a bar or a new line would start another. */
export const cell = (text) => text.replace(/\s*\r?\n\s*/g, " ").replace(/(?<!\\)\|/g, "\\|");

/** The report, itself a MIF document that `scan` can check. */
export function report(record, now) {
  const step = nextStep(record, now);
  const rounds = roundsOf(record);
  const by = (state) => record.findings.filter((finding) => finding.state === state);
  const lastNeeds = record.passes.findLast((pass) => pass.needs.length > 0)?.round;
  const answers = record.passes.filter((pass) => pass.round === lastNeeds).flatMap((pass) => pass.needs);
  const title = `Documentation review of ${record.subject}`;
  const out = ["---", `id: ${record.id}`, "type: episodic", `created: '${record.created}'`, `title: ${JSON.stringify(title)}`, "---", "", `# ${title}`, ""];
  const verdict = now.scope.length === 0 ? "No document is left to review." : { closed: step.healthy ? "The owner closed the review, and the documents were healthy." : "The owner closed the review before the documents were shown to be healthy.", held: "The owner put the review on hold.", ready: step.healthy ? "The documents are healthy. The owner has not closed the review yet." : "The agreed rounds are used. The documents are not shown to be healthy." }[step.state] ?? "The review is not finished.";
  out.push(verdict, "", `- Documents: ${now.scope.length}`, `- Rounds: ${rounds.length} of ${record.rounds_allowed}`, `- Findings: ${record.findings.length} (${by("fixed").length} fixed, ${by("rejected").length} not defects, ${by("accepted").length} left by the owner, ${by("open").length + by("ask").length} unsettled)`, `- Scope: ${record.base === null ? "the documents of the whole project" : `the documents that the change since \`${record.base}\` affects`}${record.paths.length > 0 ? `, under ${record.paths.map((path) => `\`${path}\``).join(", ")}` : ""}`);
  if (step.not_read_since_change?.length > 0) out.push(`- Changed since they were last read: ${step.not_read_since_change.map((path) => `\`${path}\``).join(", ")}`);
  if (step.state !== "closed") out.push("", `Next: ${step.next}.`);
  out.push("", "## What readers can do", "", "| Reader | Need | Met | Where |", "|---|---|---|---|");
  for (const reader of record.readers) for (const need of reader.needs) {
    const answer = answers.find((one) => one.need === need);
    const later = answer?.met === false && record.findings.some((finding) => finding.need === need && finding.state === "fixed");
    out.push(`| ${cell(reader.who)} | ${cell(need)} | ${answer === undefined ? "Not tried" : answer.met ? "Yes" : later ? "No, then fixed and not tried again" : "No"} | ${cell(answer?.where ?? "")} |`);
  }
  out.push("", "## Rounds", "", "| Round | Level | Documents read | Important findings | Fresh reader |", "|---|---|---|---|---|");
  for (const round of rounds) out.push(`| ${round.number} | ${round.level} | ${round.read.size} | ${round.important} | ${round.passes.every((index) => record.passes[index].fresh) ? "Yes" : "No"} |`);
  for (const [state, heading] of [["open", "To fix"], ["ask", "Questions for the owner"], ["accepted", "Left by the owner"], ["fixed", "Fixed"], ["rejected", "Not defects"]]) {
    if (by(state).length > 0) out.push("", `## ${heading}`, "", ...by(state).map(bullet));
  }
  if (record.closings.length > 0) out.push("", "## Decisions", "", ...record.closings.map((entry) => `- ${entry.on}: ${entry.decision}. "${entry.words}"`));
  return `${out.join("\n")}\n`;
}

export const wordsIn = (text) => text.slice(frontMatter(text).raw.length).split(/\s+/).length;
