// Every check that needs no judgment. A `required` finding is a fact to correct; `advice` is a
// place to look at. references/checks.md describes each one, and a test compares the two.

import { posix } from "node:path";

import { rank } from "./history.mjs";
import { definitionsOf, impactOf, isSource, namesUsed } from "./impact.mjs";
import { parse } from "./markdown.mjs";
import { fieldProblems, isId, schemaChecker } from "./mif.mjs";
import { plainFindings } from "./plain.mjs";
import { changeSince, deletedFiles, InputError, isCurrent, isMif, kindOf } from "./repo.mjs";

export const CHECKS = [
  ["link-target", "required"], ["link-anchor", "required"], ["path-removed", "required"], ["command-missing", "required"], ["name-removed", "required"], ["placeholder", "required"],
  ["mif-fields", "required"], ["mif-schema", "required"], ["mif-duplicate-id", "required"], ["mif-relationship", "required"],
  ["name-noted", "advice"], ["name-undocumented", "advice"], ["changelog-unchanged", "advice"], ["path-unknown", "advice"], ["orphan-page", "advice"], ["duplicate-text", "advice"], ["review-overdue", "advice"], ["heading-order", "advice"], ["mode-mismatch", "advice"],
  ["long-sentence", "advice"], ["long-paragraph", "advice"], ["long-section", "advice"], ["wordy-phrase", "advice"], ["vague-link", "advice"], ["unexplained-acronym", "advice"],
].map(([id, level]) => ({ id, level }));
const LEVEL = new Map(CHECKS.map((check) => [check.id, check.level]));

export const EXCEPTIONS = ".config/project-docs/exceptions.json";

const within = (path, folders) => folders.length === 0 || folders.some((folder) => folder === "." || path === folder || path.startsWith(`${folder}/`));

/** Accepted exceptions: each names a check, a file, text from the message, and the reason. */
function exceptionsOf(repo) {
  const text = repo.known.has(EXCEPTIONS) ? repo.read(EXCEPTIONS) : null;
  if (text === null) return [];
  let list;
  try {
    list = JSON.parse(text);
  } catch (error) {
    throw new InputError(`${EXCEPTIONS} is not valid JSON: ${error.message}`);
  }
  if (!Array.isArray(list)) throw new InputError(`${EXCEPTIONS} must hold a list`);
  list.forEach((entry, index) => {
    if (!LEVEL.has(entry?.check)) throw new InputError(`${EXCEPTIONS}: entry ${index + 1} names no known check`);
    for (const field of ["path", "text", "reason"]) if (typeof entry[field] !== "string" || entry[field].trim() === "") throw new InputError(`${EXCEPTIONS}: entry ${index + 1} needs '${field}'`);
  });
  return list;
}

const decoded = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Where a relative link may lead: a file, a folder, or a page as a documentation site serves it. */
function resolveLink(repo, folders, from, target) {
  const clean = decoded(target);
  const bases = [posix.dirname(from)];
  if (!/\.\w+$/.test(clean)) bases.push(from.replace(/(\/?)(index)?\.mdx?$/i, "$1").replace(/\/$/, "") || ".");
  for (const base of bases) {
    const path = posix.normalize(posix.join(base, clean)).replace(/\/$/, "");
    if (path === "." || folders.has(path)) return { path: ["README.md", "index.md", "index.mdx"].map((name) => posix.join(path, name)).find((name) => repo.known.has(name)) ?? null };
    for (const file of [path, `${path}.md`, `${path}.mdx`]) if (repo.known.has(file)) return { path: file };
    // A site serves its pages under names in lower case.
    const served = /\.\w+$/.test(clean) ? undefined : repo.docs.find((doc) => doc.replace(/(\/index)?\.mdx?$/i, "").toLowerCase() === path.toLowerCase());
    if (served !== undefined) return { path: served };
    if (path.startsWith("..") || repo.throughLink(path)) return { path: null };
  }
  return null;
}

