// Counts from facts. Sessions count, not events: one bad session must not look like a habit.

import { familyOf } from "./problems.mjs";

/**
 * Every turn once, under one name for its session. A resumed session copies the turns of the one before it,
 * so logs that share a turn are the same piece of work, and count as one session whatever their files are called.
 */
export function merged(files) {
  const parent = new Map();
  const find = (id) => {
    let at = id;
    while (parent.has(at)) at = parent.get(at);
    return at;
  };
  const join = (a, b) => {
    const [first, second] = [find(a), find(b)].sort();
    if (first !== second) parent.set(second, first);
  };
  const turns = new Map();
  for (const path of Object.keys(files).sort()) {
    const { project, folder } = files[path];
    for (const turn of files[path].turns) {
      const seen = turns.get(turn.id);
      if (!seen) {
        turns.set(turn.id, { ...turn, project, folder, could: new Set(turn.could), did: new Set(turn.did) });
        continue;
      }
      join(seen.session, turn.session);
      for (const name of turn.could) seen.could.add(name);
      for (const name of turn.did) seen.did.add(name);
    }
  }
  return [...turns.values()].map((turn) => ({ ...turn, session: find(turn.session) }));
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
      const eligible = could.get(familyOf(name))?.size ?? entry.sessions.size;
      return { name, sessions: entry.sessions.size, eligible, share: entry.sessions.size / eligible, projects: entry.projects.size, turns: entry.turns, first: entry.first, last: entry.last };
    })
    .sort((a, b) => b.projects - a.projects || b.sessions - a.sessions || a.name.localeCompare(b.name));
}

/** The folders where one problem happened, with the most sessions first. */
export function foldersOf(turns, name) {
  const folders = new Map();
  for (const turn of turns) if (turn.did.has(name)) (folders.get(turn.cwd) ?? folders.set(turn.cwd, new Set()).get(turn.cwd)).add(turn.session);
  return [...folders].map(([folder, sessions]) => ({ folder, sessions: sessions.size })).sort((a, b) => b.sessions - a.sessions || a.folder.localeCompare(b.folder));
}
