// Runs the checks over a repository and applies its recorded exceptions.

import { CHECKS } from "./checks.mjs";

export const EXCEPTIONS_FILE = ".config/project-standards/exceptions.json";

/** The exceptions file is not valid. The message names the entry. */
export class ExceptionsError extends Error {
  constructor(message) {
    super(`${EXCEPTIONS_FILE}: ${message}`);
    this.name = "ExceptionsError";
  }
}

/** Read and check the exceptions. Anything unexpected is an error, not ignored. */
export function readExceptions(repo) {
  if (!repo.has(EXCEPTIONS_FILE)) return [];
  let parsed;
  try {
    parsed = JSON.parse(repo.read(EXCEPTIONS_FILE));
  } catch (error) {
    throw new ExceptionsError(`not valid JSON (${error.message})`);
  }
  if (parsed === null || typeof parsed !== "object" || !Array.isArray(parsed.exceptions)) {
    throw new ExceptionsError("expected an object with an 'exceptions' list");
  }
  refuseUnknown(parsed, ["exceptions"], "the file");
  const known = new Set(CHECKS.map((check) => check.id));
  parsed.exceptions.forEach((entry, index) => {
    const where = `exception ${index + 1}`;
    if (entry === null || typeof entry !== "object") throw new ExceptionsError(`${where} is not an object`);
    refuseUnknown(entry, ["check", "path", "reason", "expires"], where);
    if (!known.has(entry.check)) throw new ExceptionsError(`${where} names an unknown check '${entry.check}'`);
    if (typeof entry.reason !== "string" || entry.reason.trim() === "") throw new ExceptionsError(`${where} has no reason`);
    if (entry.path !== undefined && typeof entry.path !== "string") throw new ExceptionsError(`${where} has a path that is not text`);
    if (entry.expires !== undefined && !isDate(entry.expires)) {
      throw new ExceptionsError(`${where} has an expires value that is not a date in the form YYYY-MM-DD`);
    }
  });
  return parsed.exceptions;
}

function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(time.getTime()) && time.toISOString().startsWith(value);
}

function refuseUnknown(value, allowed, where) {
  const extra = Object.keys(value).find((key) => !allowed.includes(key));
  if (extra !== undefined) throw new ExceptionsError(`${where} has an unknown key '${extra}'; known keys: ${allowed.join(", ")}`);
}

/**
 * Audit `repo`. `today` (YYYY-MM-DD) is passed in, so a result can be repeated.
 * `only` keeps the checks whose id starts with it.
 */
export function audit(repo, { today, only = "" }) {
  const exceptions = readExceptions(repo);
  const selected = CHECKS.filter((check) => check.id.startsWith(only));
  const findings = [];
  const excepted = [];
  const ran = [];
  for (const check of selected) {
    if (check.when && !check.when(repo)) continue;
    ran.push(check.id);
    for (const { path, line, message } of check.run(repo)) {
      const finding = { check: check.id, level: check.level, path, line: line ?? null, message, skill: check.skill };
      const exception = exceptions.find(
        (entry) => entry.check === check.id && (entry.path === undefined || entry.path === path) && !(entry.expires < today),
      );
      if (exception) excepted.push({ ...finding, reason: exception.reason });
      else findings.push(finding);
    }
  }
  return {
    version: 1,
    checksRun: ran,
    required: findings.filter((finding) => finding.level === "required").length,
    advice: findings.filter((finding) => finding.level === "advice").length,
    findings,
    excepted,
  };
}
