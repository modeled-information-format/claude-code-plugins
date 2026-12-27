// The command line: arguments and output. The rules are in the other modules.

import { existsSync } from "node:fs";

import { check, guard, remoteOf } from "./guard.mjs";
import { land, landed } from "./land.mjs";
import { InputError, openTools, ToolError } from "./tools.mjs";

const STEPS = ["init", "add", "rebase", "push", "submit", "sync"];

export const HELP = `usage: stack.mjs guard STEP [BRANCH]... [--repo REPO] [--remote NAME]
       stack.mjs check [--repo REPO] [--remote NAME]
       stack.mjs land PR... [--repo REPO] [--no-checks]
       stack.mjs landed PR... [--repo REPO] [--base BRANCH] [--remote NAME]

Checks around the steps of 'gh stack' that can lose work. No branch or file changes.

  guard      run before a step of gh stack: ${STEPS.join(", ")}.
             Finds commits that only the remote has, which a push would discard;
             branches that exist only there, which init and add would replace; and
             a checkout of the trunk that the step would move. It fetches
  check      each part stands on the one below it, holds something, and is committed
  land       run before a merge: every part is open, ready, and has the same checks
             as the others, all of them good, and no open part below is left out
  landed     run after a merge: every part is merged, and the trunk holds each
             change as it was reviewed; also says which commits are signed

  STEP              ${STEPS.join(", ")}
  BRANCH            for init and add: the names you are about to give
  PR                the numbers of the pull requests to merge, the lowest first
  --repo REPO       a folder in the repository (default: the current folder)
  --remote NAME     needed only with several remotes and neither
                    remote.pushDefault nor gh-stack.remote set
  --base BRANCH     the branch that the stack was merged into (default: the one
                    this folder's stack stands on, else the default branch)
  --no-checks       the project has no checks, so land does not wait for any
  --format FORMAT   pretty or json (default: pretty on a terminal, else json)
  --help            show this text

Exit codes: 0 go on; 1 stop, for the reasons given; 2 usage; 4 the repository, gh, or
the gh stack extension cannot be used; 70 internal.
`;

class UsageError extends Error {}

const FLAGS = { guard: ["repo", "remote"], check: ["repo", "remote"], land: ["repo", "no-checks"], landed: ["repo", "remote", "base"] };

