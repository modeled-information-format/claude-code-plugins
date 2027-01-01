// The tool's memory: what it read, what it found, and which controls are in place.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const VERSION = 1;

export function stateDir(given, env = process.env) {
  return given ?? join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "session-review");
}

/** Where Claude Code keeps its own files. */
export const claudeDir = (env = process.env) => env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");

export function load(folder, name, empty) {
  let text;
  try {
    text = readFileSync(join(folder, name), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return empty;
    throw error;
  }
  const value = JSON.parse(text);
  if (value.version !== VERSION) throw new Error(`${join(folder, name)} has version ${value.version}, and this tool reads version ${VERSION}`);
  return value;
}

/** Writes beside the old file and then swaps, so that a stopped run leaves the old one whole. */
export function save(folder, name, value) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const path = join(folder, name);
  writeFileSync(`${path}.new`, JSON.stringify({ version: VERSION, ...value }), { mode: 0o600 });
  renameSync(`${path}.new`, path);
}
