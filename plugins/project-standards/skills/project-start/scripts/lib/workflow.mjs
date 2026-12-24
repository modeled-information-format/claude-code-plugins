// Reads a GitHub workflow or a composite action as what it is: YAML that holds
// steps, and steps that hold shell commands. The release check judges those
// steps and commands, never the raw text, so that a word in a comment, a step
// name, a description, or a quoted argument is not taken for a command.
//
// The YAML reader covers what workflows use: block and flow mappings and
// sequences, block scalars, quoted and plain scalars, and comments. Every
// scalar is read as text. It needs no package. An anchor, an alias, and a tag
// are not resolved; workflows do not use them for steps.

const KEY = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#:"'[\]{},&*!|>%@`-][^:#]*?|-[^\s:#][^:#]*?)\s*:(?:\s+|$)/;
const BLOCK_SCALAR = /^([|>])([+-]?\d?|\d?[+-]?)\s*(?:#.*)?$/;

/** The text of a scalar: its comment removed, and its quotes if it has them. */
function scalar(text) {
  const value = text.trim();
  if (value.startsWith('"')) {
    const end = /^"((?:[^"\\]|\\.)*)"/.exec(value);
    if (end) return end[1].replace(/\\(.)/g, (_, char) => ({ n: "\n", t: "\t" })[char] ?? char);
  }
  if (value.startsWith("'")) {
    const end = /^'((?:[^']|'')*)'/.exec(value);
    if (end) return end[1].replaceAll("''", "'");
  }
  return uncomment(value);
}

/** A line with its comment removed: a `#` at the start or after a space, outside quotes. */
function uncomment(line) {
  let quote = "";
  for (let at = 0; at < line.length; at += 1) {
    const char = line[at];
    if (quote !== "") {
      if (char === "\\" && quote === '"') at += 1;
      else if (char === quote) quote = "";
    } else if ((char === '"' || char === "'") && (at === 0 || /[\s,[{:]/.test(line[at - 1]))) quote = char;
    else if (char === "#" && (at === 0 || /\s/.test(line[at - 1]))) return line.slice(0, at).trim();
  }
  return line.trim();
}

/**
 * A flow collection, `[a, b]` or `{a: b}`, as a list or a mapping. Returns
 * undefined for text that is not one, so the caller keeps the text.
 */
function flow(text) {
  let at = 0;
  const space = () => {
    while (at < text.length && /\s/.test(text[at])) at += 1;
  };
  const close = (end) => {
    space();
    if (text[at] === ",") at += 1;
    else if (text[at] !== end) throw new SyntaxError("flow");
  };
  function item(stops) {
    space();
    if (at >= text.length) throw new SyntaxError("flow");
    if (text[at] === "[") {
      const list = [];
      for (at += 1, space(); text[at] !== "]"; space()) {
        list.push(item(",]"));
        close("]");
      }
      at += 1;
      return list;
    }
    if (text[at] === "{") {
      const map = {};
      for (at += 1, space(); text[at] !== "}"; space()) {
        const key = String(item(":,}"));
        space();
        map[key] = text[at] === ":" ? ((at += 1), item(",}")) : null;
        close("}");
      }
      at += 1;
      return map;
    }
    if (text[at] === '"' || text[at] === "'") {
      const found = text[at] === '"' ? /^"(?:[^"\\]|\\.)*"/.exec(text.slice(at)) : /^'(?:[^']|'')*'/.exec(text.slice(at));
      if (!found) throw new SyntaxError("flow");
      at += found[0].length;
      return scalar(found[0]);
    }
    const from = at;
    for (; at < text.length; at += 1) {
      // A `${{ }}` expression is one piece, braces and all.
      if (text.startsWith("${{", at)) at = text.indexOf("}}", at) === -1 ? text.length : text.indexOf("}}", at) + 1;
      else if (text[at] === ":" ? stops.includes(":") && /^(\s|$)/.test(text.slice(at + 1)) : stops.includes(text[at])) break;
    }
    const plain = text.slice(from, at).trim();
    return plain === "" || plain === "~" || plain === "null" ? null : plain;
  }
  try {
    const found = item("");
    space();
    return at === text.length ? found : undefined;
  } catch {
    return undefined;
  }
}

const indentOf = (line) => line.search(/\S/);
const isBlank = (line) => line.trim() === "" || line.trim().startsWith("#");

/**
 * Parse YAML text into mappings (objects), sequences (arrays), and strings.
 * Returns null for text it cannot read, so a caller can stay silent.
 */
