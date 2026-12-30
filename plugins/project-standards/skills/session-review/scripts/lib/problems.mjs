// What counts as a problem, and when it could have happened. Add a detector here, with a test, and raise DETECTORS.

import { asks } from "../../../../hooks/ask-through-tool.mjs";

/** Raise this when a detector changes, so that every log that still exists is read again. */
export const DETECTORS = 1;

// Each linter: the commands that run it, and how it prints the name of a rule that was broken.
const LINTERS = [
  { family: "clippy", ran: /\bclippy\b/, rules: [/rust-clippy\/\S*?#(\w+)/g] },
  { family: "rustc", ran: /\bcargo\b|\brustc\b/, rules: [/\berror\[(E\d{4})\]/g] },
  { family: "tsc", ran: /\btsc\b|\btypecheck\b/, rules: [/\berror (TS\d+):/g] },
  // Other tools print lines of the same shape, so ESLint has to have run, or to have printed its closing count.
  { family: "eslint", ran: /\beslint\b/, proof: /^\u2716 \d+ problem/m, rules: [/^\s+\d+:\d+\s+(?:error|warning)\s.*\s{2,}([@\w/-]+)\s*$/gm] },
  { family: "ruff", ran: /\bruff\b/, rules: [/^\S+:\d+:\d+: ([A-Z]+\d+)\b/gm, /^([A-Z]+\d+) (?:\[\*\] )?.*\n\s*--> \S+:\d+:\d+/gm] },
  { family: "markdownlint", ran: /\bmarkdownlint/, rules: [/:\d+(?::\d+)?\s+(?:error\s+)?(MD\d{3})\//g] },
];

const READER = /^\s*(?:cat|sed|head|tail|less|awk|grep|rg|ls|wc|jq|git(?:\s+-C\s+\S+)?\s+(?:show|diff|log|blame|grep)|gh\s+(?:pr|issue|api|run))\b/;
const SETUP = /^\s*(?:cd|echo|export|set|true|printf|pwd)\b|^\s*$/;

/** The parts of a command that do something. What follows a pipe only reads the output of what came before it. */
const working = (command) =>
  command
    .split(/&&|\|\||;|\n/)
    .map((part) => part.split("|")[0])
    .filter((part) => !SETUP.test(part) && !READER.test(part));

/** The linter rules that one command's output reports, and the linters that ran. */
export function lint(command, output) {
  const could = [];
  const did = [];
  // Reading a file that quotes a message is not a run of the linter.
  const parts = working(command);
  if (parts.length === 0) return { could, did };
  for (const { family, ran, proof, rules } of LINTERS) {
    const runs = parts.some((part) => ran.test(part));
    const names = proof && !runs && !proof.test(output) ? [] : rules.flatMap((rule) => [...output.matchAll(rule)].map((found) => found[1]));
    if (names.length === 0 && !runs) continue;
    could.push(family);
    for (const name of new Set(names)) did.push(`${family}/${name}`);
  }
  return { could, did };
}

/** What the end of a turn shows. Without a closing message, the turn is still running and is not judged. */
export function ending(message, usedQuestionTool) {
  if (!message) return { could: [], did: [] };
  return { could: ["ask"], did: !usedQuestionTool && asks(message) ? ["ask/question-in-text"] : [] };
}

/** The problem that a failed or blocked tool call shows, if any. A command that fails is ordinary work. */
export function failure(tool, text) {
  if (/^The user doesn't want to proceed|\[Request interrupted by user/.test(text)) return "owner/stopped-a-tool";
  return tool === "Bash" ? null : `tool/${tool}-failed`;
}

/** What has to have happened before a problem could: the part of its name before the slash. */
export const familyOf = (problem) => problem.split("/")[0];
