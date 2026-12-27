// A rebase gives commits new names. This keeps track of which commit became which, so that
// what a pass read, and which fixes are in, can still be told. No files, no Git.

import { createHash } from "node:crypto";

/**
 * A commit's change as one hash: the same after a rebase that only moved it. Line numbers and
 * the names of blobs are left out. Unlike `git patch-id`, it sees a change of white space.
 */
export function printOf(patch) {
  const lines = patch.split("\n").filter((line) => !line.startsWith("index ")).map((line) => (line.startsWith("@@ ") ? "@@" : line));
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

/**
 * Pair commits that left a branch with those that took their place. Each commit is
 * `{ id, print, origin }`, where `origin` is its author, date, and message, which a rebase
 * keeps, and `print` is null for a commit without a change of its own. `same` holds the
 * pairs with the same change, `changed` those whose change became another one, as after a
 * conflict, and `lost` the rest. Order decides between twins.
 */
export function pair(gone, there) {
  const free = new Set(there);
  const [same, changed, lost] = [{}, {}, []];
  const take = (test) => {
    const found = [...free].find(test);
    if (found !== undefined) free.delete(found);
    return found?.id;
  };
  const rest = [];
  for (const commit of gone) {
    const id = commit.print === null ? undefined : (take((one) => one.print === commit.print && one.origin === commit.origin) ?? take((one) => one.print === commit.print));
    if (id === undefined) rest.push(commit);
    else same[commit.id] = id;
  }
  for (const commit of rest) {
    const id = take((one) => one.origin === commit.origin);
    if (id === undefined) lost.push(commit.id);
    else changed[commit.id] = id;
  }
  return { same, changed, lost };
}

/** The names that each commit has had, from the `moved` list of a record. */
export function namesFrom(moved = []) {
  const [same, after] = [new Map(), new Map()];
  const link = (map, from, to) => map.set(from, [...(map.get(from) ?? []), to]);
  for (const move of moved) {
    for (const [old, now] of Object.entries(move.same)) {
      link(same, old, now);
      link(same, now, old);
    }
    for (const [old, now] of Object.entries(move.changed)) link(after, old, now);
  }
  const reach = (maps) => (commit) => {
    const found = new Set([commit]);
    for (const one of found) for (const map of maps) for (const next of map.get(one) ?? []) found.add(next);
    return [...found];
  };
  return {
    /** The names of the same change. */
    aliases: reach([same]),
    /** These, and the commits that later took its place with another change. */
    successors: reach([same, after]),
  };
}
