// What needs the owner's attention: failing hooks, problems without a decision, and controls that did not help.

import { problems } from "./count.mjs";
import { familyOf } from "./problems.mjs";

const DAY = 86_400_000;
const daysBefore = (now, days) => new Date(now.getTime() - days * DAY).toISOString();
const shareOf = (turns, name) => {
  const row = problems(turns).find((entry) => entry.name === name);
  const could = new Set(turns.filter((turn) => turn.could.has(familyOf(name))).map((turn) => turn.session)).size;
  return { sessions: row?.sessions ?? 0, eligible: row?.eligible ?? could };
};

// A failed tool call, or a compiler error in the middle of a change, is ordinary work: listed, but never raised.
const ORDINARY = ["tool", "owner", "hook", "rustc", "tsc"];
const RAISED = (name) => !ORDINARY.includes(familyOf(name));

export function statusOf(turns, decisions, now) {
  const month = problems(turns.filter((turn) => turn.at >= daysBefore(now, 30)));
  const week = problems(turns.filter((turn) => turn.at >= daysBefore(now, 7)));
  const decided = new Set(decisions.map((entry) => entry.problem));
  const open = (row) => !decided.has(row.name);
  const latest = new Map(decisions.map((entry) => [entry.problem, entry]));
  return {
    hooks: week.filter((row) => familyOf(row.name) === "hook" && row.sessions > 1 && open(row)),
    undecided: month.filter((row) => RAISED(row.name) && row.projects > 2 && open(row)),
    controls: [...latest.values()]
      .filter((entry) => entry.answer === "fixed" && !entry.problem.startsWith("rule/"))
      .map((entry) => ({
        problem: entry.problem,
        since: entry.at,
        before: shareOf(turns.filter((turn) => turn.at < entry.at && turn.at >= daysBefore(new Date(entry.at), 30)), entry.problem),
        after: shareOf(turns.filter((turn) => turn.at >= entry.at), entry.problem),
      })),
  };
}

/** One line for the owner, or null when there is nothing new to say. */
export function noticeOf(status, told) {
  const names = [...status.hooks, ...status.undecided].map((row) => row.name);
  const fresh = names.filter((name) => !told.includes(name));
  if (fresh.length === 0) return null;
  const parts = [];
  if (status.hooks.length > 0) parts.push(`${status.hooks.length} hook(s) keep failing`);
  if (status.undecided.length > 0) parts.push(`${status.undecided.length} problem(s) repeat across projects`);
  return { names, text: `Session review: ${parts.join(", and ")}. New: ${fresh.slice(0, 3).join(", ")}. To see them: /project-standards:session-review` };
}
