// The hook that sends a question in text back to the question tool.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { asks } from "../hooks/ask-through-tool.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const prompt = (text, more = {}) => ({ type: "user", entrypoint: "cli", message: { content: text }, ...more });
const tool = (name) => ({ type: "assistant", message: { content: [{ type: "tool_use", name }] } });
const result = { type: "user", message: { content: [{ type: "tool_result", content: "ok" }] } };

function stop(t, message, rows, { env = {}, input = {} } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "ask-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const path = join(folder, "session.jsonl");
  writeFileSync(path, rows.map((row) => (typeof row === "string" ? row : JSON.stringify(row))).join("\n"));
  const { command } = JSON.parse(readFileSync(join(root, "hooks/hooks.json"), "utf8")).hooks.Stop[0].hooks[0];
  const run = spawnSync("sh", ["-c", command], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, CLAUDE_PLUGIN_ROOT: root, ...env },
    input: JSON.stringify({ transcript_path: path, stop_hook_active: false, last_assistant_message: message, ...input }),
  });
  assert.equal(run.status, 0, run.stderr);
  return { answer: run.stdout ? JSON.parse(run.stdout) : null, stderr: run.stderr };
}

test("a question in text is sent back, and the reason quotes it", (t) => {
  const { answer } = stop(t, "The tide table is ready. Should I publish it?", [prompt("make a table"), tool("Bash"), result]);
  assert.equal(answer.decision, "block");
  assert.match(answer.reason, /"Should I publish it\?"/);
  assert.match(answer.reason, /AskUserQuestion/);
});

test("a decision without a question mark is sent back too", () => {
  for (const text of ["**Decisions for you**\n1. The port", "Let me know which one fits.", "It is your call.", "**Your decision:** the port", "Task 8 still needs your decision.", "That\u2019s your call."])
    assert.ok(asks(text), text);
});

test("a question is found beside a link, code, a quotation, or a closing mark", () => {
  for (const text of [
    "Is the right page https://example.com/tides?",
    "Which fits, [A](https://a.example)?",
    "Should we run `tides`?",
    'Do we keep "Dover"?',
    "_Which port?_",
    "[Which port?]",
    "Which port\uff1f",
  ])
    assert.ok(asks(text), text);
});

test("a report, and a question in code, a quotation, a table, or a link, passes", () => {
  for (const text of [
    "The table is ready.",
    "Run `tides --port?` next.",
    "```\nwhich port?\n```",
    'The prompt says "Which port?" now.',
    "The label is \u201cWhich port?\u201d now.",
    "> Which port?",
    "| Which port? | Dover |",
    "See https://example.com/tides?port=dover for more.",
    "~~~\nwhich port?\n~~~",
    "    const port = given ? given : 80;",
    "There are no decisions for you.",
    "It ended without any open questions for you.",
    "your call to `parse()` fails",
    "I recorded your decision in the notes.",
    "**Your decision is in the specs:** one port.",
  ])
    assert.equal(asks(text), null, text);
});

test("a turn that used the question tool passes, and an earlier turn that used it does not count", (t) => {
  const message = "Which port do you want?";
  assert.equal(stop(t, message, [prompt("go"), tool("AskUserQuestion"), result]).answer, null);
  assert.ok(stop(t, message, [prompt("go"), tool("AskUserQuestion"), result, prompt("next")]).answer);
});

test("rows from a helper, from Claude Code itself, and rows that cannot be read do not change the turn", (t) => {
  const helper = { ...tool("AskUserQuestion"), isSidechain: true };
  assert.ok(stop(t, "Which port?", [prompt("go"), helper, "{broken", "", { type: "system" }]).answer);
  assert.equal(stop(t, "Which port?", [prompt("go"), tool("AskUserQuestion"), prompt("note", { isMeta: true })]).answer, null);
});

test("a summary of a long session does not hide that the tool was used", (t) => {
  const summary = prompt("so far", { isCompactSummary: true });
  assert.equal(stop(t, "Which port?", [prompt("go"), tool("AskUserQuestion"), result, summary]).answer, null);
});

test("a turn is sent back only once", (t) => {
  assert.equal(stop(t, "Which port?", [prompt("go")], { input: { stop_hook_active: true } }).answer, null);
});

test("a run with nobody there to answer passes", (t) => {
  assert.equal(stop(t, "Which port?", [prompt("go", { entrypoint: "sdk-cli" })]).answer, null);
  assert.equal(stop(t, "Which port?", [prompt("go")], { env: { CI: "true" } }).answer, null);
});

test("the owner can turn it off", (t) => {
  assert.equal(stop(t, "Which port?", [prompt("go")], { env: { PROJECT_STANDARDS_ASK: "off" } }).answer, null);
});

test("input that cannot be read lets the turn end and says why", (t) => {
  const { answer, stderr } = stop(t, "Which port?", [prompt("go")], { input: { transcript_path: "/nowhere/session.jsonl" } });
  assert.equal(answer, null);
  assert.match(stderr, /let the turn end/);
  assert.equal(stop(t, undefined, [prompt("go")]).answer, null);
});