export function parseYaml(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((line) => line.replace(/^\t+/, (tabs) => "  ".repeat(tabs.length)));
  let at = 0;

  const skipBlank = () => {
    while (at < lines.length && (isBlank(lines[at]) || /^(---|\.\.\.)\s*(#.*)?$/.test(lines[at]))) at += 1;
  };

  function blockScalar(style, parent) {
    const body = [];
    while (at < lines.length && (lines[at].trim() === "" || indentOf(lines[at]) > parent)) body.push(lines[at++]);
    while (body.length > 0 && body.at(-1).trim() === "") body.pop();
    const indent = Math.min(...body.filter((line) => line.trim() !== "").map(indentOf));
    const kept = body.map((line) => line.slice(indent));
    if (style === "|") return kept.join("\n");
    // Folded: a break between two plain lines becomes a space. A blank line
    // and a more-indented line keep the breaks around them.
    const plain = (line) => line !== undefined && line !== "" && !/^\s/.test(line);
    return kept.reduce((folded, line, index) => folded + (index === 0 ? "" : plain(line) && plain(kept[index - 1]) ? " " : "\n") + line, "");
  }

  /** The value after `key:` or `- `, where `parent` is the indent of that line. */
  function value(rest, parent) {
    const header = BLOCK_SCALAR.exec(rest.trim());
    if (header) return blockScalar(header[1], parent);
    if (rest.trim() === "" || rest.trim().startsWith("#")) {
      skipBlank();
      if (at >= lines.length) return null;
      const next = indentOf(lines[at]);
      if (next > parent || (next === parent && /^\s*-(\s|$)/.test(lines[at]))) return block(next);
      return null;
    }
    // A scalar or a flow collection may run on over more-indented lines.
    const parts = [rest.trim()];
    while (at < lines.length && lines[at].trim() !== "" && indentOf(lines[at]) > parent) parts.push(lines[at++].trim());
    if (/^["']/.test(parts[0])) return scalar(parts.join(" "));
    const text = parts.map(uncomment).filter(Boolean).join(" ");
    return /^[[{]/.test(text) ? flow(text) ?? text : text;
  }

  function mapping(indent) {
    const result = {};
    for (skipBlank(); at < lines.length && indentOf(lines[at]) === indent; skipBlank()) {
      const line = lines[at].slice(indent);
      const key = KEY.exec(line);
      if (!key) break;
      at += 1;
      result[scalar(key[1])] = value(line.slice(key[0].length), indent);
    }
    return result;
  }

  function sequence(indent) {
    const result = [];
    for (skipBlank(); at < lines.length && indentOf(lines[at]) === indent && /^-(\s|$)/.test(lines[at].slice(indent)); skipBlank()) {
      const rest = lines[at].slice(indent + 1);
      const inner = rest.search(/\S/);
      if (inner !== -1 && KEY.test(rest.slice(inner))) {
        // `- key: value` starts a mapping whose keys line up with `key`.
        lines[at] = " ".repeat(indent + 1) + rest;
        result.push(mapping(indent + 1 + inner));
      } else {
        at += 1;
        result.push(value(rest, indent));
      }
    }
    return result;
  }

  function block(indent) {
    return /^-(\s|$)/.test(lines[at].slice(indent)) ? sequence(indent) : mapping(indent);
  }

  skipBlank();
  if (at >= lines.length) return null;
  const result = block(indentOf(lines[at]));
  skipBlank();
  return at >= lines.length ? result : null;
}

/**
 * The commands in a shell script, each as its list of words. Quotes group a
 * word and are removed, a `#` starts a comment only at the start of a word,
 * a backslash joins lines, and `;`, `&&`, `||`, `|`, `&`, and a line break end a
 * command. A here-document's body is data, and is skipped. A `${{ }}`
 * expression is one word, EXPRESSION, whatever it holds.
 */
export function shellCommands(script) {
  const text = script.replace(/\$\{\{[\s\S]*?\}\}/g, "EXPRESSION").replace(/\\\r?\n/g, " ");
  const commands = [];
  let words = [];
  let word = null;
  let heredocs = [];
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (char === "'" || char === '"') {
      const close = char === "'" ? text.indexOf("'", at + 1) : closingQuote(text, at + 1);
      const end = close === -1 ? text.length : close;
      word = (word ?? "") + text.slice(at + 1, end).replace(char === '"' ? /\\(["\\$`])/g : /$^/, "$1");
      at = end;
    } else if (char === "\\" && at + 1 < text.length) {
      word = (word ?? "") + text[(at += 1)];
    } else if (char === "#" && word === null) {
      while (at + 1 < text.length && text[at + 1] !== "\n") at += 1;
    } else if (text.startsWith("<<<", at)) {
      // A here-string: the word after it is an argument, not a body.
      word = (word ?? "") + "<<<";
      at += 2;
    } else if (char === "<" && text[at + 1] === "<") {
      const tag = /^<<-?\s*(["']?)([A-Za-z_][\w-]*)\1/.exec(text.slice(at));
      if (tag) {
        heredocs.push(tag[2]);
        at += tag[0].length - 1;
      } else word = (word ?? "") + char;
    } else if (char === "\n") {
      endCommand();
      // Skip the body of each here-document that this line opened.
      for (const tag of heredocs) {
        const end = new RegExp(`^[ \\t]*${tag}[ \\t]*$`, "m").exec(text.slice(at + 1));
        at = end ? at + 1 + end.index + end[0].length - 1 : text.length;
      }
      heredocs = [];
    } else if (";|&()".includes(char)) {
      endCommand();
    } else if (/\s/.test(char)) {
      endWord();
    } else {
      word = (word ?? "") + char;
    }
  }
  endCommand();
  return commands;
}

function closingQuote(text, from) {
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === "\\") at += 1;
    else if (text[at] === '"') return at;
  }
  return -1;
}

/** Words that may stand before the tool a command runs. */
const BEFORE_TOOL = new Set(["sudo", "env", "time", "command", "exec", "nohup", "npx", "pipx", "if", "then", "else", "elif", "do", "while", "until", "!", "{"]);
const REGISTRY_TOOLS = { npm: "publish", pnpm: "publish", yarn: "publish", cargo: "publish", uv: "publish", twine: "upload" };
/** Subcommands that take a name, so `publish` after one is a name and not the verb. */
const OTHER_VERBS = new Set(["run", "run-script", "exec", "help", "install", "i", "add", "remove", "ci", "test", "view", "info", "search", "audit"]);
const off = (value) => value === undefined || value === null || /^(false|no|off|0|)$/i.test(String(value).trim());
const flag = (words, name) => words.some((word) => word === name || (word.startsWith(`${name}=`) && !off(word.slice(name.length + 1))));
const after = (list, word) => (list.includes(word) ? list[list.indexOf(word) + 1] ?? "" : "");

/** What one shell command does about a release. */
export function commandFacts(all) {
  const assignments = [];
  let words = [...all];
  while (words.length > 0 && (BEFORE_TOOL.has(words[0]) || words[0].startsWith("-") || /^[A-Za-z_]\w*=/.test(words[0]))) {
    if (words[0].includes("=")) assignments.push(words[0]);
    words = words.slice(1);
  }
  // `python -m twine upload` runs twine.
  if (/^python[\d.]*$/.test(words[0] ?? "") && words[1] === "-m") words = words.slice(2);
  const tool = (words[0] ?? "").split("/").at(-1);
  const facts = { publishes: false, attests: false, verifies: false, npm: false };
  const sub = words.slice(1).filter((word) => !word.startsWith("-"));

  if (tool in REGISTRY_TOOLS && sub.includes(REGISTRY_TOOLS[tool]) && !OTHER_VERBS.has(sub[0])) {
    const dry = flag(words, "--dry-run") || (tool === "cargo" && words.includes("-n"));
    facts.publishes = !dry;
    facts.npm = !dry && tool !== "cargo" && tool !== "uv" && tool !== "twine";
    facts.attests = !dry && (flag(words, "--provenance") || assignments.some((entry) => /^NPM_CONFIG_PROVENANCE=/i.test(entry) && !off(entry.split("=")[1])));
  }
  if (tool === "npm" && sub[0] === "audit" && sub[1] === "signatures") facts.verifies = true;
  if (tool === "gh") {
    const verb = after(sub, "release");
    // A draft is not public until an edit says so.
    if ((verb === "create" && !flag(words, "--draft")) || verb === "upload") facts.publishes = true;
    if (verb === "edit" && words.includes("--draft=false")) facts.publishes = true;
    if (verb === "verify" || verb === "verify-asset" || after(sub, "attestation") === "verify") facts.verifies = true;
  }
  if (tool === "docker" || tool === "podman") {
    const build = sub[0] === "build" || (sub[0] === "buildx" && sub[1] === "build");
    const pushes = flag(words, "--push") || words.some((word) => /type=registry|push=true/.test(word));
    if (sub[0] === "push" || (sub[0] === "image" && sub[1] === "push") || (build && pushes)) facts.publishes = true;
    if (build && (flag(words, "--provenance") || flag(words, "--sbom") || flag(words, "--attest"))) facts.attests = true;
  }
  if (tool === "cosign") {
    if (/^(sign|sign-blob|attest|attest-blob)$/.test(sub[0] ?? "")) facts.attests = true;
    if (/^verify/.test(sub[0] ?? "")) facts.verifies = true;
  }
  if (tool === "slsa-verifier") facts.verifies = true;
  return facts;
}

const PUBLISH_ACTIONS = /^(softprops\/action-gh-release|ncipollo\/release-action|pypa\/gh-action-pypi-publish)@/;
const IMAGE_ACTION = /^docker\/build-push-action@/;
const ATTEST_ACTIONS =
  /^actions\/attest[\w-]*@|^slsa-framework\/slsa-github-generator\/|^sigstore\/gh-action-sigstore-python@|\/(sign-and-attest|attest-release|reusable-attest-scan|reusable-cosign-sign)\.ya?ml@/;
const VERIFY_ACTIONS = /\/(verify-attestation|reusable-verify-gates)\.ya?ml@/;

const asMap = (value) => (value !== null && typeof value === "object" && !Array.isArray(value) ? value : {});
const asList = (value) => (Array.isArray(value) ? value : []);

/** Every step of a workflow or a composite action, with the `env` that reaches it. */
export function stepsOf(doc) {
  const steps = [];
  const top = asMap(asMap(doc).env);
  for (const job of Object.values(asMap(asMap(doc).jobs))) {
    const env = { ...top, ...asMap(asMap(job).env) };
    if (typeof asMap(job).uses === "string") steps.push({ uses: job.uses, with: asMap(job.with), env });
    for (const step of asList(asMap(job).steps)) steps.push({ ...asMap(step), with: asMap(asMap(step).with), env: { ...env, ...asMap(asMap(step).env) } });
  }
  for (const step of asList(asMap(asMap(doc).runs).steps)) steps.push({ ...asMap(step), with: asMap(asMap(step).with), env: { ...top, ...asMap(asMap(step).env) } });
  return steps;
}

/** What one step does about a release, and the local file it calls, if any. */
function stepFacts(step) {
  const facts = { publishes: false, attests: false, verifies: false, npm: false, local: null };
  const uses = typeof step.uses === "string" ? step.uses.trim() : "";
  if (uses.startsWith("./")) facts.local = uses.slice(2).replace(/\/+$/, "");
  if (PUBLISH_ACTIONS.test(uses)) facts.publishes = true;
  if (IMAGE_ACTION.test(uses)) {
    // The action pushes when `push` is anything but off, and BuildKit attests
    // provenance by default for a pushed image unless it is turned off.
    facts.publishes = !off(step.with.push);
    facts.attests = facts.publishes && (!off(step.with.sbom) || step.with.provenance === undefined || !off(step.with.provenance));
  }
  // The PyPI action attests what it uploads unless told not to.
  if (/^pypa\/gh-action-pypi-publish@/.test(uses) && (step.with.attestations === undefined || !off(step.with.attestations))) facts.attests = true;
  if (ATTEST_ACTIONS.test(uses)) facts.attests = true;
  if (VERIFY_ACTIONS.test(uses)) facts.verifies = true;
  if (typeof step.run === "string") {
    const provenance = Object.entries(step.env).some(([name, value]) => /^NPM_CONFIG_PROVENANCE$/i.test(name) && !off(value));
    for (const words of shellCommands(step.run)) {
      const found = commandFacts(words);
      facts.publishes ||= found.publishes;
      facts.attests ||= found.attests || (found.publishes && provenance);
      facts.verifies ||= found.verifies;
      facts.npm ||= found.npm;
    }
  }
  return facts;
}

/**
 * What a workflow does about a release, with every local action and local
 * workflow it calls read as part of it. `read` returns a file's text, or an
 * empty string. `npm` says an npm-family tool publishes, since a package's
 * own settings can turn provenance on. Returns null when the workflow cannot
 * be read as YAML.
 */
export function releaseFacts(path, read) {
  const facts = { publishes: false, attests: false, verifies: false, npm: false, triggers: [] };
  const seen = new Set();
  const visit = (file, top) => {
    if (seen.has(file)) return true;
    seen.add(file);
    const doc = parseYaml(read(file));
    if (doc === null) return false;
    if (top) {
      const on = asMap(doc).on ?? asMap(doc).true;
      facts.triggers = typeof on === "string" ? on.replace(/[[\],]/g, " ").split(/\s+/).filter(Boolean) : Array.isArray(on) ? on.map(String) : Object.keys(asMap(on));
    }
    for (const step of stepsOf(doc)) {
      const found = stepFacts(step);
      facts.publishes ||= found.publishes;
      facts.attests ||= found.attests;
      facts.verifies ||= found.verifies;
      facts.npm ||= found.npm;
      if (found.local === null) continue;
      const target = /\.ya?ml$/.test(found.local) ? [found.local] : [`${found.local}/action.yml`, `${found.local}/action.yaml`];
      for (const candidate of target) if (read(candidate) !== "") visit(candidate, false);
    }
    return true;
  };
  return visit(path, true) ? facts : null;
}
