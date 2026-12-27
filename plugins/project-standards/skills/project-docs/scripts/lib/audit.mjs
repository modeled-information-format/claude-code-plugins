// The report of an audit: what was read and by whom, what was found, and what nobody looked at.

import { cell, checkReaders, fields, isText, RecordError } from "./record.mjs";

/** Who read, as the report says it. */
const BY = { "separate agent": "a separate agent", "same session": "the assistant that wrote this report" };
const CHECKED = { confirmed: "Confirmed", partly: "Partly", no: "Not checked" };

const list = (value, what) => {
  if (!Array.isArray(value)) throw new RecordError(`the results need '${what}', a list that may be empty`);
  return value;
};

/**
 * Check the results of an audit against the documents that it covers, and give the report as a MIF
 * document. The documents that nobody read are worked out here, so that no report can leave them out.
 */
export function auditReport(results, found, { id, subject, commit, on, paths, files }) {
  fields(results, ["readers", "read", "needs", "findings", "questions", "not_checked"], "the results");
  const readers = checkReaders(results.readers);
  const needs = readers.flatMap((reader) => reader.needs);
  const read = list(results.read, "read");
  if (read.length === 0) throw new RecordError("the results need 'read': who read which documents");
  read.forEach((entry, index) => {
    fields(entry, ["by", "documents"], `reader ${index + 1}`);
    if (!Object.hasOwn(BY, entry.by)) throw new RecordError(`reader ${index + 1} has by '${entry.by}'; use ${Object.keys(BY).map((one) => `"${one}"`).join(" or ")}, whichever is true`);
    if (list(entry.documents, "documents").length === 0) throw new RecordError(`reader ${index + 1} read no document`);
    for (const path of entry.documents) if (!found.scope.includes(path) && !files.includes(path)) throw new RecordError(`'${path}' is not a file of this project`);
  });
  const findings = list(results.findings, "findings");
  findings.forEach((entry, index) => {
    const where = `finding ${index + 1}`;
    fields(entry, ["file", "line", "severity", "summary", "evidence", "recommendation", "need", "checked", "check"], where);
    for (const key of ["file", "summary", "evidence", "recommendation", "check"]) if (!isText(entry[key])) throw new RecordError(`${where} needs '${key}'${key === "check" ? ": how you checked it yourself, or why you did not" : ""}`);
    if (!["important", "minor"].includes(entry.severity)) throw new RecordError(`${where} has severity '${entry.severity}'; use important or minor`);
    if (!Object.hasOwn(CHECKED, entry.checked)) throw new RecordError(`${where} has checked '${entry.checked}'; use confirmed, partly, or no`);
    if (entry.need !== undefined && !needs.includes(entry.need)) throw new RecordError(`${where} names a need that no reader has: '${entry.need}'`);
  });
  const answers = list(results.needs, "needs");
  answers.forEach((answer, index) => {
    fields(answer, ["need", "met", "where"], `need ${index + 1}`);
    if (!needs.includes(answer.need)) throw new RecordError(`need ${index + 1} is not one that a reader has: '${answer.need}'`);
    if (answers.findIndex((one) => one.need === answer.need) !== index) throw new RecordError(`'needs' answers this twice: '${answer.need}'`);
    if (typeof answer.met !== "boolean" || !isText(answer.where)) throw new RecordError(`need ${index + 1} needs 'met', true or false, and 'where'`);
  });
  for (const need of needs) if (!answers.some((answer) => answer.need === need)) throw new RecordError(`'needs' must say whether a reader can do this: '${need}'`);
  const notes = ["questions", "not_checked"].map((key) => list(results[key] ?? [], key));
  for (const note of notes.flat()) if (!isText(note)) throw new RecordError("'questions' and 'not_checked' hold sentences");

  const seen = new Set(read.flatMap((entry) => entry.documents));
  const more = [...seen].filter((path) => !found.scope.includes(path));
  const unread = found.scope.filter((path) => !seen.has(path));
  const important = findings.filter((entry) => entry.severity === "important");
  const minor = findings.filter((entry) => entry.severity === "minor");
  const facts = found.findings.filter((finding) => finding.level === "required");
  const ofMif = facts.filter((finding) => finding.check.startsWith("mif-")).length;
  const met = needs.filter((need) => answers.find((answer) => answer.need === need).met).length;
  const count = (number, one, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;
  const title = `Documentation audit of ${subject}`;
  const out = ["---", `id: ${id}`, "type: episodic", `created: ${on}`, `title: ${JSON.stringify(title)}`, "---", "", `# ${title}`, "",
    `From these documents, readers can do ${met} of the ${count(needs.length, "thing")} that they need. The readers' work gave ${count(important.length, "important finding")} and ${count(minor.length, "minor finding")}. The script found ${count(facts.length - ofMif, "wrong fact")}, such as a broken link, and ${count(ofMif, "wrong or missing MIF field")}. No document was changed.`, "",
    `- Commit: ${commit === null ? "none yet" : `\`${commit}\``}`, ...(paths.length > 0 ? [`- Only under: ${paths.map((path) => `\`${path}\``).join(", ")}`] : []),
    `- Documents: ${found.scope.length}, of which ${seen.size - more.length} were read in full`, ...(more.length > 0 ? [`- Also read in full: ${count(more.length, "other file")}: ${more.map((path) => `\`${path}\``).join(", ")}`] : []), "",
    "## What readers can do", "", "| Reader | Need | Met | Where |", "|---|---|---|---|"];
  for (const reader of readers) for (const need of reader.needs) {
    const answer = answers.find((one) => one.need === need);
    out.push(`| ${cell(reader.who)} | ${cell(need)} | ${answer.met ? "Yes" : "No"} | ${cell(answer.where)} |`);
  }
  if (important.length > 0) out.push("", "## The important findings in short", "", "| Number | Finding | Where |", "|---|---|---|", ...important.map((entry) => `| ${findings.indexOf(entry) + 1} | ${cell(entry.summary)} | \`${entry.file}\` |`));
  for (const [heading, entries] of [["Important findings", important], ["Minor findings", minor]]) {
    if (entries.length === 0) continue;
    out.push("", `## ${heading}`);
    for (const entry of entries) {
      out.push("", `### ${findings.indexOf(entry) + 1}. ${entry.summary.replace(/\s+/g, " ").replace(/\.$/, "")}`, "", `- Where: \`${entry.file}${entry.line ? `:${entry.line}` : ""}\``, `- Evidence: ${entry.evidence}`, `- Proposed: ${entry.recommendation}`, `- Checked again: ${CHECKED[entry.checked]}. ${entry.check}`);
    }
  }
  if (facts.length > 0) {
    const groups = Object.groupBy(facts, (finding) => finding.check);
    out.push("", "## What the script found", "", "| Check | How many | Example |", "|---|---|---|", ...Object.entries(groups).map(([check, all]) => `| \`${check}\` | ${all.length} | \`${all[0].path}\`: ${cell(all[0].message)} |`));
  }
  if (notes[0].length > 0) out.push("", "## Questions for the owner", "", ...notes[0].map((note, index) => `${index + 1}. ${note}`));
  out.push("", "## Who read the documents", "", ...read.map((entry, index) => `${index + 1}. ${BY[entry.by][0].toUpperCase()}${BY[entry.by].slice(1)}: ${count(entry.documents.length, "document")}`), "", "This is what the assistant recorded. The script cannot see who read.");
  out.push("", "## Not covered", "", ...(unread.length > 0 ? [`- Nobody read ${count(unread.length, "document")}: ${unread.map((path) => `\`${path}\``).join(", ")}`] : ["- Every document was read."]), ...notes[1].map((note) => `- ${note}`));
  return { text: `${out.join("\n")}\n`, view: { documents: found.scope.length, read: seen.size - more.length, other_files_read: more.length, unread, separate_readers: read.filter((entry) => entry.by === "separate agent").length, important: important.length, minor: minor.length, not_confirmed: findings.filter((entry) => entry.checked !== "confirmed").length } };
}
