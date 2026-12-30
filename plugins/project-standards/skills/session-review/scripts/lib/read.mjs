// Turns a session log into facts. It keeps names, folders, times, and identifiers, and never the text of a message.

import { createReadStream } from "node:fs";

import { ending, failure, lint } from "./problems.mjs";

const MESSAGE = new Set(["user", "assistant"]);
// Kinds of row that Claude Code writes. A log with none of them is not one that this tool knows.
const KNOWN = /"type":\s*"(?:user|assistant|attachment|system|mode|permission-mode|last-prompt|file-history-snapshot|queue-operation|custom-title|ai-title|agent-name)"/;
const WANTED = /"type":\s*"(?:user|assistant|tool_use|tool_result)"|"role":\s*"(?:user|assistant)"|"hook_\w+"/;

const textOf = (content) =>
  typeof content === "string" ? content : Array.isArray(content) ? content.map((block) => (typeof block?.text === "string" ? block.text : "")).join("\n") : "";

/** Lines end at a line feed alone. The readline module also ends them at U+2028, which JSON allows inside a text. */
async function* linesOf(path) {
  let rest = "";
  for await (const chunk of createReadStream(path, { encoding: "utf8", highWaterMark: 1 << 20 })) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    yield* lines;
  }
  yield rest;
}

function parsed(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null; // the last line of a log that is still being written
  }
}

/** Whether a row is something the owner wrote, and not a tool's result, a summary, or a note from Claude Code. */
function isPrompt(row, blocks) {
  if (row.type !== "user" || row.isMeta || row.isCompactSummary || row.isSidechain) return false;
  if (blocks.some((block) => block?.type === "tool_result")) return false;
  return row.origin ? row.origin.kind === "human" : !/^\s*<(?:task-notification|local-command|command-|system-reminder|bash-)/.test(textOf(row.message.content));
}

/** The turns in one log: for each, what could have gone wrong, and what did. Unknown when its format is not known. */
export async function turnsOf(path) {
  const turns = [];
  const calls = new Map();
  const helper = path.includes("/subagents/");
  let turn = null;
  let last = "";
  let asked = false;
  let known = false;
  let rows = 0;

  const add = ({ could, did }) => {
    for (const name of could) turn.could.add(name);
    for (const name of did) turn.did.add(name);
  };
  const close = () => {
    if (!turn) return;
    if (turn.owner) add(ending(last, asked));
    turns.push({ ...turn, could: [...turn.could].sort(), did: [...turn.did].sort() });
    turn = null;
  };
  const open = (row, owner) => {
    close();
    turn = { id: row.uuid, at: row.timestamp, session: row.sessionId, cwd: row.cwd ?? "", owner, could: new Set(), did: new Set() };
    [last, asked] = ["", false];
  };

  for await (const line of linesOf(path)) {
    if (!line) continue;
    rows += 1;
    known ||= KNOWN.test(line);
    if (!WANTED.test(line)) continue;
    const row = parsed(line);
    if (!row?.uuid || !row.timestamp) continue;
    if (row.type === "attachment") {
      const { type, hookName } = row.attachment ?? {};
      if (!/^hook_/.test(type ?? "")) continue;
      // A hook that runs at the start of a session comes before the first message.
      if (!turn) open(row, false);
      add({ could: ["hook"], did: type === "hook_non_blocking_error" ? [`hook/${hookName ?? "unknown"}-failed`] : [] });
      continue;
    }
    if (!row.message) continue;
    if (!MESSAGE.has(row.type)) {
      if (MESSAGE.has(row.message.role)) return { turns: [], unknown: true };
      continue;
    }
    const blocks = Array.isArray(row.message.content) ? row.message.content : [];
    if (isPrompt(row, blocks)) {
      open(row, !helper);
      continue;
    }
    if (!turn) open(row, false);
    if (row.type === "assistant") {
      const text = textOf(row.message.content).trim();
      if (text) last = text;
      for (const block of blocks) {
        if (block?.type !== "tool_use") continue;
        last = ""; // more work follows, so this text did not end the turn
        calls.set(block.id, { name: block.name, command: block.name === "Bash" ? String(block.input?.command ?? "") : "" });
        if (block.name === "AskUserQuestion") asked = true;
        add({ could: ["tool", "owner"], did: [] });
      }
      continue;
    }
    for (const block of blocks) {
      if (block?.type !== "tool_result") continue;
      const call = calls.get(block.tool_use_id) ?? { name: "unknown", command: "" };
      const text = textOf(block.content);
      if (call.command) add(lint(call.command, text));
      const failed = block.is_error ? failure(call.name, text) : null;
      if (failed) turn.did.add(failed);
    }
  }
  close();
  return { turns, unknown: rows > 0 && !known };
}
