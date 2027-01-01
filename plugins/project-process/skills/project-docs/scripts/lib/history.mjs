// Ranks documents by how likely they are to be out of date, from the Git history. A rank says
// where to look first. It never says that a page is right.

import { frontMatter } from "./markdown.mjs";
import { isCurrent, kindOf } from "./repo.mjs";

/** Enough for years of most projects, and quick to read. */
const COMMITS = 2000;
/** What a commit's subject says about readers: a breaking change matters more than a new feature. */
const WEIGHTS = { breaking: 5, feature: 3, fix: 2, other: 1, upkeep: 0 };
/** Only the form `type(scope): text` counts: a plain message may start with "Build" or "Test" as a verb. */
const UPKEEP = /^(style|chore|build|ci|test|tests|docs|deps)(\([^)]*\))?:/i;
const IS_TEST = /(^|\/)(tests?|__tests__|spec|evals|fixtures)\/|[._-](test|spec)\.\w+$/;

export function kindOfCommit(subject) {
  if (/^\w+(\([^)]*\))?!:|\bBREAKING\b/.test(subject)) return "breaking";
  if (/^feat(ure)?(\([^)]*\))?:/i.test(subject)) return "feature";
  if (/^(fix|perf|revert|security)(\([^)]*\))?:/i.test(subject)) return "fix";
  return UPKEEP.test(subject) ? "upkeep" : "other";
}

function commitsOf(repo) {
  if (!repo.hasCommits()) return [];
  return repo.git("log", "--no-renames", "--no-show-signature", "-n", String(COMMITS), "--name-only", "-z", "--format=%x01%cs%x02%s%x02").split("\x01").slice(1).map((entry) => {
    const [date, subject, files] = entry.split("\x02");
    return { date, subject, kind: kindOfCommit(subject), files: new Set(files.split("\0").map((path) => path.replace(/^\n+/, "")).filter(Boolean)) };
  });
}

const some = (number, one, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;

/**
 * `described` maps each document to the files it describes, and `wrong` to the number of places in
 * it that the script found wrong, or that name something the code no longer has. Returns the documents by rank, those that history cannot judge, and the files
 * that change often although no document describes them.
 */
export function rank(repo, scope, described, wrong, isSource) {
  const commits = commitsOf(repo);
  const uncommitted = repo.uncommitted();
  const bodyOf = (text) => {
    const same = text.replaceAll("\r\n", "\n");
    return same.slice(frontMatter(same).size).trim();
  };
  // New front matter, as `convert` adds it, is not care for what the page says.
  const isEdited = (path) => {
    if (!uncommitted.has(path)) return false;
    const before = repo.committed(path);
    return before === null || bodyOf(before) !== bodyOf(repo.read(path) ?? "");
  };
  const ranked = scope.map((path) => {
    // A decision record or a changelog tells of its own time, so code that moved on does not date it.
    const timeless = !isCurrent(kindOf(path));
    const sources = timeless ? [] : (described.get(path) ?? []);
    // Upkeep that sweeps over every page, such as formatting, is not care for this one.
    const edits = commits.map((commit, index) => ({ commit, index })).filter(({ commit }) => commit.files.has(path));
    const last = edits.find(({ commit }) => commit.kind !== "upkeep" || /^docs[(:]/i.test(commit.subject)) ?? edits.at(-1);
    // A page in the working folder that is not committed was edited just now. One that no commit
    // here touches was last edited before all of them.
    const newer = sources.length === 0 || isEdited(path) ? [] : commits.slice(0, last?.index);
    const since = newer.filter((commit) => commit.kind !== "upkeep" && sources.some((file) => commit.files.has(file)));
    const count = (kind) => since.filter((commit) => commit.kind === kind).length;
    const errors = wrong.get(path) ?? 0;
    const why = [];
    if (errors > 0) why.push(`the script found ${some(errors, "place")} to check`);
    if (since.length > 0) {
      const kinds = [["breaking", "breaking change"], ["feature", "feature"], ["fix", "fix", "fixes"]].filter(([kind]) => count(kind) > 0).map(([kind, one, many]) => some(count(kind), one, many));
      const files = sources.filter((file) => since.some((commit) => commit.files.has(file)));
      why.push(`${some(since.length, "commit")} changed what it describes ${last === undefined ? `among the last ${commits.length}, and none of those edited it` : `since its last edit on ${last.commit.date}`}${kinds.length > 0 ? `, with ${kinds.join(", ")}` : ""}: ${files.slice(0, 3).join(", ")}${files.length > 3 ? ` and ${files.length - 3} more` : ""}`);
    }
    return { path, score: errors * 3 + since.reduce((sum, commit) => sum + WEIGHTS[commit.kind], 0), why, linked: timeless || sources.length > 0 };
  });
  ranked.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : 1));

  const covered = new Set([...described].filter(([path]) => isCurrent(kindOf(path))).flatMap(([, files]) => files));
  const busy = new Map();
  for (const commit of commits) {
    if (commit.kind === "upkeep") continue;
    for (const file of commit.files) if (isSource(file) && repo.known.has(file) && !covered.has(file) && !IS_TEST.test(file) && kindOf(file) === null) busy.set(file, (busy.get(file) ?? 0) + 1);
  }
  return {
    order: ranked.map((entry) => entry.path),
    first: ranked.filter((entry) => entry.score > 0).map(({ path, score, why }) => ({ path, score, why })),
    not_ranked: ranked.filter((entry) => !entry.linked && entry.score === 0).map((entry) => entry.path),
    busy_undescribed: [...busy].filter(([, number]) => number >= 3).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([path, number]) => ({ path, commits: number })),
    commits_read: commits.length,
    shallow: repo.hasCommits() && repo.git("rev-parse", "--is-shallow-repository").trim() === "true",
  };
}
