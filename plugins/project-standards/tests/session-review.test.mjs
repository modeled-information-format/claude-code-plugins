// The session counter, its hook, and what it keeps. Every session here is invented.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { asks as hookAsks } from "../../project-process/hooks/ask-through-tool.mjs";
import { asks } from "../skills/session-review/scripts/lib/asks.mjs";
import { failure, lint } from "../skills/session-review/scripts/lib/problems.mjs";
import { memoryOf } from "../skills/session-review/scripts/lib/rules.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const SCRIPT = join(root, "skills/session-review/scripts/sessions.mjs");
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const NESTED = "error: this block is too nested\n  = help: https://rust-lang.github.io/rust-clippy/master/index.html#excessive_nesting";

/** The rows of one session: a prompt, a command with its output, and a closing message. */
function session(id, { at = ago(1), command = "cargo clippy", output = "ok", closing = "The tide table is done.", more = [] } = {}) {
  const row = (n, type, content, extra = {}) => ({ type, uuid: `${id}-${n}`, timestamp: at, sessionId: id, message: { content }, ...extra });
  return [
    row(1, "user", "Please fix the secret harbor table", { origin: { kind: "human" } }),
    row(2, "assistant", [{ type: "tool_use", id: `${id}-t`, name: "Bash", input: { command } }]),
    row(3, "user", [{ type: "tool_result", tool_use_id: `${id}-t`, content: [{ type: "text", text: output }] }]),
    ...more,
    row(4, "assistant", [{ type: "text", text: closing }]),
  ];
}

function home(t) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "review-")));
  t.after(() => rmSync(folder, { recursive: true }));
  const logs = join(folder, ".claude/projects");
  mkdirSync(logs, { recursive: true });
  const env = { PATH: process.env.PATH, HOME: folder, XDG_STATE_HOME: join(folder, "state"), ...(process.env.NODE_V8_COVERAGE && { NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE }) };
  const state = join(folder, "state/session-review");
  const call = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env });
  return {
    folder,
    state,
    call,
    write(path, rows) {
      mkdirSync(dirname(join(logs, path)), { recursive: true });
      writeFileSync(join(logs, path), rows.map((row) => (typeof row === "string" ? row : JSON.stringify(row))).join("\n"));
      return join(logs, path);
    },
    json(...args) {
      const run = call(...args, "--format", "json");
      assert.equal(run.status, 0, run.stderr);
      return JSON.parse(run.stdout);
    },
    hook(more = {}) {
      const { command } = JSON.parse(readFileSync(join(root, "hooks/hooks.json"), "utf8")).hooks.SessionStart[0].hooks[0];
      const run = spawnSync("sh", ["-c", command], { encoding: "utf8", env: { ...env, CLAUDE_PLUGIN_ROOT: root, ...more }, input: "{}" });
      assert.equal(run.status, 0, run.stderr);
      return run.stdout ? JSON.parse(run.stdout).systemMessage : null;
    },
  };
}

/** Three projects with the same broken lint rule. */
function threeProjects(it, options = {}) {
  for (const name of ["dover", "leith", "wick"]) it.write(`-src-${name}/${name}.jsonl`, session(name, { output: NESTED, ...options }));
}
const named = (rows, name) => rows.find((row) => row.name === name);

test("two scans give the same counts, and the second reads nothing", (t) => {
  const it = home(t);
  threeProjects(it);
  assert.equal(it.json("scan").read, 3);
  const first = it.json("list").problems;
  assert.deepEqual(it.json("scan"), { read: 0, unchanged: 3, kept: 0 });
  assert.deepEqual(it.json("list").problems, first);
  assert.equal(named(first, "clippy/excessive_nesting").sessions, 3);
});

test("a resumed session, which copies the earlier rows, counts once", (t) => {
  const it = home(t);
  const rows = session("dover", { output: NESTED });
  it.write("-src-dover/a.jsonl", rows);
  it.write("-src-dover/b.jsonl", rows);
  it.json("scan");
  const row = named(it.json("list", "--all").problems, "clippy/excessive_nesting");
  assert.deepEqual([row.sessions, row.turns, row.eligible], [1, 1, 1]);
});

