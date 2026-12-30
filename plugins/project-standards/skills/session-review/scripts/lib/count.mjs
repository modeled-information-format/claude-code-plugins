// Counts from facts. Sessions count, not events: one bad session must not look like a habit.

import { familyOf } from "./problems.mjs";

/** Every turn once. A resumed session copies the rows of the one before it, so the same turn is in two logs. */
export function merged(files) {
  const turns = new Map();
  for (const path of Object.keys(files).sort()) {
    for (const turn of files[path].turns) {
      const seen = turns.get(turn.id);
      if (!seen) turns.set(turn.id, { ...turn, could: new Set(turn.could), did: new Set(turn.did) });
      else {
        for (const name of turn.could) seen.could.add(name);
        for (const name of turn.did) seen.did.add(name);
      }
    }
  }
  return [...turns.values()];
}

/** For each problem: the sessions, projects, and turns that had it, and the sessions that could have. */
export function problems(turns) {
  const could = new Map();
  const found = new Map();
  for (const turn of turns) {
    for (const family of turn.could) (could.get(family) ?? could.set(family, new Set()).get(family)).add(turn.session);
    for (const name of turn.did) {
      const entry = found.get(name) ?? found.set(name, { sessions: new Set(), projects: new Set(), turns: 0, first: turn.at, last: turn.at }).get(name);
      entry.sessions.add(turn.session);
      entry.projects.add(turn.project);
      entry.turns += 1;
      if (turn.at < entry.first) entry.first = turn.at;
      if (turn.at > entry.last) entry.last = turn.at;
    }
  }
  return [...found]
    .map(([name, entry]) => {
      const eligible = Math.max(could.get(familyOf(name))?.size ?? 0, entry.sessions.size);
      return { name, sessions: entry.sessions.size, eligible, share: entry.sessions.size / eligible, projects: entry.projects.size, turns: entry.turns, first: entry.first, last: entry.last };
    })
    .sort((a, b) => b.projects - a.projects || b.sessions - a.sessions || a.name.localeCompare(b.name));
}
