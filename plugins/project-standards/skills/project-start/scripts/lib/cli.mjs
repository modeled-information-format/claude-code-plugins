// The command line of the audit: arguments in, text and an exit code out.

import { audit, ExceptionsError } from "./audit.mjs";
import { CHECKS } from "./checks.mjs";
import { openRepo, RepoError } from "./repo.mjs";

export const HELP = `usage: audit.mjs [REPO] [--format pretty|json] [--only ID-PREFIX]

Check a repository against the project standards. Reads files only: changes
nothing and contacts nothing.

  REPO               the repository's root folder (default: the current folder)
  --format FORMAT    pretty or json (default: pretty on a terminal, else json)
  --only ID-PREFIX   run only the checks whose id starts with this, such as ci-
  --help             show this text

Exit codes: 0 nothing required is missing, 1 findings, 2 usage, 4 the
repository or its exceptions file cannot be read, 70 internal error.
`;

class UsageError extends Error {}

function parse(args) {
  const options = { root: undefined, format: undefined, only: "", help: false };
  const rest = [...args];
  while (rest.length > 0) {
    const arg = rest.shift();
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--format" || arg === "--only") {
      const value = rest.shift();
      if (value === undefined) throw new UsageError(`${arg} needs a value`);
      options[arg.slice(2)] = value;
    } else if (arg.startsWith("-")) throw new UsageError(`unknown option '${arg}'`);
    else if (options.root !== undefined) throw new UsageError(`unexpected argument '${arg}'; name one repository`);
    else options.root = arg;
  }
  if (options.format !== undefined && !["pretty", "json"].includes(options.format)) {
    throw new UsageError(`unknown format '${options.format}'; use pretty or json`);
  }
  if (!CHECKS.some((check) => check.id.startsWith(options.only))) {
    throw new UsageError(`no check id starts with '${options.only}'; ids include ${CHECKS.slice(0, 3).map((check) => check.id).join(", ")}`);
  }
  return options;
}

const PROBLEMS = [
  [UsageError, "usage", "The command line is not valid", 400, 2, "Run with --help to see the options."],
  [RepoError, "repository-unreadable", "The repository cannot be read", 404, 4, "Name the root folder of a Git repository."],
  [ExceptionsError, "exceptions-invalid", "The exceptions file is not valid", 400, 4, "Correct the entry named in the message."],
];

function problem(error) {
  const known = PROBLEMS.find(([type]) => error instanceof type);
  const [, slug, title, status, exitCode, fix] = known ?? [null, "internal", "The audit failed", 500, 70, "Report this with the command you ran."];
  return {
    type: `https://github.com/modeled-information-format/claude-code-plugins/blob/main/plugins/project-standards/skills/project-start/references/audit.md#${slug}`,
    title,
    status,
    detail: error.message,
    instance: `urn:project-standards-audit:${slug}`,
    exit_code: exitCode,
    retry_after: null,
    suggested_fix: { description: fix, applicability: "unspecified" },
    code_actions: [],
  };
}

function pretty(report) {
  const lines = [];
  for (const [level, title] of [["required", "Required"], ["advice", "Advice"]]) {
    const found = report.findings.filter((finding) => finding.level === level);
    if (found.length === 0) continue;
    lines.push(`${title} (${found.length})`);
    for (const { check, path, line, message, skill } of found) {
      const place = path === "" ? "" : `${path}${line === null ? "" : `:${line}`}: `;
      lines.push(`  ${place}${message}`, `      ${check}, see the ${skill} skill`);
    }
    lines.push("");
  }
  for (const { check, path, reason } of report.excepted) lines.push(`Excepted: ${check} ${path} (${reason})`);
  lines.push(
    `${report.findings.length} findings (${report.required} required, ${report.advice} advice) and ${report.excepted.length} excepted, from ${report.checksRun.length} checks`,
  );
  return `${lines.join("\n")}\n`;
}

/** Run the audit. `io` holds the streams, so tests can read what was written. */
export function main(args, io) {
  let format = args[args.indexOf("--format") + 1];
  try {
    const options = parse(args);
    if (options.help) {
      io.stdout.write(HELP);
      return 0;
    }
    format = options.format;
    const report = audit(openRepo(options.root ?? io.cwd), { today: io.today, only: options.only });
    const machine = options.format === "json" || (options.format === undefined && !io.stdout.isTTY);
    io.stdout.write(machine ? `${JSON.stringify(report, null, 2)}\n` : pretty(report));
    return report.required > 0 ? 1 : 0;
  } catch (error) {
    const details = problem(error);
    const machine = format === "json" || (format !== "pretty" && !io.stderr.isTTY);
    io.stderr.write(machine ? `${JSON.stringify(details)}\n` : `Error: ${details.detail}\n  Fix: ${details.suggested_fix.description}\n`);
    return details.exit_code;
  }
}
