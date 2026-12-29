// The steps of a review of a change. They are counted, and the first one that finds no
// important defect is the last, so that every such review ends. No files, no Git: callers pass in the answers.

/** The most passes that each plan takes for one slice. */
export const STEPS = { all: 6, phase: 4, full: 2 };
/** The level of the first pass. A lower one reports too little for a clean pass to show health. */
export const START = "medium";
/** Rounds that read the whole change before only the fixes are read. */
const REVIEWS = 2;
/** Looks at the fixes before the full read. When the last one finds a bad fix, the design is in question. */
export const CHECKS = 2;

/** What each kind of pass reads, in words for the next step. */
export const KINDS = { review: "review the change in", fixes: "check only the fixes in", full: "read the whole change once more in" };

/**
 * The pass that follows `steps`, as `{ kind, level }`, or null when all steps are done.
 *
 * `climb(step)` gives the level that a step's important defects call for, `toCheck(step)`
 * the files that its fixes changed, and `more(step)` whether the owner chose more passes
 * after it. A bad fix keeps its level: it shows a weak fix, not that rarer defects are
 * worth looking for. A step with no important defect ends the review, however many minor
 * ones it found. Only a step at low does not: records from before 0.8.0 began there.
 */
export function nextPass(steps, plan, { climb, toCheck, more }) {
  const last = steps.at(-1);
  const level = last === undefined ? START : last.kind === "fixes" && last.important > 0 ? last.level : climb(last);
  const unchecked = last !== undefined && toCheck(last).length > 0;
  const clean = last !== undefined && last.important === 0 && last.level !== "low";
  const full = steps.findLastIndex((step) => step.kind === "full");
  if (clean) return more(last) ? { kind: "full", level, asked: true } : null;
  if (full === -1) {
    if (plan !== "full" && steps.length < REVIEWS) return { kind: "review", level };
    if (plan !== "full" && unchecked && steps.length < REVIEWS + CHECKS) return { kind: "fixes", level };
    // Low reports little, so it is never the level of the last full read.
    if (plan !== "phase") return { kind: "full", level: level === "low" ? "medium" : level };
  } else if (full === steps.length - 1 && unchecked) return { kind: "fixes", level };
  return more(last) ? { kind: "full", level: level === "low" ? "medium" : level, asked: true } : null;
}