test("a changed log is read again, and the counts of a deleted one stay", (t) => {
  const it = home(t);
  const path = it.write("-src-dover/a.jsonl", session("dover"));
  it.json("scan");
  appendFileSync(path, `\n${session("leith", { output: NESTED }).map((row) => JSON.stringify(row)).join("\n")}\n{"type":"assistant","half`);
  assert.equal(it.json("scan").read, 1);
  assert.equal(named(it.json("list", "--all").problems, "clippy/excessive_nesting").sessions, 1);
  rmSync(path);
  assert.equal(it.json("scan").kept, 1);
  assert.equal(it.json("list", "--all").sessions, 2);
});

test("a resumed session gives the same counts whatever the files are called", (t) => {
  const counts = [["a", "b"], ["b", "a"]].map(([first, second]) => {
    const it = home(t);
    const rows = session("dover", { output: NESTED });
    it.write(`-src-dover/${first}.jsonl`, rows);
    it.write(`-src-dover/${second}.jsonl`, [...rows.map((row) => ({ ...row, sessionId: "resumed" })), ...session("later", { output: NESTED }).map((row) => ({ ...row, sessionId: "resumed" }))]);
    it.json("scan");
    const { sessions, eligible, turns } = named(it.json("list", "--all").problems, "clippy/excessive_nesting");
    return { sessions, eligible, turns };
  });
  assert.deepEqual(counts, Array(2).fill({ sessions: 1, eligible: 1, turns: 2 }));
});

test("where names the folders, so that the rules there can be read", (t) => {
  const it = home(t);
  it.write("-src-dover/a.jsonl", session("dover", { output: NESTED }).map((row) => ({ ...row, cwd: "/src/dover" })));
  it.json("scan");
  assert.deepEqual(it.json("where", "clippy/excessive_nesting").folders, [{ folder: "/src/dover", sessions: 1 }]);
  assert.match(it.call("where", "clippy/excessive_nesting").stdout, /1 sessions {2}\/src\/dover/);
});

test("a hook that fails before the first message is counted", (t) => {
  const it = home(t);
  const early = { type: "attachment", uuid: "h", timestamp: ago(1), sessionId: "dover", attachment: { type: "hook_non_blocking_error", hookName: "SessionStart:startup" } };
  it.write("-src-dover/a.jsonl", [early, ...session("dover")]);
  it.json("scan");
  assert.equal(named(it.json("list", "--all").problems, "hook/SessionStart:startup-failed").sessions, 1);
});

test("a turn that is still running is not judged, and a line separator inside a text is kept", (t) => {
  const it = home(t);
  const more = [{ type: "assistant", uuid: "w", timestamp: ago(1), sessionId: "dover", message: { content: [{ type: "text", text: "Should I open it?" }, { type: "tool_use", id: "w", name: "Read", input: {} }] } }];
  it.write("-src-dover/a.jsonl", session("dover", { output: `one\u2028two\n${NESTED}`, more }).slice(0, -1));
  it.json("scan");
  assert.deepEqual(it.json("list", "--all").problems.map((row) => row.name), ["clippy/excessive_nesting"]);
});

test("a log without messages passes, one with a renamed row stops, and other files are not logs", (t) => {
  const it = home(t);
  it.write("-src-dover/a.jsonl", Array.from({ length: 30 }, () => ({ type: "file-history-snapshot" })));
  it.write("-src-dover/work/table.jsonl", [{ tide: 1 }]);
  it.write("-private-tmp/a.jsonl", session("temporary"));
  assert.equal(it.json("scan").read, 1);
  const path = it.write("-src-dover/b.jsonl", session("dover").map((row) => ({ ...row, type: row.type === "assistant" ? "model" : row.type, message: { role: row.type, ...row.message } })));
  assert.ok(it.call("scan").stderr.includes(path));
});

test("a first scan that failed is named by status, and its logs folder is kept for the next scan", (t) => {
  const it = home(t);
  const other = join(it.folder, "elsewhere");
  mkdirSync(join(other, "-src-hull"), { recursive: true });
  const path = join(other, "-src-hull/a.jsonl");
  writeFileSync(path, '{"kind":"new"}');
  assert.equal(it.call("scan", "--logs", other).status, 1);
  assert.match(it.call("status").stderr, /The last scan failed: .*a\.jsonl/);
  writeFileSync(path, session("hull").map((row) => JSON.stringify(row)).join("\n"));
  it.json("scan", "--logs", other);
  assert.deepEqual(it.json("scan"), { read: 0, unchanged: 1, kept: 0 });
});

