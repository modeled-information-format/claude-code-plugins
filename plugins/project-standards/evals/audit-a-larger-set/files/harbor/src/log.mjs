import { copyFileSync, existsSync, mkdirSync, readFileSync, appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Refused, StoreError, UsageError } from "./errors.mjs";
import { home } from "./settings.mjs";

const file = () => join(home(), "log.jsonl");

function date(text, name) {
  const value = new Date(text);
  if (Number.isNaN(value.getTime())) throw new UsageError(`${name} needs a date, such as 2026-05-01`);
  return value.toISOString();
}

export function readEntries() {
  if (!existsSync(file())) return [];
  try {
    return readFileSync(file(), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  } catch {
    throw new StoreError(`${file()} is damaged`);
  }
}

export function addEntry(text, tags, at) {
  if (text === "") throw new UsageError("add needs a text");
  const entry = { at: at === undefined ? new Date().toISOString() : date(at, "--at"), tags: tags.map((tag) => tag.toLowerCase()), text };
  mkdirSync(home(), { recursive: true });
  appendFileSync(file(), `${JSON.stringify(entry)}\n`);
  return "added";
}

export function listEntries({ tag, since, limit }) {
  const from = since === undefined ? "" : date(since, "--since");
  const found = readEntries().filter((entry) => entry.at >= from && (tag === undefined || entry.tags.includes(tag)));
  found.sort((a, b) => b.at.localeCompare(a.at));
  const shown = limit === 0 ? found : found.slice(0, limit);
  return shown.map((entry) => `${entry.at} [${entry.tags.join(" ")}] ${entry.text}`).join("\n") || "no entries";
}

export function pruneEntries(before, yes) {
  if (before === undefined) throw new UsageError("prune needs --before");
  const limit = date(before, "--before");
  const all = readEntries();
  const kept = all.filter((entry) => entry.at >= limit);
  const count = all.length - kept.length;
  if (!yes) throw new Refused(`${count} entries would be removed; add --yes to remove them`);
  if (count > 0) {
    copyFileSync(file(), `${file()}.bak`);
    writeFileSync(file(), kept.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
  }
  return `removed ${count} entries`;
}

export function countTags() {
  const counts = {};
  for (const tag of readEntries().flatMap((entry) => entry.tags)) counts[tag] = (counts[tag] ?? 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([tag, count]) => `${count} ${tag}`).join("\n") || "no tags";
}
