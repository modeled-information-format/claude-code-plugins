#!/usr/bin/env node
// Advises, and never blocks: keeps the session counts fresh, and tells the owner once about each new problem.
// It does nothing until the owner has run the first scan, because reading someone's session logs is theirs to start.
// Set PROJECT_STANDARDS_REVIEW=off to turn it off.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { noticeOf } from "../skills/session-review/scripts/lib/status.mjs";
import { load, save, stateDir } from "../skills/session-review/scripts/lib/store.mjs";
import { main as sessions } from "../skills/session-review/scripts/sessions.mjs";

const DAY = 86_400_000;
const SCRIPT = fileURLToPath(new URL("../skills/session-review/scripts/sessions.mjs", import.meta.url));

const say = (text) => process.stdout.write(`${JSON.stringify({ systemMessage: text })}\n`);

async function main(env) {
  if (env.PROJECT_STANDARDS_REVIEW === "off" || env.CI || env.CLAUDE_CODE_ENTRYPOINT?.startsWith("sdk")) return;
  const folder = stateDir(undefined, env);
  if (!existsSync(join(folder, "facts.json"))) return;

  const last = load(folder, "last-scan.json", { at: "1970-01-01T00:00:00Z" });
  if (Date.now() - Date.parse(last.at) > DAY) spawn(process.execPath, [SCRIPT, "scan"], { detached: true, stdio: "ignore", env }).unref();

  const { told, failure, checked } = load(folder, "told.json", { told: [] });
  if (checked === last.at) return; // nothing was counted since the last look
  if (last.failed) {
    if (failure !== last.failed) {
      save(folder, "told.json", { told, failure: last.failed, checked: last.at });
      say(`Session review: the last scan failed, so its counts are old. ${last.failed}`);
    }
    return;
  }
  const notice = noticeOf(JSON.parse(await sessions(["status", "--format", "json"])), told);
  save(folder, "told.json", { told: [...new Set([...told, ...(notice?.names ?? [])])], checked: last.at });
  if (notice) say(notice.text);
}

main(process.env).catch((error) => say(`Session review could not run: ${error.message}`));
