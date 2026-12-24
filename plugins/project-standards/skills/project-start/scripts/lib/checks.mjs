// The audit's checks. Each is data: an id, the skill that explains it, a level,
// when it applies, and a function that returns one entry for each problem found.
// Checks are text-based on purpose, so the audit needs no packages. They look for
// what is plainly missing or wrong; they do not prove that a repository is good.
// A rule the owner's style guide states is `required`. A rule that only these
// skills state, on agents' files, the gate command, the docs index, the form of a
// decision record, and a page's declared mode, is `advice`: it never fails the audit.
// So is a check that can only guess, such as whether a release attests.

import { isOutside } from "./repo.mjs";

const FENCE = /^```[\s\S]*?^```/gm;
const SHA = /^[0-9a-f]{40}$/;

/** The YAML front matter of a Markdown file as text, or null. */
export function frontMatter(text) {
  const found = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(text);
  return found ? found[1] : null;
}

/** Top-level keys in a front matter block, with their inline values. */
export function topKeys(block) {
  const keys = new Map();
  for (const line of block.split(/\r?\n/)) {
    const found = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (found) keys.set(found[1], found[2].replace(/^(["'])(.*)\1$/, "$2"));
  }
  return keys;
}

/** Every `uses:` in a workflow as {line, ref}, folded values included. */
export function usesRefs(text) {
  const lines = text.split(/\r?\n/);
  const refs = [];
  lines.forEach((line, index) => {
    const found = /^\s*(?:-\s*)?uses:\s*(.*)$/.exec(line);
    if (!found) return;
    let value = found[1].replace(/\s+#.*$/, "").trim();
    let at = index;
    if (/^[>|][+-]?$/.test(value)) {
      at = index + 1;
      value = (lines[at] ?? "").trim();
    }
    refs.push({ line: at + 1, ref: value.replace(/^["']|["']$/g, "") });
  });
  return refs;
}

/** Remove comments and trailing commas, so a tsconfig parses as JSON. */
export function parseJsonc(text) {
  const bare = text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string) => string ?? "");
  return JSON.parse(bare.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, string) => string ?? ""));
}

/** Text with YAML, shell, and TOML comments removed, so that a mention is not a use. */
const uncommented = (text) => text.replace(/(^|\s)#.*$/gm, "$1");

/** The body of a workflow's top-level `on:` block. */
function triggers(text) {
  return /^["']?on["']?:(.*(?:\r?\n(?:[ \t].*|[ \t]*))*)/m.exec(uncommented(text))?.[1] ?? "";
}

const workflows = (repo) => repo.match(/^\.github\/workflows\/[^/]+\.ya?ml$/);
/** Everything CI can run: workflows, local actions, and the task runner they call. */
const gateText = (repo) =>
  [...workflows(repo), ...repo.match(/^\.github\/actions\/.+\.ya?ml$/), "justfile", "package.json"].map((path) => uncommented(repo.read(path))).join("\n");
/**
 * Everything in docs/adr except its index. Each one must be a record. Read from
 * every file, the folders the other checks skip included: a record's place is
 * judged wherever it is.
 */
const records = (repo) => repo.all.filter((path) => /^docs\/adr\/(?!README\.md$)/.test(path));
/** Packages, build output, test data, eval data, and skills are not a project's records. */
const NOT_RECORDS = /(^|\/)(node_modules|dist|fixtures?|__fixtures__|testdata|test-data|test_data|tests?|__tests__|evals?|skills)\//;
const RECORD_FOLDERS = new Set(["adr", "adrs", "decisions"]);
const MARKDOWNLINT = [".markdownlint.json", ".markdownlint.jsonc", ".markdownlint.yaml", ".markdownlint-cli2.jsonc", ".markdownlint-cli2.yaml"];
/** Where documentation lives: the repository's docs, and a site's content. */
const DOCS_ROOTS = ["docs", "src/content/docs", "site/src/content/docs"];
const MODE_FOLDERS = ["tutorials", "how-to", "reference", "explanation"];
const WRONG_MODE_FOLDERS = { tutorial: "tutorials", "how-tos": "how-to", howto: "how-to", guides: "how-to", references: "reference", concepts: "explanation", explanations: "explanation" };
const PLACEHOLDERS = new Set([".gitkeep", ".keep", ".gitignore"]);
const PREVIEW = ".github/social-preview.png";
/** A command that makes something public: a release, a package, or an image. */
const PUBLISH_COMMAND =
  /\bgh\s+release\s+(create|upload)\b|\bgh\s+release\s+edit\b.*--draft=false|\b(npm|pnpm|yarn|cargo|uv|twine)\s+(-\S+\s+)*(publish|upload)\b|\bdocker\s+(image\s+)?push\b|\bdocker\s+(buildx\s+)?build\b.*--push\b/;
/** An action that does the same. The image action publishes only when told to push. */
const PUBLISH_ACTION = /^(softprops\/action-gh-release|ncipollo\/release-action|pypa\/gh-action-pypi-publish)@/;
const IMAGE_ACTION = /^docker\/build-push-action@/;
/**
 * An action or a called workflow that attests or signs what was built. The
 * PyPI action attests what it uploads unless told not to.
 */
const ATTEST_ACTION =
  /^actions\/attest[\w-]*@|^slsa-framework\/slsa-github-generator\/|^pypa\/gh-action-pypi-publish@|\/(sign-and-attest|attest-release|reusable-attest-scan|reusable-cosign-sign)\.ya?ml@/;
const ATTEST_COMMAND = /\bcosign\s+(sign|attest)|\b(npm|pnpm|yarn)\s+(-\S+\s+)*publish\b.*--provenance\b/;
/** An action, a called workflow, or a command that checks those attestations. */
const VERIFY_ACTION = /\/(verify-attestation|reusable-verify-gates)\.ya?ml@/;
const VERIFY_COMMAND = /\bgh\s+attestation\s+verify\b|\bcosign\s+verify|\bslsa-verifier\b/;

/**
 * The commands a workflow or a local action runs: the values of its `run:`
 * keys, one command to a line. A wrapped command is joined, a `${{ }}`
 * expression is reduced to a word, and an `echo` and a command with a literal
 * `--dry-run` are left out, since neither does what it names.
 */
export function runCommands(text) {
  const lines = text.split(/\r?\n/);
  const scripts = [];
  for (let at = 0; at < lines.length; at += 1) {
    const found = /^(\s*(?:-\s*)?)run:\s*(.*)$/.exec(lines[at]);
    if (!found) continue;
    const block = /^([|>])[+-]?\s*$/.exec(found[2]);
    if (!block) {
      scripts.push(found[2]);
      continue;
    }
    const body = [];
    while (at + 1 < lines.length && (lines[at + 1].trim() === "" || lines[at + 1].search(/\S/) > found[1].length)) body.push(lines[(at += 1)]);
    scripts.push(body.join(block[1] === ">" ? " " : "\n"));
  }
  return uncommented(scripts.join("\n"))
    .replace(/\$\{\{[\s\S]*?\}\}/g, "EXPRESSION")
    .replace(/\\\r?\n\s*/g, " ")
    .split(/\n|&&|\|\||;/)
    .map((command) => command.trim())
    .filter((command) => command !== "" && !/^echo\b/.test(command) && !/\s--dry-run\b/.test(command));
}

/**
 * What a workflow or a local action does about a release, from the actions it
 * uses and the commands it runs. A job id, a step name, an input's
 * description, and a comment are none of those, so a word there proves nothing.
 */
export function releaseSteps(text) {
  const refs = usesRefs(uncommented(text)).map(({ ref }) => ref);
  const commands = runCommands(text).join("\n");
  const uses = (pattern) => refs.some((ref) => pattern.test(ref));
  return {
    publishes: uses(PUBLISH_ACTION) || PUBLISH_COMMAND.test(commands) || (uses(IMAGE_ACTION) && /^\s*push:\s*["']?true\b/m.test(text)),
    attests: uses(ATTEST_ACTION) || ATTEST_COMMAND.test(commands),
    verifies: uses(VERIFY_ACTION) || VERIFY_COMMAND.test(commands),
    /** It calls a workflow or an action of this repository, which may do the rest. */
    callsLocal: refs.some((ref) => ref.startsWith("./")),
  };
}
const scripts = (repo) => repo.match(/\.(sh|bash)$|^\.githooks\/[^/.]+$/);
const missing = (repo, path, message) => (repo.has(path) ? [] : [{ path, message }]);

const hasRust = (repo) => repo.has("Cargo.toml");
const hasTypeScript = (repo) => repo.match(/(^|\/)tsconfig[^/]*\.json$/).length > 0;
const hasNode = (repo) => repo.has("package.json");
const hasPython = (repo) => repo.match(/\.py$/).length > 0;
const hasPlugin = (repo) => repo.match(/(^|\/)\.claude-plugin\/plugin\.json$/).length > 0;
const hasWorkflows = (repo) => workflows(repo).length > 0;

const ADR_FIELDS = ["title", "description", "type", "category", "tags", "status", "created", "updated", "author", "project"];
const ADR_STATUSES = ["proposed", "accepted", "deprecated", "superseded"];
const ADR_HEADINGS = [
  "## Status",
  "## Context",
  "### Background and Problem Statement",
  "## Decision Drivers",
  "### Primary Decision Drivers",
  "### Secondary Decision Drivers",
  "## Considered Options",
  "## Decision",
  "## Consequences",
  "### Positive",
  "### Negative",
  "### Neutral",
  "## Decision Outcome",
  "## Related Decisions",
  "## Links",
  "## More Information",
  "## Audit",
];
const STRICT_FLAGS = [
  "strict",
  "noUncheckedIndexedAccess",
  "noImplicitOverride",
  "noImplicitReturns",
  "noUnusedLocals",
  "noUnusedParameters",
];
const RUST_DENIED = ["unwrap_used", "expect_used", "panic", "todo", "print_stdout", "print_stderr"];
const MODES = new Set(["tutorial", "how-to", "reference", "explanation"]);

/**
 * What is wrong with how a README opens, or null. It opens with the social
 * preview image, centered, then the project name as the only top heading, then
 * a row of badges. Comments and blank lines may come between them.
 */
export function readmeOpening(text) {
  const rest = text.replace(/^\uFEFF/, "").replace(/<!--[\s\S]*?-->/g, "");
  const image = /^\s*<p align="center">\s*<img\b([^>]*)>\s*<\/p>/.exec(rest);
  if (!image) return "the README does not open with the centered social preview image";
  if (!new RegExp(`\\bsrc="(\\./)?${PREVIEW.replaceAll(".", "\\.")}"`).test(image[1])) return `the opening image is not ${PREVIEW}`;
  if (!/\balt="\s*[^"\s][^"]*"/.test(image[1])) return "the opening image has no alt text that says what it shows";
  const lines = rest.slice(image[0].length).split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");
  if (!/^# \S/.test(lines[0] ?? "")) return "the project name is not the heading right after the opening image";
  if (!/^\[!\[/.test(lines[1] ?? "")) return "there is no badge row right after the heading";
  return null;
}

/** Whether a script sets -e, -u, and pipefail, or says in a comment why it omits -e. */
function isStrict(text) {
  const set = [...text.matchAll(/^\s*set\s+(-.*)$/gm)].map((found) => found[1]).join(" ");
  const has = (letter, name) => new RegExp(`(^|\\s)-[A-Za-z]*${letter}|-o\\s+${name}\\b`).test(set);
  const explained = /^\s*#.*(\s-e\b|errexit)/m.test(text);
  return /\bpipefail\b/.test(set) && has("u", "nounset") && (has("e", "errexit") || explained);
}

/** Ecosystem name for Dependabot, and the file that shows it is in use. */
const ECOSYSTEMS = [
  ["cargo", /(^|\/)Cargo\.toml$/],
  ["npm", /(^|\/)package-lock\.json$/],
  ["uv", /(^|\/)uv\.lock$/],
  ["docker", /(^|\/)Dockerfile$/],
];

const checks = [
  // Layout
  {
    id: "layout-readme",
    skill: "repo-layout",
    level: "required",
    run: (repo) => missing(repo, "README.md", "there is no README.md"),
  },
  {
    id: "layout-license",
    skill: "repo-layout",
    level: "required",
    // A license that is already there is never changed, MIT or not.
    run: (repo) => missing(repo, "LICENSE", "there is no LICENSE; a repository without one takes MIT"),
  },
  {
    id: "layout-readme-opening",
    skill: "documentation",
    level: "required",
    when: (repo) => repo.has("README.md"),
    run(repo) {
      const message = readmeOpening(repo.read("README.md"));
      if (message) return [{ path: "README.md", message }];
      return missing(repo, PREVIEW, `the README shows ${PREVIEW}, but the file is not there`);
    },
  },
  {
    id: "layout-contributing",
    skill: "repo-layout",
    level: "required",
    run: (repo) => missing(repo, "CONTRIBUTING.md", "there is no CONTRIBUTING.md at the root"),
  },
  {
    id: "layout-editorconfig",
    skill: "repo-layout",
    level: "required",
    run: (repo) => missing(repo, ".editorconfig", "there is no .editorconfig"),
  },
  {
    id: "layout-markdownlint",
    skill: "repo-layout",
    level: "required",
    run: (repo) =>
      MARKDOWNLINT.some(repo.has) ? [] : [{ path: MARKDOWNLINT[0], message: `there is no markdownlint configuration (${MARKDOWNLINT.join(", ")})` }],
  },
  {
    id: "layout-security",
    skill: "repo-layout",
    level: "required",
    run: (repo) => missing(repo, "SECURITY.md", "there is no SECURITY.md at the root"),
  },
  {
    id: "layout-agents",
    skill: "repo-layout",
    level: "advice",
    run: (repo) => missing(repo, "AGENTS.md", "there is no AGENTS.md to hold the rules for agents"),
  },
  {
    id: "layout-claude-import",
    skill: "repo-layout",
    level: "advice",
    run: (repo) =>
      !repo.has("CLAUDE.md")
        ? [{ path: "CLAUDE.md", message: "there is no CLAUDE.md that imports @AGENTS.md" }]
        : /^@AGENTS\.md\s*$/m.test(repo.read("CLAUDE.md"))
          ? []
          : [{ path: "CLAUDE.md", message: "CLAUDE.md does not import @AGENTS.md, so the two can drift" }],
  },
  {
    id: "layout-gate",
    skill: "testing",
    level: "advice",
    when: (repo) => hasRust(repo) || hasNode(repo) || hasPython(repo),
    run(repo) {
      if (/^check\b[^\n]*:/m.test(repo.read("justfile"))) return [];
      if (hasNode(repo) && json(repo, "package.json")?.scripts?.check) return [];
      return [{ path: hasNode(repo) ? "package.json" : "justfile", message: "there is no single `check` command that runs every gate" }];
    },
  },
  {
    id: "layout-gitignore",
    skill: "repo-layout",
    level: "required",
    run: (repo) => missing(repo, ".gitignore", "there is no .gitignore, so build output and environment files can be committed"),
  },
  {
    id: "layout-env-file",
    skill: "config-and-folders",
    level: "required",
    // Read in sample folders too: a credential committed with test data is
    // as public as any other.
    run: (repo) =>
      repo.all
        .filter((path) => /(^|\/)\.env(\.[^/]+)?$/.test(path) && !isOutside(path))
        .filter((path) => !/\.(example|sample|template)$/.test(path))
        .map((path) => ({ path, message: "an environment file is not ignored by Git; it may hold credentials" })),
  },

  // Documentation
  {
    id: "docs-changelog",
    skill: "documentation",
    level: "required",
    run: (repo) =>
      !repo.has("CHANGELOG.md")
        ? [{ path: "CHANGELOG.md", message: "there is no CHANGELOG.md" }]
        : /^## \[Unreleased\]/im.test(repo.read("CHANGELOG.md"))
          ? []
          : [{ path: "CHANGELOG.md", message: "there is no [Unreleased] section on top" }],
  },
  {
    id: "docs-index",
    skill: "documentation",
    level: "advice",
    run: (repo) => missing(repo, "docs/README.md", "there is no docs/README.md index"),
  },
  {
    id: "docs-mode-folders",
    skill: "documentation",
    level: "required",
    run: (repo) =>
      DOCS_ROOTS.flatMap((root) => [
        ...Object.entries(WRONG_MODE_FOLDERS)
          .filter(([name]) => repo.files.some((path) => path.startsWith(`${root}/${name}/`)))
          .map(([name, right]) => ({ path: `${root}/${name}`, message: `rename this folder to ${root}/${right}` })),
        ...MODE_FOLDERS.filter((name) => {
          const inside = repo.files.filter((path) => path.startsWith(`${root}/${name}/`));
          return inside.length > 0 && inside.every((path) => PLACEHOLDERS.has(path.split("/").at(-1)));
        }).map((name) => ({ path: `${root}/${name}`, message: "this folder holds no document; create it when its first document exists" })),
      ]),
  },
  {
    id: "docs-mode-declared",
    skill: "documentation",
    level: "advice",
    run: (repo) =>
      repo
        .match(/^docs\/(tutorials?|how-tos?|howto|references?|explanations?)\/.+\.mdx?$/)
        .filter((path) => !/(^|\/)(README|index)\.mdx?$/.test(path))
        .flatMap((path) => {
          const block = frontMatter(repo.read(path));
          const mode = block === null ? undefined : topKeys(block).get("diataxis_type");
          const named = path.split("/")[1];
          const folder = (WRONG_MODE_FOLDERS[named] ?? named).replace(/^tutorials$/, "tutorial");
          if (mode === folder) return [];
          if (MODES.has(mode)) return [{ path, message: `the page says it is ${mode} but sits in ${folder}` }];
          return [{ path, message: `the front matter has no diataxis_type: ${folder}` }];
        }),
  },

  // Decision records
  {
    id: "adr-folder",
    skill: "decision-records",
    level: "required",
    run(repo) {
      // A folder named adr, adrs, or decisions that holds Markdown, anywhere but
      // docs/adr. One that holds only code is not a set of records.
      const folders = new Set();
      for (const path of repo.all) {
        if (!/\.mdx?$/i.test(path) || path.startsWith("docs/adr/") || NOT_RECORDS.test(path)) continue;
        const parts = path.split("/").slice(0, -1);
        const at = parts.findIndex((part) => RECORD_FOLDERS.has(part.toLowerCase()));
        if (at !== -1) folders.add(parts.slice(0, at + 1).join("/"));
      }
      return [...folders].map((path) => ({ path, message: "decision records belong in docs/adr" }));
    },
  },
  {
    id: "adr-name",
    skill: "decision-records",
    level: "required",
    run(repo) {
      const seen = new Map();
      return records(repo).flatMap((path) => {
        const name = path.slice("docs/adr/".length);
        const number = /^ADR-(\d{3})-[a-z0-9]+(-[a-z0-9]+)*\.md$/.exec(name)?.[1];
        if (!number) return [{ path, message: "the file name is not ADR-NNN-kebab-title.md; only README.md may sit beside the records" }];
        if (seen.has(number)) return [{ path, message: `the number ${number} is also used by ${seen.get(number)}` }];
        seen.set(number, name);
        return [];
      });
    },
  },
  {
    id: "adr-form",
    skill: "decision-records",
    level: "advice",
    run: (repo) =>
      records(repo).filter((path) => path.endsWith(".md")).flatMap((path) => {
        const text = repo.read(path);
        const block = frontMatter(text);
        if (block === null) return [{ path, message: "there is no front matter" }];
        const keys = topKeys(block);
        const problems = [];
        const absent = ADR_FIELDS.filter((field) => !keys.has(field));
        if (absent.length > 0) problems.push(`missing fields: ${absent.join(", ")}`);
        if (keys.has("status") && !ADR_STATUSES.includes(keys.get("status"))) {
          problems.push(`status '${keys.get("status")}' is not one of ${ADR_STATUSES.join(", ")}`);
        }
        if ((keys.get("description") ?? "").length > 300) problems.push("the description is over 300 characters");
        const lines = new Set(text.replace(FENCE, "").split(/\r?\n/).map((line) => line.trimEnd()));
        const headings = ADR_HEADINGS.filter((heading) => !lines.has(heading));
        if (headings.length > 0) problems.push(`missing headings: ${headings.join(", ")}`);
        return problems.map((message) => ({ path, message }));
      }),
  },

  // Continuous integration and supply chain
  {
    id: "ci-present",
    skill: "ci-security",
    level: "required",
    run: (repo) => (hasWorkflows(repo) ? [] : [{ path: ".github/workflows", message: "there is no workflow" }]),
  },
  {
    id: "ci-pins",
    skill: "ci-security",
    level: "required",
    run: (repo) =>
      [...workflows(repo), ...repo.match(/(^|\/)action\.ya?ml$/)].flatMap((path) =>
        usesRefs(repo.read(path))
          .filter(({ ref }) => !ref.startsWith("./") && !/^docker:\/\/.+@sha256:[0-9a-f]{64}$/.test(ref))
          .filter(({ ref }) => !SHA.test(ref.split("@").at(-1)))
          .map(({ line, ref }) => ({ path, line, message: `'${ref}' is not pinned to a full commit SHA` })),
      ),
  },
  {
    id: "ci-permissions",
    skill: "ci-security",
    level: "required",
    run: (repo) =>
      workflows(repo)
        .filter((path) => !/^permissions:/m.test(repo.read(path)))
        .map((path) => ({ path, message: "there is no top-level permissions block" })),
  },
  {
    id: "ci-actionlint",
    skill: "ci-security",
    level: "required",
    when: hasWorkflows,
    run: (repo) =>
      /actionlint/i.test(gateText(repo)) ? [] : [{ path: ".github/workflows", message: "nothing runs actionlint" }],
  },
  {
    id: "ci-secret-scan",
    skill: "ci-security",
    level: "required",
    when: hasWorkflows,
    run: (repo) =>
      /gitleaks|trufflehog|reusable-secrets/i.test(gateText(repo))
        ? []
        : [{ path: ".github/workflows", message: "no workflow scans for secrets" }],
  },
  {
    id: "ci-install",
    skill: "ci-security",
    level: "required",
    run: (repo) =>
      workflows(repo)
        .filter((path) => {
          const text = uncommented(repo.read(path));
          // A local action may do the installing, so a workflow that uses one is left alone.
          return /\bnpm (test|run)\b/.test(text) && !/\bnpm ci\b|uses:\s*\.\//.test(text);
        })
        .map((path) => ({ path, message: "npm scripts run, but nothing installs their packages with npm ci" })),
  },
  {
    id: "ci-dependency-scan",
    skill: "ci-security",
    level: "required",
    when: (repo) => hasWorkflows(repo) && repo.match(/(^|\/)(Cargo\.lock|package-lock\.json|uv\.lock)$/).length > 0,
    run: (repo) =>
      /osv|cargo[- ]deny|dependency-review/i.test(gateText(repo))
        ? []
        : [{ path: ".github/workflows", message: "there is a lockfile, but nothing scans it for known vulnerabilities" }],
  },
  {
    id: "ci-shellcheck",
    skill: "shell",
    level: "required",
    when: (repo) => hasWorkflows(repo) && scripts(repo).length > 0,
    run: (repo) =>
      /shellcheck/i.test(gateText(repo))
        ? []
        : [{ path: ".github/workflows", message: "there are shell scripts, but nothing runs ShellCheck" }],
  },
  {
    id: "ci-dependabot",
    skill: "ci-security",
    level: "required",
    run(repo) {
      const path = repo.has(".github/dependabot.yaml") ? ".github/dependabot.yaml" : ".github/dependabot.yml";
      if (!repo.has(path)) return [{ path, message: "there is no Dependabot configuration" }];
      const text = repo.read(path);
      const wanted = ECOSYSTEMS.filter(([, file]) => repo.match(file).length > 0).map(([name]) => name);
      if (hasWorkflows(repo)) wanted.push("github-actions");
      return wanted
        .filter((name) => !new RegExp(`package-ecosystem:\\s*["']?${name}["']?\\s*(#.*)?$`, "m").test(text))
        .map((name) => ({ path, message: `the ${name} ecosystem is not covered` }));
    },
  },
  {
    id: "ci-waiver-expiry",
    skill: "ci-security",
    level: "required",
    run: (repo) =>
      repo.match(/(^|\/)osv-scanner\.toml$/).flatMap((path) => {
        const text = repo.read(path).replace(/^\s*#.*$/gm, "");
        return text
          .split(/^\s*\[\[/m)
          .filter((table) => /^\s*IgnoredVulns\s*\]\]/.test(table) && !/^\s*ignoreUntil\s*=/m.test(table))
          .map((table) => ({ path, message: `the waiver for ${/^\s*id\s*=\s*["']([^"']+)/m.exec(table)?.[1] ?? "an entry"} has no ignoreUntil date` }));
      }),
  },
  {
    id: "ci-sample-vex",
    skill: "repo-layout",
    level: "required",
    run: (repo) =>
      repo
        .match(/^\.vex\/.+\.json$/)
        .filter((path) => /CVE-0000-0+/.test(repo.read(path)))
        .map((path) => ({ path, message: "this still holds the template's sample vulnerability" })),
  },
  {
    id: "ci-node-version",
    skill: "typescript",
    level: "required",
    run: (repo) =>
      workflows(repo).flatMap((path) =>
        repo
          .read(path)
          .split(/\r?\n/)
          .flatMap((line, index) =>
            /node-version:\s*["']?(lts\/\*|latest|node|current)["']?/.test(line)
              ? [{ path, line: index + 1, message: "the Node version floats; name the current LTS major" }]
              : [],
          ),
      ),
  },
  {
    id: "release-trigger",
    skill: "releases",
    level: "required",
    run: (repo) =>
      workflows(repo)
        .filter((path) => /\brelease\b/.test(triggers(repo.read(path))) && /gh release upload/.test(repo.read(path)))
        .map((path) => ({ path, message: "files are uploaded after the release is public; start from the tag and publish last" })),
  },
  {
    id: "release-attest",
    skill: "releases",
    // Advice: it reads text, and a release can attest in ways it cannot see.
    level: "advice",
    run: (repo) =>
      workflows(repo).flatMap((path) => {
        const text = repo.read(path);
        const own = releaseSteps(text);
        if (!own.publishes) return [];
        // The work may be split: this workflow is called or started by another,
        // runs after a release that one made, or calls a local workflow or
        // action. Then look in every workflow and local action.
        const split = own.callsLocal || /\b(workflow_call|workflow_run|release)\b/.test(triggers(text));
        const others = split ? [...workflows(repo), ...repo.match(/^\.github\/actions\/.+\.ya?ml$/)].map((other) => releaseSteps(repo.read(other))) : [];
        const attests = own.attests || others.some((steps) => steps.attests);
        const verifies = own.verifies || others.some((steps) => steps.verifies);
        if (!attests) return [{ path, message: "this publishes, and no attestation step is visible; attest every file, then verify, then publish" }];
        if (!verifies) return [{ path, message: "this attests, and no verification step is visible; verify every attestation in a job that publishing needs" }];
        return [];
      }),
  },
  {
    id: "hooks-present",
    skill: "testing",
    level: "advice",
    when: (repo) => hasRust(repo) || hasNode(repo) || hasPython(repo),
    run: (repo) => missing(repo, ".githooks/pre-commit", "there are no local hooks in .githooks; turning them on replaces a global core.hooksPath"),
  },

  // Rust
  {
    id: "rust-workspace",
    skill: "rust",
    level: "required",
    when: hasRust,
    run(repo) {
      const text = repo.read("Cargo.toml");
      const problems = [];
      if (!/^\[workspace\]/m.test(text) || /^\[package\]/m.test(text)) problems.push("the root is not a virtual workspace");
      if (!/^edition\s*=\s*"2024"/m.test(text)) problems.push("the edition is not set to 2024 in [workspace.package]");
      if (!/^rust-version\s*=/m.test(text)) problems.push("there is no rust-version");
      return problems.map((message) => ({ path: "Cargo.toml", message }));
    },
  },
  {
    id: "rust-lints",
    skill: "rust",
    level: "required",
    when: hasRust,
    run(repo) {
      const text = repo.read("Cargo.toml");
      const problems = [];
      if (!/^unsafe_code\s*=\s*"forbid"/m.test(text)) problems.push({ path: "Cargo.toml", message: "unsafe_code is not forbidden" });
      const open = RUST_DENIED.filter((name) => !new RegExp(`^${name}\\s*=\\s*"deny"`, "m").test(text));
      if (open.length > 0) problems.push({ path: "Cargo.toml", message: `lints not denied: ${open.join(", ")}` });
      for (const path of repo.match(/^crates\/[^/]+\/Cargo\.toml$/)) {
        if (!/^\[lints\]\s*\r?\nworkspace\s*=\s*true/m.test(repo.read(path))) {
          problems.push({ path, message: "the crate does not inherit the workspace lints" });
        }
      }
      return problems;
    },
  },
  {
    id: "rust-files",
    skill: "rust",
    level: "required",
    when: hasRust,
    run: (repo) => ["Cargo.lock", "clippy.toml", "rustfmt.toml", "deny.toml"].flatMap((path) => missing(repo, path, `there is no ${path}`)),
  },

  // TypeScript and JavaScript
  {
    id: "ts-strict",
    skill: "typescript",
    level: "required",
    when: hasTypeScript,
    run: (repo) =>
      repo.match(/(^|\/)tsconfig[^/]*\.json$/).flatMap((path) => {
        let config;
        try {
          config = parseJsonc(repo.read(path));
        } catch {
          return [{ path, message: "the file is not valid JSON" }];
        }
        // A config that extends another, or lists references, may set them there, so
        // only a flag that it turns off itself counts.
        const elsewhere = Boolean(config.extends || config.references);
        const off = STRICT_FLAGS.filter((flag) => {
          const value = config.compilerOptions?.[flag];
          return elsewhere ? value === false : value !== true;
        });
        return off.length > 0 ? [{ path, message: `flags not on: ${off.join(", ")}` }] : [];
      }),
  },
  {
    id: "node-package",
    skill: "typescript",
    level: "required",
    when: hasNode,
    run(repo) {
      const path = "package.json";
      const config = json(repo, path);
      if (config === null) return [{ path, message: "the file is not valid JSON" }];
      const problems = [];
      if (config.type !== "module") problems.push('"type" is not "module"');
      if (!config.engines?.node) problems.push("engines.node is not set");
      const loose = Object.entries({ ...config.dependencies, ...config.devDependencies })
        .filter(([, version]) => /^[\^~><*]|^latest$/.test(version))
        .map(([name]) => name);
      if (loose.length > 0) problems.push(`versions not exact: ${loose.join(", ")}`);
      if (!repo.has("package-lock.json")) problems.push("there is no package-lock.json");
      return problems.map((message) => ({ path, message }));
    },
  },
  {
    id: "ts-lint",
    skill: "typescript",
    level: "required",
    when: hasTypeScript,
    run: (repo) =>
      repo.match(/(^|\/)eslint\.config\.[cm]?[jt]s$/).length > 0 ? [] : [{ path: "eslint.config.mjs", message: "there is no ESLint configuration" }],
  },
  {
    id: "ts-file-names",
    skill: "typescript",
    level: "advice",
    when: hasTypeScript,
    run(repo) {
      const camel = repo.match(/(^|\/)(src|tests?)\/(.+\/)?[a-z][a-z0-9]*[A-Z][^/]*\.ts$/);
      return camel.length > 0 ? [{ path: "", message: `file names in camelCase (${camel.length}): ${camel.slice(0, 5).join(", ")}${camel.length > 5 ? ", and more" : ""}` }] : [];
    },
  },

  // Python
  {
    id: "python-tools",
    skill: "python",
    level: "required",
    when: hasPython,
    run(repo) {
      const configs = repo.match(/(^|\/)pyproject\.toml$/);
      if (configs.length === 0) return [{ path: "pyproject.toml", message: "there is Python but no pyproject.toml with ruff, mypy, and pytest settings" }];
      const text = configs.map((path) => repo.read(path)).join("\n");
      const problems = [];
      if (!/^\[tool\.ruff/m.test(text)) problems.push("ruff is not configured");
      if (!/^\[tool\.mypy\]\n(?:(?!\[[\w.]+\]\s*$).*\n)*?strict\s*=\s*true/m.test(text)) problems.push("mypy is not strict");
      if (repo.match(/(^|\/)uv\.lock$/).length === 0) problems.push("there is no uv.lock");
      return problems.map((message) => ({ path: configs[0], message }));
    },
  },

  // Shell
  {
    id: "shell-strict",
    skill: "shell",
    level: "required",
    run: (repo) =>
      // A file in lib/ is sourced, and must not change its caller's options.
      scripts(repo)
        .filter((path) => !/(^|\/)lib\//.test(path))
        .filter((path) => /^#!.*\bbash\b/.test(repo.read(path)) && !isStrict(repo.read(path)))
        .map((path) => ({ path, message: "the script does not set -euo pipefail" })),
  },
  {
    id: "step-cannot-fail",
    skill: "testing",
    level: "required",
    run: (repo) =>
      // `.lock.yml` workflows are generated, so nobody can fix them by hand.
      [...workflows(repo).filter((path) => !path.endsWith(".lock.yml")), ...["justfile", "Makefile", "package.json"].filter(repo.has)].flatMap((path) =>
        repo
          .read(path)
          .split(/\r?\n/)
          .flatMap((line, index) =>
            /\b(test(?!\s+(?:-[a-zA-Z]\s|["$!]))|pytest|lint|clippy|ruff|mypy|check|audit)\b.*\|\|\s*(true|echo|:)(\s|"|$)/.test(line) && !/^\s*#/.test(line)
              ? [{ path, line: index + 1, message: `this step hides its own failure: ${line.trim()}` }]
              : [],
          ),
      ),
  },

  // Tests and coverage
  {
    id: "tests-present",
    skill: "testing",
    level: "required",
    when: (repo) => hasRust(repo) || hasNode(repo) || hasPython(repo),
    run: (repo) =>
      repo.match(/(^|\/)(tests?|__tests__)\/.+\.(rs|py|[cm]?[jt]sx?)$|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$/).length > 0 ||
      repo.match(/\.rs$/).some((path) => /#\[test\]/.test(repo.read(path)))
        ? []
        : [{ path: "", message: "there are no tests" }],
  },
  {
    id: "coverage-threshold",
    skill: "testing",
    level: "required",
    when: (repo) => hasRust(repo) || hasTypeScript(repo) || hasPython(repo),
    run(repo) {
      const places = [
        ...workflows(repo),
        ...repo.match(/(^|\/)(justfile|package\.json|pyproject\.toml|\.coveragerc|vitest\.config\.[cm]?[jt]s|vite\.config\.[cm]?[jt]s)$/),
      ];
      const text = places.map((path) => repo.read(path)).join("\n");
      return /fail-under[\w-]*[\s=]+\d|fail_under\s*=\s*\d|thresholds\s*:|test-coverage-lines[\s=]+\d/.test(text)
        ? []
        : [{ path: "", message: "no coverage threshold is enforced; the standard is 90%" }];
    },
  },

  // Claude Code plugins
  {
    id: "plugin-overrides",
    skill: "claude-plugins",
    level: "required",
    when: hasPlugin,
    run: (repo) =>
      repo
        .match(/(^|\/)\.claude-plugin\/plugin\.json$/)
        .map((path) => path.replace(/\.claude-plugin\/plugin\.json$/, "package.json"))
        .filter((path) => json(repo, path)?.overrides)
        .map((path) => ({ path, message: "npm overrides here make Claude Code skip installing the plugin's packages" })),
  },
];

function json(repo, path) {
  if (!repo.has(path)) return undefined;
  try {
    return JSON.parse(repo.read(path));
  } catch {
    return null;
  }
}

/** Reported first: checks that cannot fail, then what exposes the project. */
const FIRST = ["step-cannot-fail", "ci-install", "tests-present", "layout-env-file", "ci-pins", "ci-permissions", "ci-secret-scan", "release-trigger", "coverage-threshold"];
const rank = ({ id }) => (FIRST.includes(id) ? FIRST.indexOf(id) : FIRST.length);

/** In the order they are reported: most serious first, then by area. */
export const CHECKS = Object.freeze([...checks].sort((a, b) => rank(a) - rank(b)));
