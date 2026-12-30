// Lists the rules that load together in a project, and the faults that a script can prove. It does not judge a rule.

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

const markdownIn = (folder) => (existsSync(folder) ? readdirSync(folder, { recursive: true }).filter((name) => name.endsWith(".md")).sort().map((name) => join(folder, name)) : []);

/** The folder where Claude Code keeps what belongs to a project. */
export const memoryOf = (project, claude) => join(claude, "projects", project.replace(/[^A-Za-z0-9]/g, "-"), "memory");

export function rulesOf(folder, claude) {
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`${folder} is not a folder`);
  const project = realpathSync(folder);
  const above = [];
  for (let at = project; ; at = dirname(at)) {
    above.unshift(at);
    if (at === dirname(at)) break;
  }
  const paths = [
    join(claude, "CLAUDE.md"),
    ...markdownIn(join(claude, "rules")),
    ...above.flatMap((at) => ["CLAUDE.md", "CLAUDE.local.md", "AGENTS.md", ".claude/CLAUDE.md"].map((name) => join(at, name))),
    ...markdownIn(join(project, ".claude", "rules")),
  ];
  const describe = (path) => ({ path, lines: readFileSync(path, "utf8").trimEnd().split("\n").length, changed: statSync(path).mtime.toISOString().slice(0, 10) });
  // Claude Code keeps the memories under the top folder of the repository, so a folder inside it has none of its own.
  const memory = above.map((at) => memoryOf(at, claude)).findLast((path) => existsSync(path)) ?? memoryOf(project, claude);
  const saved = markdownIn(memory);
  const index = join(memory, "MEMORY.md");
  const listed = existsSync(index) ? [...readFileSync(index, "utf8").matchAll(/\]\(([^)#\s]+\.md)\)/g)].map((found) => join(memory, found[1])) : [];
  const topics = saved.filter((path) => path !== index);
  return {
    project,
    files: [...new Set(paths)].filter((path) => existsSync(path)).map(describe),
    memories: saved.map(describe),
    faults: [
      ...listed.filter((path) => !existsSync(path)).map((path) => ({ fault: "the index names a memory that is gone", path })),
      ...topics.filter((path) => !listed.includes(path)).map((path) => ({ fault: "a memory is not in the index", path })),
    ],
  };
}
