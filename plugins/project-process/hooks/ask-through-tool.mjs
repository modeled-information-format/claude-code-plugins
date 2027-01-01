#!/usr/bin/env node
// Enforces, once for each turn: a question or decision for the owner goes through the question tool, not into text.
// It sends the turn back a single time, so a false alarm costs one step and cannot loop. Claude Code lets a turn end
// when a Stop hook crashes, so this cannot fail closed; anything it cannot read, it lets pass.
// Set PROJECT_STANDARDS_ASK=off to turn it off.

import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TOOL = "AskUserQuestion";
// No space before the mark, so that `a ? b : c` is not a question.
const QUESTION = /[^.!?\uff1f\n]*[^\s.!?\uff1f](?:\?(?=[\s*_)\]]|$)|\uff1f)/;
// What hands a decision over: "that's your call" does, and "I recorded your decision" does not.
const REQUEST = new RegExp(
  [
    String.raw`(?<!\b(?:no|without|any) (?:\w+ )?)(?:decisions?|questions?) for you\b`,
    String.raw`\b(?:needs?|wait(?:s|ing)? (?:for|on)|still|stays|is|are|then|for|(?:that|it)['\u2019]s) your (?:call|decision)\b`,
    String.raw`\*\*your (?:call|decision)(?! (?:is|was|today)\b)[^*\n]*\*\*`,
    String.raw`you need to (?:decide|choose)|let me know (?:if|whether|which|what)|tell me (?:if|whether|which)`,
    String.raw`want me to|would you like|should i\b|do you want|shall i\b`,
  ].join("|"),
  "i",
);

/** The words that ask the owner something, or null. Code, quotations, tables, and links do not count. */
export function asks(message) {
  const text = message
    .replace(/^ *(```|~~~)[\s\S]*?^ *\1/gm, "")
    .replace(/`[^`\n]*`/g, "code")
    .replace(/"[^"\n]*"|\u201c[^\u201d\n]*\u201d/g, "words")
    .replace(/^\s*[>|].*$/gm, "")
    .replace(/https?:\/\/[^\s)]*[^\s).,!?*_\]]/g, "link");
  const found = QUESTION.exec(text) ?? REQUEST.exec(text);
  return found ? found[0].trim().slice(0, 160) : null;
}

/** What the current turn did: whether it used the question tool, and whether anyone is there to answer. */
export function turnOf(transcript) {
  let turn = { asked: false, attended: true };
  for (const line of transcript.split("\n")) {
    if (!line.startsWith("{")) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (row.isSidechain || row.isCompactSummary) continue;
    const content = Array.isArray(row.message?.content) ? row.message.content : [];
    if (row.type === "user" && !row.isMeta && !content.some((block) => block.type === "tool_result")) {
      turn = { asked: false, attended: !String(row.entrypoint ?? "").startsWith("sdk") };
    }
    if (row.type === "assistant" && content.some((block) => block.type === "tool_use" && block.name === TOOL)) turn.asked = true;
  }
  return turn;
}

/** The answer to Claude Code: null lets the turn end. */
export function decide(input, transcript) {
  if (input.stop_hook_active || typeof input.last_assistant_message !== "string") return null;
  const words = asks(input.last_assistant_message);
  if (!words) return null;
  const turn = turnOf(transcript);
  if (turn.asked || !turn.attended) return null;
  return {
    decision: "block",
    reason:
      `Your message asks the owner something in text: "${words}". Ask it with ${TOOL}, one question for each decision, ` +
      `with your recommendation first. If it is not a question for the owner, or ${TOOL} is not available, end the turn without repeating the message.`,
  };
}

function main() {
  if (process.env.PROJECT_STANDARDS_ASK === "off" || process.env.CI) return;
  try {
    const input = JSON.parse(readFileSync(0, "utf8"));
    const answer = decide(input, readFileSync(input.transcript_path, "utf8"));
    if (answer) process.stdout.write(`${JSON.stringify(answer)}\n`);
  } catch (error) {
    process.stderr.write(`ask-through-tool: let the turn end, because its input could not be read: ${error.message}\n`);
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
