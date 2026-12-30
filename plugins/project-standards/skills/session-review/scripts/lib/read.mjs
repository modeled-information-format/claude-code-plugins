// Turns a session log into facts. It keeps names, times, and identifiers, and never the text of a message.

import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

import { ending, failure, lint } from "./problems.mjs";

const KNOWN = new Set(["user", "assistant"]);
const WANTED = /"type":\s*"(?:user|assistant)"|hook_(?:non_blocking|blocking)_error|"hook_success"/;

const textOf = (content) =>
  typeof content === "string" ? content : Array.isArray(content) ? content.map((block) => (typeof block?.text === "string" ? block.text : "")).join("\n") : "";

/** Whether a row is something the owner wrote, and not a tool's result, a summary, or a note from Claude Code. */
function isPrompt(row, blocks) {
  if (row.type !== "user" || row.isMeta || row.isCompactSummary || row.isSidechain) return false;
  if (blocks.some((block) => block?.type === "tool_result")) return false;
  return row.origin ? row.origin.kind === "human" : !/^\s*<(?:task-notification|local-command|command-|system-reminder|bash-)/.test(textOf(row.message.content));
}

/** The turns in one log: for each, what could have gone wrong, and what did. */
export async function turnsOf(path, project) {
  const turns = [];
  const calls = new Map();
  let turn = null;
  let last = "";
  let asked = false;
  let rows = 0;
  let known = 0;
  const helper = path.includes("/subagents/");

  const open = (row, owner) => {
    close();
    turn = { id: row.uuid, at: row.timestamp, session: row.sessionId, project, owner, could: new Set(), did: new Set() };
    [last, asked] = ["", false];
  };
  const close = () => {
    if (!turn) return;
    if (turn.owner) add(ending(last, asked));
    turns.push({ ...turn, could: [...turn.could].sort(), did: [...turn.did].sort() });
    turn = null;
  };
  const add = ({ could, did }) => {
    for (const name of could) turn.could.add(name);
    for (const name of did) turn.did.add(name);
  };

  for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
    if (!line) continue;
    rows += 1;
    if (!WANTED.test(line)) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue; // the last line of a log that is still being written
    }
    if (row.type === "attachment" && turn) {
      const { type, hookName } = row.attachment ?? {};
      if (/^hook_/.test(type ?? "")) add({ could: ["hook"], did: type === "hook_non_blocking_error" ? [`hook/${hookName ?? "unknown"}-failed`] : [] });
      continue;
    }
    if (!KNOWN.has(row.type) || !row.message || !row.uuid || !row.timestamp) continue;
    known += 1;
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
        calls.set(block.id, { name: block.name, command: block.name === "Bash" ? String(block.input?.command ?? "") : "" });
        if (block.name === "AskUserQuestion") asked = true;
        turn.could.add("tool").add("owner");
      }
      continue;
    }
    for (const block of blocks) {
      if (block?.type !== "tool_result") continue;
      const call = calls.get(block.tool_use_id) ?? { name: "unknown", command: "" };
      const text = textOf(block.content);
      if (call.command) add(lint(call.command, text));
      if (block.is_error && call.name !== "Bash") turn.did.add(failure(call.name, text));
    }
  }
  close();
  return { turns, unknown: rows > 20 && known === 0 };
}