/** The commands that the project's own task files define, or null for a kind it does not use. */
function tasksOf(repo) {
  const named = (pattern) => repo.files.filter((path) => pattern.test(path) && !/(^|\/)(node_modules|assets|evals|fixtures|templates|tests?)\//.test(path));
  const collect = (files, find) => (files.length === 0 ? null : new Set(files.flatMap((path) => find(repo.read(path) ?? ""))));
  const packages = named(/(^|\/)package\.json$/);
  return {
    "npm run": collect(packages, (text) => {
      try {
        return Object.keys(JSON.parse(text).scripts ?? {});
      } catch {
        return [];
      }
    }),
    just: collect(named(/(^|\/)\.?justfile$|\.just$/i), (text) => [...text.matchAll(/^@?([A-Za-z_][\w-]*)(?!\s*:=)(?:[ \t][^\n]*?)?:(?!=)|^alias\s+([\w-]+)/gm)].map((found) => found[1] ?? found[2])),
    make: collect(named(/(^|\/)(GNU)?[Mm]akefile$|\.mk$/), (text) => [...text.matchAll(/^([\w./% -]+?)\s*:(?!=)/gm)].flatMap((found) => found[1].split(/\s+/))),
  };
}

function periodPassed(raw, now) {
  const period = /\bttl:\s*["']?P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?["']?\s*$/m.exec(raw);
  const from = /\brecordedAt:\s*["']?([\dT:.Z+-]+)/.exec(raw) ?? /\bvalidFrom:\s*["']?([\dT:.Z+-]+)/.exec(raw);
  if (!period || !from || Number.isNaN(Date.parse(from[1]))) return null;
  const due = new Date(from[1]);
  const [years, months, weeks, days] = period.slice(1).map((value) => Number(value ?? 0));
  if (years + months + weeks + days === 0) return null;
  due.setUTCFullYear(due.getUTCFullYear() + years, due.getUTCMonth() + months, due.getUTCDate() + weeks * 7 + days);
  return due < now ? due.toISOString().slice(0, 10) : null;
}

/**
 * Run every check. `paths` narrows what is reported, not what is read: a link can be judged only
 * against the whole repository. With `base`, the change since then is taken into account.
 */
export function scan(repo, { paths = [], base = null, now, schema = true }) {
  const parsed = new Map(repo.docs.filter((path) => repo.read(path) !== null).map((path) => [path, parse(repo.read(path))]));
  const change = base === null ? null : changeSince(repo, base);
  const impact = change === null ? null : impactOf(repo, parsed, change);
  const inScope = (path) => within(path, paths);
  const scope = [...parsed.keys()].filter((path) => inScope(path) && (impact === null || impact.affected.has(path)));
  const raw = [];
  const add = (check, path, line, message) => raw.push({ check, level: LEVEL.get(check), path, line, message });

  const folders = new Set(repo.files.flatMap((path) => path.split("/").slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join("/"))));
  const tasks = tasksOf(repo);
  const unchecked = { external_links: 0, site_links: 0 };
  const linked = new Set();
  const ids = new Map();
  const paragraphs = new Map();
  let deleted = null;
  const checker = schema && scope.some((path) => isMif(kindOf(path))) ? schemaChecker(repo.root) : null;

  for (const [path, doc] of parsed) {
    const kind = kindOf(path);
    const wanted = scope.includes(path);
    for (const { line, target } of doc.links) {
      if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(target)) {
        if (wanted) unchecked.external_links += 1;
        continue;
      }
      if (target.startsWith("/")) {
        if (wanted) unchecked.site_links += 1;
        const route = target.replace(/[#?].*$/, "").replace(/\/$/, "");
        for (const other of parsed.keys()) if (route !== "" && route.endsWith(`/${other.replace(/^.*?\bdocs\//, "").replace(/(\/index)?\.mdx?$/i, "")}`)) linked.add(other);
        continue;
      }
      const [file, anchor] = target.replace(/\?[^#]*/, "").split("#");
      const found = file === "" ? { path } : resolveLink(repo, folders, path, file);
      if (found === null) {
        if (wanted) add("link-target", path, line, `the link to '${target}' opens nothing`);
        continue;
      }
      if (found.path !== null && found.path !== path) linked.add(found.path);
      const other = parsed.get(found.path) ?? (/\.mdx?$/i.test(found.path ?? "") && repo.read(found.path) !== null ? parse(repo.read(found.path)) : null);
      if (wanted && anchor && other && !/^L\d+/.test(anchor) && !/^top$/i.test(anchor) && ![...other.anchors].some((one) => one.toLowerCase() === decoded(anchor).toLowerCase())) add("link-anchor", path, line, `'${target}' names a heading that does not exist`);
    }
    const id = doc.front.keys.get("id")?.toLowerCase();
    if (isId(id)) ids.set(id, [...(ids.get(id) ?? []), path]);
    if (isCurrent(kind)) for (const block of doc.blocks) {
      const text = block.text.toLowerCase().replace(/\s+/g, " ");
      if (text.split(" ").length >= 25) paragraphs.set(text, [...(paragraphs.get(text) ?? []), { path, line: block.line }]);
    }
  }

  for (const path of scope) {
    const doc = parsed.get(path);
    const kind = kindOf(path);
    const { front } = doc;
    if (isMif(kind) && front.keys.get("type") !== "adr") {
      const problems = fieldProblems(front);
      for (const problem of problems) add("mif-fields", path, 1, problem);
      const said = problems.length === 0 ? (checker?.check(path) ?? null) : null;
      if (said !== null) add("mif-schema", path, 1, said);
    }
    const same = isId(front.keys.get("id")) ? ids.get(front.keys.get("id").toLowerCase()) : [path];
    if (same.length > 1) add("mif-duplicate-id", path, 1, `its id is also that of ${same.filter((one) => one !== path).join(", ")}`);
    front.raw.split(/\r?\n/).forEach((line, index) => {
      const target = /^\s+(?:-\s+)?target:\s*["']?([^"'\s]+)/.exec(line)?.[1];
      if (target === undefined || /^https?:/.test(target)) return;
      const urn = /^urn:mif:(.+)$/.exec(target);
      const there = urn ? ids.has(urn[1].toLowerCase()) : target.startsWith("/") ? path.split("/").some((_, depth, parts) => ["", ".md", ".mdx"].some((ending) => repo.known.has(posix.join(...parts.slice(0, depth), decoded(target.slice(1).replace(/#.*$/, "").replace(/\/$/, "")) + ending)))) : resolveLink(repo, folders, path, target.replace(/#.*$/, "")) !== null;
      if (!there) add("mif-relationship", path, index + 2, `the relationship to '${target}' leads to no document here`);
    });
    const overdue = periodPassed(front.raw, now);
    if (overdue !== null) add("review-overdue", path, 1, `its own review period ended on ${overdue}`);
    const mode = front.keys.get("diataxis_type");
    const folder = { tutorials: "tutorial", "how-to": "how-to", reference: "reference", explanation: "explanation" }[path.split("/").at(-2)];
    if (mode && folder && mode !== folder && !/\/(readme|index)\.mdx?$/i.test(path)) add("mode-mismatch", path, 1, `diataxis_type is '${mode}', but the page is in ${path.split("/").at(-2)}/`);
    doc.headings.forEach((heading, index) => {
      const before = doc.headings[index - 1]?.level;
      if (before !== undefined && heading.level > before + 1) add("heading-order", path, heading.line, `"${heading.text}" skips from level ${before} to ${heading.level}`);
    });
    if (!isCurrent(kind)) continue;

    for (const { line, text, fenced } of doc.codes) {
      if (fenced || !/^(\.\/)?[\w.@-]+(\/[\w.@-]+)+\/?$/.test(text)) continue;
      const named = text.replace(/^\.\//, "").replace(/\/$/, "");
      if (!folders.has(named.split("/")[0]) || repo.known.has(named) || folders.has(named) || resolveLink(repo, folders, path, named) !== null) continue;
      deleted ??= deletedFiles(repo);
      const gone = deleted.has(named) || [...deleted].some((one) => one.startsWith(`${named}/`));
      if (gone) add("path-removed", path, line, `'${text}' was removed from the repository`);
      else if (!/(^|[/.])(X|Y|N{1,4}|v?X\.Y\.Z|vN)(?=[/.]|$)/.test(named)) add("path-unknown", path, line, `'${text}' is not in the repository`);
    }
    for (const { line, text } of [...doc.commands, ...doc.codes.filter((piece) => !piece.fenced)]) {
      for (const [, tool, task] of text.matchAll(/(?:^|&&\s*|;\s*)(npm run|just|make)(?:\s+[A-Za-z_]\w*=\S*)*\s+([A-Za-z_][\w:.-]*)(?![\w:.=-])/g)) {
        // `just` finds a task of a module in that module's own file.
        const defined = tasks[tool] === null || tasks[tool].has(task) || task.includes("::") || (tool === "make" && [...tasks.make].some((rule) => rule.includes("%") && task.startsWith(rule.split("%")[0]) && task.endsWith(rule.split("%")[1])));
        if (!defined) add("command-missing", path, line, `'${tool} ${task}' is not defined in this repository`);
      }
    }
    for (const block of doc.blocks) {
      const mark = /\b(TODO|TBD|FIXME)\b(?!s)|\blorem ipsum\b|\bcoming soon\b/i.exec(block.text);
      if (mark && (mark[1] === undefined || mark[1] === mark[1].toUpperCase())) add("placeholder", path, block.line, `unfinished text: "${mark[0]}"`);
    }
    if (kind === "page" && !linked.has(path) && !/(^|\/)(readme|index)\.mdx?$/i.test(path)) add("orphan-page", path, 1, "no other document links to this page");
    for (const finding of plainFindings(doc)) add(finding.check, path, finding.line, finding.message);
  }
  for (const places of paragraphs.values()) {
    const [first, ...others] = places;
    if (others.length > 0 && places.some((place) => scope.includes(place.path))) add("duplicate-text", first.path, first.line, `the same paragraph is in ${others.map((place) => `${place.path}:${place.line}`).join(", ")}`);
  }
  if (impact !== null) {
    for (const { doc, line, name, path } of impact.stale.filter((one) => scope.includes(one.doc))) add("name-removed", doc, line, `its command uses '${name}', which ${path} no longer has and no other code does`);
    for (const { doc, lines, name, path } of impact.noted.filter((one) => scope.includes(one.doc))) add("name-noted", doc, lines[0], `it names '${name}', which ${path} no longer has${lines.length > 1 ? `, on lines ${lines.join(", ")}` : ""}: correct each place, unless it tells readers about the change`);
    for (const { name, path } of impact.undocumented) add("name-undocumented", path, null, `'${name}' is new, and no document names it`);
    const log = repo.docs.find((path) => /^changelog\.md$/i.test(path));
    if (log && impact.changedCode.length > 0 && !change.files.has(log)) add("changelog-unchanged", log, null, "the change has no entry here");
  }

  const exceptions = exceptionsOf(repo).map((entry) => ({ ...entry, used: 0 }));
  const findings = raw.filter((finding) => {
    const entry = exceptions.find((one) => one.check === finding.check && one.path === finding.path && finding.message.includes(one.text));
    if (entry) entry.used += 1;
    return !entry;
  });
  const order = (finding) => `${finding.level === "required" ? 0 : 1}${finding.path}\0${String(finding.line ?? 0).padStart(7, "0")}`;
  findings.sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0));
  const definitions = definitionsOf(repo, parsed);
  const names = new Map();
  for (const file of repo.files) if (isSource(file)) names.set(posix.basename(file), [...(names.get(posix.basename(file)) ?? []), file]);
  const described = new Map([...parsed].map(([path, doc]) => [path, sourcesOf(repo, doc, definitions, names, impact?.affected.get(path)?.sources ?? [])]));
  // Missing MIF fields say nothing about whether a page is out of date.
  const wrong = new Map();
  for (const finding of findings) if (finding.check === "name-noted" || (finding.level === "required" && !finding.check.startsWith("mif-"))) wrong.set(finding.path, (wrong.get(finding.path) ?? 0) + 1);
  const { order: byRisk, ...focus } = rank(repo, scope, described, wrong, isSource);
  return {
    scope: byRisk,
    focus,
    findings,
    required: findings.filter((finding) => finding.level === "required").length,
    advice: findings.filter((finding) => finding.level === "advice").length,
    excepted: exceptions.filter((entry) => entry.used > 0),
    mif_schema: checker?.version ?? "not checked: mif-cli is not installed, or was not asked for",
    unchecked,
    impact: impact && { since: change.from, affected: byRisk.map((path) => ({ path, because: impact.affected.get(path).because })), noted: impact.noted.filter((one) => scope.includes(one.doc)), unmentioned: impact.unmentioned },
    described,
  };
}

/**
 * The files that a document describes: those it names by path or by a name that no other file has,
 * those that define a function or flag it names, and those of the change behind it.
 */
function sourcesOf(repo, doc, definitions, names, behind) {
  const defined = [...namesUsed(doc)].flatMap((word) => [...(definitions.get(word) ?? []), ...(names.get(word)?.length === 1 ? names.get(word) : [])]);
  const named = doc.codes.flatMap(({ text }) => text.match(/[\w.@-]+(?:\/[\w.@-]+)+/g) ?? []).filter((path) => repo.known.has(path) && kindOf(path) === null);
  return [...new Set([...named, ...defined, ...behind])].sort();
}
