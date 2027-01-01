#!/usr/bin/env node
import { addEntry, listEntries, pruneEntries, countTags } from "./log.mjs";
import { exportEntries } from "./export.mjs";
import { limitFrom } from "./settings.mjs";
import { Refused, StoreError, UsageError } from "./errors.mjs";

const HELP = `usage: harbor COMMAND [options]

  add TEXT [--tag TAG]... [--at DATE]        write an entry
  list [--tag TAG] [--since DATE] [--limit N]
  export --format csv|json [--out FILE] [--force]
  prune --before DATE [--yes]                remove old entries
  stats                                      count the entries of each tag
`;

function parse(args) {
  const options = { words: [], tag: [] };
  const flags = { "--tag": "tag", "--at": "at", "--since": "since", "--limit": "limit", "--format": "format", "--out": "out", "--before": "before" };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--yes" || arg === "--force") options[arg.slice(2)] = true;
    else if (flags[arg] === "tag") options.tag.push(args[(index += 1)]);
    else if (flags[arg]) options[flags[arg]] = args[(index += 1)];
    else if (arg.startsWith("--")) throw new UsageError(`unknown option ${arg}`);
    else options.words.push(arg);
  }
  return options;
}

function run([command, ...rest]) {
  if (command === undefined || command === "--help") return HELP.trimEnd();
  const options = parse(rest);
  if (command === "add") return addEntry(options.words.join(" "), options.tag, options.at);
  if (command === "list") return listEntries({ tag: options.tag[0], since: options.since, limit: limitFrom(options.limit) });
  if (command === "export") return exportEntries(options);
  if (command === "prune") return pruneEntries(options.before, options.yes === true);
  if (command === "stats") return countTags();
  throw new UsageError(`unknown command ${command}`);
}

try {
  console.log(run(process.argv.slice(2)));
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exitCode = error instanceof UsageError ? 2 : error instanceof Refused ? 3 : error instanceof StoreError ? 4 : 70;
}