test("logs are read again when the detectors have changed", (t) => {
  const it = home(t);
  threeProjects(it);
  it.json("scan");
  const file = join(it.state, "facts.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), detectors: 0 }));
  assert.equal(it.json("scan").read, 3);
});

test("an unknown format stops the scan, names the file, and shows in the next status", (t) => {
  const it = home(t);
  threeProjects(it);
  it.json("scan");
  const path = it.write("-src-hull/new.jsonl", Array.from({ length: 30 }, () => ({ kind: "assistant-v9", body: "?" })));
  const run = it.call("scan");
  assert.equal(run.status, 1);
  assert.ok(run.stderr.includes(path));
  assert.ok(it.json("status").failed.includes(path));
  assert.match(it.call("status").stdout, /The last scan FAILED/);
  assert.match(it.hook(), /last scan failed/);
  assert.equal(it.hook(), null);
});

test("nothing that anyone wrote is stored", (t) => {
  const it = home(t);
  it.write("-src-dover/a.jsonl", session("dover", { output: `${NESTED} at secret harbor`, closing: "Should I open the secret harbor?" }));
  it.json("scan");
  for (const name of readdirSync(it.state)) assert.doesNotMatch(readFileSync(join(it.state, name), "utf8"), /secret|cargo/, name);
  assert.ok(named(it.json("list", "--all").problems, "ask/question-in-text"));
});

test("a question through the tool is not a question in text", (t) => {
  const it = home(t);
  const more = [{ type: "assistant", uuid: "q", timestamp: ago(1), sessionId: "dover", message: { content: [{ type: "tool_use", id: "q", name: "AskUserQuestion", input: {} }] } }];
  it.write("-src-dover/a.jsonl", session("dover", { closing: "Should I open it?", more }));
  it.json("scan");
  assert.equal(named(it.json("list", "--all").problems, "ask/question-in-text"), undefined);
});

test("reading a file that quotes a lint message is not breaking the rule", () => {
  for (const command of ["cat notes.md", "cd /x && cat notes.md", "git -C /x diff", "gh pr view 3 | head"]) assert.deepEqual(lint(command, NESTED), { could: [], did: [] }, command);
  assert.deepEqual(lint("grep -c x f; cargo clippy 2>&1 | tail", NESTED).did, ["clippy/excessive_nesting"]);
  assert.deepEqual(lint("./report", "  1:2  error  said the owner  secretword").did, []);
  assert.deepEqual(lint("npm run lint", "  1:2  error  'a' is not defined  no-undef\n\n\u2716 1 problem").did, ["eslint/no-undef"]);
  assert.deepEqual(lint("ruff check", "F401 [*] `os` imported but unused\n --> a.py:1:8").did, ["ruff/F401"]);
  assert.deepEqual(lint("just check", NESTED).did, ["clippy/excessive_nesting"]);
  assert.deepEqual(lint("npx tsc", "a.ts(1,2): error TS2345: no").did, ["tsc/TS2345"]);
  assert.deepEqual(lint("npx eslint .", "  1:2  error  'a' is not defined  no-undef").did, ["eslint/no-undef"]);
  assert.deepEqual(lint("npm test", "fine"), { could: [], did: [] });
});

test("a tool that the owner stopped is told apart from one that failed", () => {
  assert.equal(failure("Edit", "The user doesn't want to proceed with this tool use."), "owner/stopped-a-tool");
  assert.equal(failure("Bash", "[Request interrupted by user for tool use]"), "owner/stopped-a-tool");
  assert.equal(failure("Edit", "String not found"), "tool/Edit-failed");
  assert.equal(failure("Bash", "Exit code 1"), null);
});

test("temporary folders, and what the owner keeps separate, are left out", (t) => {
  const it = home(t);
  threeProjects(it);
  it.write("-private-tmp-x/a.jsonl", session("temporary", { output: NESTED }));
  it.write("-src-worktrees-ACME-fix/a.jsonl", session("acme", { output: NESTED }));
  it.json("scan");
  assert.equal(it.json("list").sessions, 4);
  assert.deepEqual(it.json("separate", "acme").separate, ["acme"]);
  assert.equal(it.json("list").sessions, 3);
  assert.equal(it.json("list", "--only", "acme").sessions, 1);
});

test("status reports a failing hook, and a problem in three projects", (t) => {
  const it = home(t);
  const broken = (id) => [{ type: "attachment", uuid: `${id}-h`, timestamp: ago(1), sessionId: id, attachment: { type: "hook_non_blocking_error", hookName: "PostToolUse:Write" } }];
  for (const name of ["dover", "leith", "wick"]) it.write(`-src-${name}/a.jsonl`, session(name, { output: NESTED, more: broken(name) }));
  it.json("scan");
  const status = it.json("status");
  assert.deepEqual(status.hooks.map((row) => row.name), ["hook/PostToolUse:Write-failed"]);
  assert.deepEqual(status.undecided.map((row) => row.name), ["clippy/excessive_nesting"]);
  assert.match(it.call("status").stdout, /3 of 3 sessions\s+3 projects {2}clippy\/excessive_nesting/);
});

test("compiler errors are listed and never raised", (t) => {
  const it = home(t);
  threeProjects(it, { command: "npx tsc", output: "a.ts(1,2): error TS2345: no" });
  it.json("scan");
  assert.equal(named(it.json("list").problems, "tsc/TS2345").sessions, 3);
  assert.deepEqual(it.json("status").undecided, []);
});

test("a fix keeps the old file, and status compares before with since", (t) => {
  const it = home(t);
  threeProjects(it, { at: ago(5) });
  it.json("scan");
  const rule = join(it.folder, "CLAUDE.md");
  writeFileSync(rule, "Nest as deep as you like.\n");
  const { kept } = it.json("record", "clippy/excessive_nesting", "fixed", "--note", "removed the line", "--old", rule);
  writeFileSync(rule, "");
  assert.equal(readFileSync(kept[0].copy, "utf8"), "Nest as deep as you like.\n");
  const later = new Date(Date.now() + 1000).toISOString();
  it.write("-src-hull/a.jsonl", session("hull", { at: later }));
  it.write("-src-ayr/a.jsonl", session("ayr", { at: later, output: NESTED }));
  it.json("scan");
  const { controls, undecided } = it.json("status");
  assert.deepEqual([controls[0].before, controls[0].after], [{ sessions: 3, eligible: 3 }, { sessions: 1, eligible: 2 }]);
  assert.deepEqual(undecided, []);
  assert.match(it.call("status").stdout, /3 of 3 before, 1 of 2 since/);
  assert.match(it.call("record", "clippy/exessive_nesting", "fixed", "--note", "x").stderr, /no session had the problem/);
  it.json("record", "rule/tides", "fixed", "--note", "repeated another");
  assert.equal(it.json("status").controls.length, 1);
  it.json("record", "clippy/excessive_nesting", "reopened", "--note", "it did not help");
  assert.equal(it.json("status").undecided.length, 1);
});

test("the hook does nothing before the first scan, then tells each problem once", (t) => {
  const it = home(t);
  threeProjects(it);
  assert.equal(it.hook(), null);
  assert.ok(!existsSync(it.state));
  it.json("scan");
  assert.equal(it.hook({ PROJECT_STANDARDS_REVIEW: "off" }), null);
  assert.equal(it.hook({ CLAUDE_CODE_ENTRYPOINT: "sdk-cli" }), null);
  assert.match(it.hook(), /1 problem\(s\) repeat across projects.*clippy\/excessive_nesting/);
  assert.equal(it.hook(), null);
});

test("the hook starts a scan when the last one is over a day old", async (t) => {
  const it = home(t);
  threeProjects(it);
  it.json("scan");
  const file = join(it.state, "last-scan.json");
  writeFileSync(file, JSON.stringify({ version: 1, at: ago(2) }));
  it.hook();
  for (let tries = 0; tries < 100 && JSON.parse(readFileSync(file, "utf8")).at < ago(1); tries += 1) await new Promise((done) => setTimeout(done, 50));
  assert.ok(JSON.parse(readFileSync(file, "utf8")).at > ago(1));
});

test("the hook says so when it cannot read what it kept", (t) => {
  const it = home(t);
  mkdirSync(it.state, { recursive: true });
  writeFileSync(join(it.state, "facts.json"), '{"version":99}');
  writeFileSync(join(it.state, "last-scan.json"), JSON.stringify({ version: 1, at: ago(0) }));
  assert.match(it.hook(), /could not run: .*version 99/);
});

test("one scan runs at a time, and a lock that was left behind is taken over", (t) => {
  const it = home(t);
  threeProjects(it);
  mkdirSync(it.state, { recursive: true });
  const lock = join(it.state, "scan.lock");
  writeFileSync(lock, String(process.pid));
  assert.match(it.call("scan").stderr, /another scan is running/);
  assert.ok(existsSync(lock));
  utimesSync(lock, new Date(0), new Date(0));
  assert.equal(it.json("scan").read, 3);
  assert.ok(!existsSync(lock));
  writeFileSync(lock, String(spawnSync("true").pid));
  assert.match(it.json("status").failed, /stopped before it finished/);
  assert.equal(it.json("scan").unchanged, 3);
  assert.equal(it.json("status").failed, null);
});

test("rules lists what loads, from the home folder down, and the faults in the memory index", (t) => {
  const it = home(t);
  const project = join(it.folder, "work/tidepool");
  const files = { ".claude/CLAUDE.md": "a", "work/CLAUDE.md": "b", "work/tidepool/AGENTS.md": "c\nd", "work/tidepool/.claude/rules/one.md": "e" };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(it.folder, path)), { recursive: true });
    writeFileSync(join(it.folder, path), `${text}\n`);
  }
  const memory = memoryOf(project, join(it.folder, ".claude"));
  mkdirSync(memory, { recursive: true });
  writeFileSync(join(memory, "MEMORY.md"), "- [Gone](gone.md): x\n- [Here](here.md): y\n");
  for (const name of ["here.md", "lost.md"]) writeFileSync(join(memory, name), "text\n");
  const found = it.json("rules", project);
  assert.deepEqual(found.files.map((file) => file.path.slice(it.folder.length + 1)), Object.keys(files));
  assert.equal(found.files[2].lines, 2);
  assert.deepEqual(found.memories.map((file) => file.path), ["MEMORY.md", "here.md", "lost.md"].map((name) => join(memory, name)));
  mkdirSync(join(project, "src"));
  assert.equal(it.json("rules", join(project, "src")).memories.length, 3);
  assert.equal(it.call("rules", join(project, "gone")).status, 1);
  assert.deepEqual(found.faults.map((entry) => entry.path), [join(memory, "gone.md"), join(memory, "lost.md")]);
  assert.match(it.call("rules", project).stdout, /a memory is not in the index/);
});

test("wrong use exits with 2 and says what is needed", (t) => {
  const it = home(t);
  for (const args of [[], ["guess"], ["list", "--wrong"], ["scan", "--format", "xml"], ["record", "a/b", "maybe"], ["record", "a/b", "fixed"], ["separate"], ["where"]]) assert.equal(it.call(...args).status, 2, args.join(" "));
  assert.equal(it.call("--help").status, 0);
  const early = it.call("status");
  assert.equal(early.status, 1);
  assert.match(early.stderr, /run scan first/);
});

test("the count of questions in text uses the same words as the question hook", () => {
  for (const text of ["Should I publish it?", "It is your call.", "Let me know which one fits.", "The table is ready.", "Run `tides --port?` next.", "> Which port?", "I recorded your decision in the notes."])
    assert.equal(asks(text), hookAsks(text), text);
  const body = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const rule = (path, from, to) => body(path).split(from)[1].split(to)[0].trim();
  assert.equal(
    rule("../skills/session-review/scripts/lib/asks.mjs", "// No space before", "\n}\n"),
    rule("../../project-process/hooks/ask-through-tool.mjs", "// No space before", "\n}\n"),
  );
});
