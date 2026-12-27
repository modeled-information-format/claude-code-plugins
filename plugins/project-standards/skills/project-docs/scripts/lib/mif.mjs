// The MIF side of a document: which fields it needs, and how to give it them.

import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";

import { frontMatter, parse } from "./markdown.mjs";
import { firstCommitted, isMif, kindOf } from "./repo.mjs";

export const TYPES = ["semantic", "episodic", "procedural"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/;

export const isId = (value) => UUID.test(value ?? "");

/** What keeps a document from the first level of MIF: an id, a type, and a creation date. */
export function fieldProblems({ present, keys }) {
  if (!present) return ["there is no MIF front matter"];
  const problems = [];
  if (!isId(keys.get("id"))) problems.push(keys.get("id") ? `id '${keys.get("id")}' is not a UUID` : "id is missing");
  if (!TYPES.includes(keys.get("type"))) problems.push(keys.get("type") ? `type '${keys.get("type")}' is not ${TYPES.join(", ")}` : "type is missing");
  if (!DATE.test(keys.get("created") ?? "") || Number.isNaN(Date.parse(keys.get("created")))) problems.push(keys.get("created") ? `created '${keys.get("created")}' is not a date, or a full date and time` : "created is missing");
  return problems;
}

function uuid5(namespace, name) {
  const bytes = createHash("sha1").update(Buffer.from(namespace.replaceAll("-", ""), "hex")).update(name, "utf8").digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytes.toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}
const NAMESPACE_URL = "6ba7b811-9dad-11d1-80b4-00c04fd430c8";
/** The id that MIF's own migration gives an older, readable id, so that both tools agree. */
export const idFromSlug = (slug) => uuid5(uuid5(NAMESPACE_URL, "https://mif-spec.dev"), slug);

/** Also the usual misspellings of the folder names: the page is of that type wherever it is kept. */
const BY_MODE = { tutorial: "procedural", tutorials: "procedural", "how-to": "procedural", "how-tos": "procedural", howto: "procedural", runbook: "procedural", runbooks: "procedural", playbooks: "procedural", reference: "semantic", references: "semantic", explanation: "semantic", explanations: "semantic" };

/** The type that the page's mode or folder settles. Null where only its text can say. */
function typeOf(path, keys) {
  const folders = path.split("/").slice(0, -1).reverse();
  const place = [keys.get("diataxis_type"), ...folders].find((name) => Object.hasOwn(BY_MODE, name ?? ""));
  if (place !== undefined) return BY_MODE[place];
  return /(^|\/)(readme|index)\.mdx?$/i.test(path) ? "semantic" : null;
}

/**
 * Plan the front matter that each document lacks. Nothing is guessed: what the repository
 * does not settle is left for a person or an assistant that has read the page.
 */
export function planConversion(repo, paths, now) {
  const edits = new Map();
  const undecided = [];
  const renamed = new Map();
  for (const path of paths.filter((one) => isMif(kindOf(one)))) {
    const text = repo.read(path);
    if (text === null) continue;
    const { keys, present } = frontMatter(text);
    if (fieldProblems({ keys, present }).length === 0) continue;
    if (keys.get("type") === "adr") continue;
    const set = {};
    const old = keys.get("id");
    if (!isId(old)) {
      const slug = old?.replace(/^(urn:mif:)+/, "");
      set.id = slug ? (isId(slug) ? slug : idFromSlug(slug)) : randomUUID();
      if (slug && slug !== set.id) renamed.set(slug, set.id);
    }
    if (!TYPES.includes(keys.get("type"))) {
      const type = keys.get("type") ? null : typeOf(path, keys);
      if (type === null) undecided.push({ path, field: "type", reason: keys.get("type") ? `'${keys.get("type")}' is not a MIF type` : "neither its folder nor diataxis_type settles it" });
      else set.type = type;
    }
    if (!keys.get("created")) set.created = firstCommitted(repo, path) ?? now.toISOString();
    else if (fieldProblems({ keys, present }).some((problem) => problem.startsWith("created"))) undecided.push({ path, field: "created", reason: `'${keys.get("created")}' is not a date, or a full date and time` });
    if (!keys.get("title")) {
      const title = parse(text).headings.find((heading) => heading.level === 1)?.text;
      if (title) set.title = title.replace(/`/g, "");
    }
    edits.set(path, { set, text: applyFields(text, set) });
  }
  // A renamed document is still named by its old id in the front matter of others.
  for (const path of renamed.size === 0 ? [] : repo.docs) {
    const text = edits.get(path)?.text ?? repo.read(path);
    if (text === null) continue;
    const { raw } = frontMatter(text);
    const next = raw.replace(/urn:mif:([\w./:-]+)/g, (whole, slug) => (renamed.has(slug) ? `urn:mif:${renamed.get(slug)}` : whole));
    if (next !== raw) edits.set(path, { set: { ...edits.get(path)?.set, relationships: "old ids replaced" }, text: text.replace(raw, () => next) });
  }
  return { edits: new Map([...edits].sort(([a], [b]) => (a < b ? -1 : 1))), undecided };
}

function applyFields(text, set) {
  const { present, size } = frontMatter(text);
  // The endings of the front matter, which can differ from those of the body.
  const eol = /\r\n/.test(present ? text.slice(0, size) : text) ? "\r\n" : "\n";
  const lineFor = (key) => `${key}: ${key === "title" ? JSON.stringify(set.title) : key === "created" ? `'${set.created}'` : set[key]}`;
  if (!present) {
    const mark = text.startsWith("\uFEFF") ? "\uFEFF" : "";
    return [`${mark}---`, ...Object.keys(set).map(lineFor), "---", "", text.slice(mark.length)].join(eol);
  }
  let head = text.slice(0, size);
  let missing = "";
  for (const key of Object.keys(set)) {
    const there = new RegExp(`^(["']?)${key}\\1:.*$`, "m");
    if (there.test(head)) head = head.replace(there, () => lineFor(key));
    else missing += lineFor(key) + eol;
  }
  const start = head.indexOf("\n") + 1;
  return head.slice(0, start) + missing + head.slice(start) + text.slice(size);
}

/** The full schema check, by the MIF project's own program. Null where it is not installed. */
export function schemaChecker(root) {
  let version;
  try {
    version = execFileSync("mif-cli", ["--version"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }).trim();
  } catch {
    return null;
  }
  const check = (path) => {
    try {
      execFileSync("mif-cli", ["--format", "json", "validate", join(root, path)], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 });
      return null;
    } catch (error) {
      const said = String(error.stderr ?? "").trim();
      try {
        return JSON.parse(said).detail;
      } catch {
        return said || error.message;
      }
    }
  };
  return { version, check };
}
