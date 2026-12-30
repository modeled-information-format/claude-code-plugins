// What counts as a problem, and when it could have happened. Add a detector here, with a test.

import { asks } from "../../../../hooks/ask-through-tool.mjs";

// Each linter: the commands that run it, and how it prints the name of a rule that was broken.
const LINTERS = [
  { family: "clippy", ran: /\bclippy\b/, rule: /rust-clippy\/\S*?#(\w+)/g },
  { family: "rustc", ran: /\bcargo\b|\brustc\b/, rule: /\berror\[(E\d{4})\]/g },
  { family: "tsc", ran: /\btsc\b|\btypecheck\b/, rule: /\berror (TS\d+):/g },
  { family: "eslint", ran: /\beslint\b/, rule: /^\s+\d+:\d+\s+(?:error|warning)\s.*\s{2,}([@\w/-]+)\s*$/gm },
  { family: "ruff", ran: /\bruff\b/, rule: /^\S+:\d+:\d+: ([A-Z]+\d+)\b/gm },
  { family: "markdownlint", ran: /\bmarkdownlint/, rule: /:\d+(?::\d+)?\s+(?:error\s+)?(MD\d{3})\//g },
];

/** The linter rules that one command's output reports, and the linters that ran. */
export function lint(command, output) {
  const could = [];
  const did = [];
  for (const { family, ran, rule } of LINTERS) {
    const names = [...output.matchAll(rule)].map((found) => found[1]);
    // Reading a file that quotes a message is not a run of the linter.
    const reads = /^\s*(?:cat|sed|head|tail|grep|rg|less|git (?:show|diff|log))\b/.test(command);
    if (reads || (names.length === 0 && !ran.test(command))) continue;
    could.push(family);
    for (const name of new Set(names)) did.push(`${family}/${name}`);
  }
  return { could, did };
}

/** What the end of a turn shows. A turn that is still running is not judged. */
export function ending(message, usedQuestionTool) {
  if (!message) return { could: [], did: [] };
  return { could: ["ask"], did: !usedQuestionTool && asks(message) ? ["ask/question-in-text"] : [] };
}

/** The problem that a failed or blocked tool call shows, if any. */
export function failure(tool, text) {
  if (/^The user doesn't want to proceed|\[Request interrupted by user/.test(text)) return "owner/stopped-a-tool";
  return `tool/${tool}-failed`;
}

/** What has to have happened before a problem could: the part of its name before the slash. */
export const familyOf = (problem) => problem.split("/")[0];
