// Works out which documents a change affects, from the names that the change touched.

import { posix } from "node:path";

import { isCurrent, kindOf } from "./repo.mjs";

const FLAG = /(?<![\w-])--[a-z][a-z0-9]+(?:-[a-z0-9]+)*/g;
const SETTING = /\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b/g;
const FROM_ENVIRONMENT = /(?:process\.env\.|(?:env::var|env::var_os|getenv|environ(?:\.get)?|Getenv|LookupEnv|env\.get)[([]\s*["'])([A-Z][A-Z0-9_]+)/g;
const DEFINITION = /^\s*(?:export\s+)?(?:default\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:const\s+fn|function\*?|class|const|interface|type|enum|struct|trait|fn|def|func(?:\s*\([^)]*\))?|mod)\s+([A-Za-z_]\w+)/;

/** Languages whose lines define names. A flag in a workflow or a style sheet belongs to something else. */
export const isSource = (path) => SOURCE.test(path);
const SOURCE = /\.(rs|[cm]?[jt]sx?|py|go|java|kt|rb|sh|bash|zsh|php|swift|c|cc|cpp|h|hpp|cs|lua|ex|exs)$/i;
/** Lines that define a flag, or explain it in a help text. A flag passed to another program is not ours. */
const DEFINES_FLAG = /^\s*(?:-\w,\s*)?--[a-z][\w-]*(?:[ =][A-Z<[]|\s{2,}|$)|add_argument\(|\.?option\(|\blong\s*=/;
const LONG = /\blong\s*=\s*"([a-z][\w-]+)"/g;

/** Names that say nothing about which file is meant. */
const COMMON = /^(index|main|mod|lib|cli|utils?|types|config|package|readme|license|changelog|__init__)\./i;
const MACHINE_MADE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|uv\.lock|poetry\.lock|go\.sum)$|\.min\.(js|css)$/;
const IS_TEST = /(^|\/)(tests?|__tests__|spec|evals|fixtures)\/|[._-](test|spec)\.\w+$/;

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (text, name) => new RegExp(`(?<![\\w-])${escaped(name)}(?![\\w-])`).test(text);

/** Nearly every program has these, so they point at none. */
const EVERYWHERE = ["--help", "--version"];
const flagsIn = (line) => (DEFINES_FLAG.test(line) ? [...[...line.matchAll(FLAG)].map(([flag]) => flag), ...[...line.matchAll(LONG)].map(([, name]) => `--${name}`)] : []).filter((flag) => !EVERYWHERE.includes(flag));
/** A plain word, such as `run` or `config`, is in too many documents to point at one. */
const isTelling = (name) => name.length >= 5 && /_|[a-z][A-Z]|^[A-Z][a-z]+[A-Z]/.test(name);

const namesIn = (lines) => {
  const names = new Set();
  for (const line of lines) {
    for (const flag of flagsIn(line)) names.add(flag);
    for (const [setting] of line.matchAll(SETTING)) names.add(setting);
    const defined = DEFINITION.exec(line);
    if (defined && isTelling(defined[1])) names.add(defined[1]);
  }
  return names;
};

/**
 * Every name that the code still holds. A flag is often written without its dashes, or with
 * underscores. A plain word, such as "hours", counts as a flag only in quotes or before a colon,
 * where code defines things: anywhere else it is likely to be prose.
 */
function vocabulary(repo) {
  const words = new Set();
  for (const path of repo.files) {
    if (kindOf(path) !== null || MACHINE_MADE.test(path)) continue;
    const text = repo.read(path) ?? "";
    for (const [word] of text.matchAll(/[A-Za-z_]\w*(?:-\w+)*/g)) {
      words.add(word);
      if (word.includes("-")) for (const part of word.split("-")) words.add(part);
    }
    for (const [flag] of text.matchAll(FLAG)) words.add(flag);
    for (const [, quoted, key] of text.matchAll(/["'`]([a-z]\w*)["'`]|\b([a-z]\w*)\s*:/g)) words.add(`${quoted ?? key}:`);
  }
  return words;
}

const stillThere = (words, name) => {
  if (!name.startsWith("--")) return words.has(name);
  const bare = name.slice(2);
  if (words.has(name)) return true;
  if (!bare.includes("-")) return words.has(`${bare}:`);
  const camel = bare.replace(/-(\w)/g, (_, letter) => letter.toUpperCase());
  return [bare, bare.replaceAll("-", "_"), camel].some((form) => words.has(form));
};

const withoutEnding = (path) => path.replace(/(\/(index|readme))?\.mdx?$/i, "").replace(/\/$/, "").toLowerCase();

/** The project's address in a pattern: GitHub and GitLab ignore the case of it, but not of a path. */
const anyCase = (text) => [...text].map((letter) => (/[a-z]/i.test(letter) ? `[${letter.toLowerCase()}${letter.toUpperCase()}]` : escaped(letter))).join("");
/** A branch in an address. Only names that usually have a slash may have one, or a folder would pass for a branch. */
const BRANCH = "(?:(?:release|releases|feature|feat|fix|hotfix|support)/)?[^/\\s]+";

/** Whether a text names this path, and not a longer one that holds it. The project's own web address may come before it. */
function namesPath(text, path, address) {
  const web = address === null ? "" : `|[/:]${anyCase(address)}/(?:-/)?(?:blob|tree|raw)/${BRANCH}/`;
  return new RegExp(`(?:^|[^\\w./-]${web})(?:\\./)?${escaped(path)}(?![\\w/-]|\\.\\w)`, "m").test(text);
}

/** Whether a document links to a path, also as its site would write it, or relates to it. */
function leadsTo(doc, page, path) {
  const wanted = withoutEnding(path);
  const bases = [posix.dirname(doc), doc.replace(/(\/?)(index)?\.mdx?$/i, "$1").replace(/\/$/, "") || "."];
  const targets = page.links.map((link) => link.target.replace(/[#?].*$/, "")).filter((target) => target !== "" && !/^[a-z][a-z0-9+.-]*:/i.test(target));
  // The start page of a site shortens to nothing, which every path would end with, so it is compared whole.
  const isStart = (target) => new RegExp(`^(?:.*\\bdocs/)?${escaped(target.slice(1))}$`, "i").test(path);
  const fromRoot = (target) => (withoutEnding(target) === "" ? isStart(target) : `/${wanted}`.endsWith(withoutEnding(target)));
  const fromPage = (target) => bases.some((base) => withoutEnding(posix.normalize(posix.join(base, target))) === wanted);
  if (targets.some((target) => (target.startsWith("/") ? target.length > 1 && fromRoot(target) : fromPage(target)))) return true;
  return [...page.front.raw.matchAll(/\btarget:\s*["']?(\/?[^\s"'#]+\.mdx?)/g)].some(([, target]) => (target.startsWith("/") ? fromRoot(target) : withoutEnding(posix.normalize(posix.join(bases[0], target))) === wanted));
}

/** The names that a document has in code marks or code blocks. */
export const namesUsed = (doc) => new Set(doc.codes.flatMap(({ text }) => text.match(/--[a-z][\w-]*|[A-Za-z_][\w.-]*/g) ?? []));

/** Which files define each telling name, so that a page that only names a function has a source. */
export function definitionsOf(repo, parsed) {
  // A name that a quarter of the documents use is the project's vocabulary, and ties none of them to one file.
  const uses = new Map();
  for (const doc of parsed.values()) for (const name of namesUsed(doc)) uses.set(name, (uses.get(name) ?? 0) + 1);
  const isVocabulary = (name) => (uses.get(name) ?? 0) > Math.max(5, parsed.size / 4);
  const places = new Map();
  for (const path of repo.files) {
    if (!SOURCE.test(path) || IS_TEST.test(path)) continue;
    for (const name of new Set((repo.read(path) ?? "").split("\n").flatMap((line) => [...flagsIn(line), DEFINITION.exec(line)?.[1]]))) {
      if (name && (name.startsWith("--") || isTelling(name))) places.set(name, [...(places.get(name) ?? []), path]);
    }
  }
  // A name that many files define points at none of them.
  return new Map([...places].filter(([name, paths]) => paths.length <= 2 && !isVocabulary(name)));
}

/**
 * `affected` maps each document to the changed files behind it and the reasons. A document is
 * affected when it changed itself, or names a changed file, or names something in a changed line.
 */
export function impactOf(repo, parsed, change) {
  const affected = new Map();
  const add = (path, reason, source) => {
    const entry = affected.get(path) ?? { because: [], sources: [] };
    if (!entry.because.includes(reason)) entry.because.push(reason);
    if (source !== undefined && !entry.sources.includes(source)) entry.sources.push(source);
    affected.set(path, entry);
  };
  const names = new Map();
  for (const path of repo.files) names.set(path.split("/").pop(), (names.get(path.split("/").pop()) ?? 0) + 1);
  const words = vocabulary(repo);
  const address = repo.webAddress();
  const gone = [];
  const introduced = new Map();
  const unmentioned = [];
  const current = [...parsed].filter(([path]) => isCurrent(kindOf(path)));

  for (const [path, entry] of change.files) {
    if (kindOf(path) !== null) {
      if (parsed.has(path)) add(path, entry.status === "added" ? "it is new" : "it changed");
      const old = entry.status === "deleted" ? path : entry.was;
      if (old) for (const [doc, page] of parsed) if (doc !== path && (leadsTo(doc, page, old) || namesPath(page.text, old, address))) add(doc, `it leads to ${old}, which was ${entry.status}`);
      continue;
    }
    // Text elsewhere that no reader uses, such as a skill or a sample, is not described in the documents.
    if (MACHINE_MADE.test(path)) continue;
    const name = path.split("/").pop();
    const called = [path, entry.was, ...(COMMON.test(name) || (names.get(name) ?? 0) > 1 ? [] : [name])].filter(Boolean);
    const defines = SOURCE.test(path) && !IS_TEST.test(path);
    const removed = namesIn(defines ? entry.removed : []);
    const added = namesIn(defines ? entry.added : []);
    const touched = new Set([...removed, ...added, ...namesIn(defines ? entry.within : [])]);
    let found = false;
    for (const [doc, page] of current) {
      const code = page.codes.map((piece) => piece.text).join("\n");
      const file = called.find((one) => page.text.includes(one)) ?? [path, entry.was].find((one) => one && leadsTo(doc, page, one));
      if (file !== undefined) add(doc, `it names ${file}, which was ${entry.status}`, path);
      const shared = [...touched].filter((one) => mentions(one.startsWith("--") ? page.text : code, one));
      if (shared.length > 0) add(doc, `it names ${shared.slice(0, 5).join(", ")}${shared.length > 5 ? ` and ${shared.length - 5} more` : ""}, in lines of ${path} that changed`, path);
      found ||= file !== undefined || shared.length > 0;
    }
    if (IS_TEST.test(path)) continue;
    if (!found) unmentioned.push(path);
    for (const one of removed) if (!stillThere(words, one)) gone.push({ name: one, path });
    if (!defines) continue;
    const settings = entry.added.flatMap((line) => [...line.matchAll(FROM_ENVIRONMENT)].map((match) => match[1]));
    const wasThere = new Set(entry.removed.flatMap(flagsIn));
    const flags = entry.added.flatMap(flagsIn);
    for (const one of [...settings, ...flags]) if (!wasThere.has(one) && !introduced.has(one)) introduced.set(one, path);
  }
  const stale = [];
  const noted = [];
  for (const { name, path } of gone) {
    for (const [doc, page] of current) {
      const lines = name.startsWith("--") ? page.text.split(/\r?\n/).map((text, index) => ({ text, line: index + 1 })) : page.codes;
      const places = lines.filter((piece) => mentions(piece.text, name));
      if (places.length === 0 || [...stale, ...noted].some((one) => one.doc === doc && one.name === name)) continue;
      // A command that a reader copies is wrong. In a sentence it may be a note about the change: no script can tell.
      const wrong = page.commands.find((piece) => mentions(piece.text, name));
      if (wrong) stale.push({ doc, line: wrong.line, name, path });
      else noted.push({ doc, lines: [...new Set(places.map((place) => place.line))], name, path });
    }
  }
  const undocumented = [...introduced].filter(([name]) => !current.some(([, page]) => mentions(page.text, name))).map(([name, path]) => ({ name, path }));
  const changedCode = [...change.files.keys()].filter((path) => kindOf(path) === null && !IS_TEST.test(path) && !MACHINE_MADE.test(path));
  return { affected, stale, noted, undocumented, unmentioned, changedCode };
}
