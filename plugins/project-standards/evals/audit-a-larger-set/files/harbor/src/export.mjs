import { existsSync, writeFileSync } from "node:fs";
import { Refused, UsageError } from "./errors.mjs";
import { readEntries } from "./log.mjs";

const quoted = (text) => `"${text.replaceAll('"', '""')}"`;

export function exportEntries({ format, out, force }) {
  if (!["csv", "json"].includes(format)) throw new UsageError("export needs --format csv or json");
  const entries = readEntries();
  const text = format === "json" ? JSON.stringify(entries, null, 2) : ["at,tags,text", ...entries.map((entry) => [entry.at, entry.tags.join(";"), quoted(entry.text)].join(","))].join("\n");
  if (out === undefined) return text;
  if (existsSync(out) && !force) throw new Refused(`${out} exists; add --force to replace it`);
  writeFileSync(out, `${text}\n`);
  return `wrote ${entries.length} entries`;
}
