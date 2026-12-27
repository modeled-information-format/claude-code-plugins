// Invented repositories, on disk and in Git, for the tests of the project-docs script.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { main } from "../skills/project-docs/scripts/lib/cli.mjs";

export const NOW = new Date("2026-03-01T12:00:00Z");
const ID = "7b3c1e90-5a2f-4c8d-9e10-2f6a4b8c1d";
let count = 10;

/** A page with valid MIF front matter. */
export const page = (body, more = "", type = "semantic") => `---\nid: ${ID}${(count += 1)}\ntype: ${type}\ncreated: 2026-01-01\n${more}---\n\n${body}`;

export function put(root, files) {
  for (const [path, text] of Object.entries(files)) {
    if (text === null) rmSync(join(root, path));
    else {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
  }
}

export function git(root, ...args) {
  return execFileSync("git", ["-C", root, "-c", "user.name=ana", "-c", "user.email=ana@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

export function commit(root, files = {}) {
  put(root, files);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "work");
}

/** A committed repository in a temporary folder that the test removes. */
export function repository(t, files) {
  const folder = mkdtempSync(join(tmpdir(), "project-docs-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const root = join(folder, "tidepool");
  mkdirSync(root);
  git(root, "init", "-q", "-b", "main");
  commit(root, files);
  return { root, folder };
}

/** Run a command as a program would, and give back what it said. */
export function run(...args) {
  const said = { out: "", err: "" };
  const stream = (name) => ({ isTTY: false, write: (text) => (said[name] += text) });
  const code = main(args, { stdout: stream("out"), stderr: stream("err"), now: NOW });
  const read = (text) => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };
  return { code, ...said, json: read(said.out), error: read(said.err) };
}