function parse(args) {
  if (args.includes("--help") || args.includes("-h")) return { command: "help" };
  const [command, ...rest] = args;
  if (!Object.hasOwn(FLAGS, command ?? "")) throw new UsageError(`unknown command '${command ?? ""}'; use ${Object.keys(FLAGS).join(", ")}`);
  const options = { command, words: [] };
  while (rest.length > 0) {
    const arg = rest.shift();
    if (!arg.startsWith("-")) {
      options.words.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (!arg.startsWith("--") || ![...FLAGS[command], "format"].includes(name)) throw new UsageError(`${command} has no option '${arg}'`);
    const value = name === "no-checks" ? "yes" : rest.shift();
    if (value === undefined || value.startsWith("-")) throw new UsageError(`${arg} needs a value`);
    if (options[name] !== undefined) throw new UsageError(`${arg} is given twice`);
    options[name] = value;
  }
  if (options.format !== undefined && !["pretty", "json"].includes(options.format)) throw new UsageError(`unknown format '${options.format}'; use pretty or json`);
  if (command === "guard") {
    const [step, ...branches] = options.words;
    if (!STEPS.includes(step)) throw new UsageError(`guard needs the step that comes next: ${STEPS.join(", ")}`);
    const names = ["init", "add"].includes(step);
    if (names && branches.length === 0) throw new UsageError(`guard ${step} needs the name of each branch`);
    if (!names && branches.length > 0) throw new UsageError(`guard ${step} takes no branch: it reads the stack`);
    Object.assign(options, { before: step, branches });
  } else if (command === "check") {
    if (options.words.length > 0) throw new UsageError(`unexpected argument '${options.words[0]}'`);
  } else {
    if (options.words.length === 0) throw new UsageError(`${command} needs the number of each pull request, the lowest first`);
    const wrong = options.words.find((word) => !/^[1-9]\d*$/.test(word));
    if (wrong !== undefined) throw new UsageError(`'${wrong}' is not the number of a pull request`);
    if (new Set(options.words).size < options.words.length) throw new UsageError("a pull request is named twice");
  }
  return options;
}

const lines = (...parts) => `${parts.flat().join("\n")}\n`;
const PRETTY = {
  guard: ({ safe, problems, moves }) => lines(problems, moves, safe ? "safe" : "stop"),
  check: ({ ready, parts, problems }) => lines(parts.map(({ branch, base, files }, index) => `${index + 1}. ${branch}, on ${base}: ${files} ${files === 1 ? "file" : "files"}`), problems, ready ? "ready" : "not ready"),
  land: ({ ready, parts, problems, notes }) => lines(parts.map(({ number, title, checks }) => `#${number} ${title}: ${checks} checks`), problems, notes, ready ? "ready" : "not ready"),
  landed: ({ complete, commits, problems, notes }) => lines(commits.map(({ number, commit, signed }) => `#${number} is ${commit.slice(0, 9)}, ${signed === null ? "signature unknown" : signed ? "signed" : "not signed"}`), problems, notes, complete ? "complete" : "not complete"),
};

const PROBLEMS = [
  [UsageError, "usage", "The command line is not valid", 400, 2, "run with --help to see the commands"],
  [ToolError, "tool-unavailable", "A tool that this needs did not work", 503, 4, "see what the message names; 'gh extension install github/gh-stack' adds gh stack, with the owner's yes"],
  [InputError, "input-unreadable", "The repository or stack cannot be read", 404, 4, "correct what the message names"],
];

function problem(error) {
  const known = PROBLEMS.find(([type]) => error instanceof type);
  const [, slug, title, status, exitCode, fix] = known ?? [null, "internal", "The program failed", 500, 70, "report this with the command you ran"];
  return {
    type: `https://github.com/modeled-information-format/claude-code-plugins/blob/main/plugins/project-standards/skills/stacked-prs/references/recovery.md#${slug}`,
    title, status, detail: error.message, exit_code: exitCode, retry_after: null, suggested_fix: { description: fix, applicability: "unspecified" }, code_actions: [],
  };
}

function run(options) {
  const folder = options.repo ?? ".";
  if (!existsSync(folder)) throw new InputError(`the folder '${folder}' does not exist`);
  const tools = openTools(folder);
  const { command, words } = options;
  if (command === "guard") {
    const view = guard(tools, options);
    return { view, good: view.safe };
  }
  if (command === "check") {
    const view = check(tools, options.remote);
    return { view, good: view.ready };
  }
  if (command === "land") {
    const view = land(tools, words, { unchecked: options["no-checks"] !== undefined });
    return { view, good: view.ready };
  }
  const view = landed(tools, words, { base: options.base, remote: remoteOf(tools, options.remote) });
  return { view, good: view.complete };
}

/** Run one command. `io` holds the streams, so that tests can give their own. */
export function main(args, io) {
  let format = args[args.indexOf("--format") + 1];
  try {
    const options = parse(args);
    if (options.command === "help") {
      io.stdout.write(HELP);
      return 0;
    }
    format = options.format;
    const { view, good } = run(options);
    const machine = format === "json" || (format === undefined && !io.stdout.isTTY);
    io.stdout.write(machine ? `${JSON.stringify(view, null, 2)}\n` : PRETTY[options.command](view));
    return good ? 0 : 1;
  } catch (error) {
    const details = problem(error);
    const machine = format === "json" || (format !== "pretty" && !io.stderr.isTTY);
    io.stderr.write(machine ? `${JSON.stringify(details)}\n` : `Error: ${details.detail}\n  Fix: ${details.suggested_fix.description}\n`);
    return details.exit_code;
  }
}
