// Reads a GitHub workflow or a composite action as what it is: YAML that holds
// steps, and steps that hold shell commands. The release check judges those
// steps and commands, never the raw text, so that a word in a comment, a step
// name, a description, or a quoted argument is not taken for a command.
//
// The YAML reader covers what workflows use: block and flow mappings and
// sequences, anchors and aliases, block scalars, quoted and plain scalars, and
// comments. Every scalar is read as text, and a tag is not applied. It needs
// no package.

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
 * undefined for text that is not one, so the caller keeps the text. An alias
 * in it is looked up in `anchors`.
 */
function flow(text, anchors) {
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
      // A bracket cannot stand inside a plain scalar of a flow collection.
      else if ("[]{}".includes(text[at])) throw new SyntaxError("flow");
    }
    const plain = text.slice(from, at).trim();
    if (plain.startsWith("*")) return anchors.get(plain.slice(1)) ?? null;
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
    const indent = body.reduce((least, line) => (line.trim() === "" ? least : Math.min(least, indentOf(line))), Infinity);
    const kept = body.map((line) => line.slice(indent));
    if (style === "|") return kept.join("\n");
    // Folded: a break between two plain lines becomes a space. A blank line
    // and a more-indented line keep the breaks around them.
    const plain = (line) => line !== undefined && line !== "" && !/^\s/.test(line);
    return kept.reduce((folded, line, index) => folded + (index === 0 ? "" : plain(line) && plain(kept[index - 1]) ? " " : "\n") + line, "");
  }

  const anchors = new Map();
  const NAME = "[^\\s,[\\]{}]+";

  /**
   * The value after `key:` or `- `, where `parent` is the indent of that line.
   * Under a key, a sequence may sit at the key's own indent.
   */
  function value(rest, parent, underKey) {
    const text = rest.trim();
    const anchor = new RegExp(`^&(${NAME})(\\s+|$)`).exec(text);
    if (anchor) {
      const found = value(text.slice(anchor[0].length), parent, underKey);
      anchors.set(anchor[1], found);
      return found;
    }
    const alias = new RegExp(`^\\*(${NAME})\\s*(#.*)?$`).exec(text);
    if (alias) return anchors.get(alias[1]) ?? null;
    const header = BLOCK_SCALAR.exec(text);
    if (header) return blockScalar(header[1], parent);
    if (text !== "" && !text.startsWith("#")) return inline(text, parent);
    skipBlank();
    if (at >= lines.length) return null;
    const next = indentOf(lines[at]);
    const line = lines[at].slice(next);
    const item = /^-(\s|$)/.test(line);
    if (next === parent && item && underKey) return block(next);
    if (next <= parent) return null;
    if (item || KEY.test(line)) return block(next);
    // A scalar or a flow collection that starts on the line after its key.
    at += 1;
    return inline(line.trim(), parent);
  }

  /** Whether the lines from `at` on, after any blank ones, go on with a line indented past `parent`. */
  function goesOn(parent) {
    let next = at;
    while (next < lines.length && lines[next].trim() === "") next += 1;
    return next < lines.length && indentOf(lines[next]) > parent;
  }

  /**
   * A scalar or a flow collection, which may run on over more-indented lines.
   * In a scalar, a line break is a space and a blank line is a line break.
   */
  function inline(first, parent) {
    const parts = [first];
    const quote = /^["']/.test(first) ? first[0] : "";
    const closed = () => scalar(parts.join(" ")) !== uncomment(parts.join(" ")) || parts.join(" ").length < 2;
    while (at < lines.length && goesOn(parent) && !(quote !== "" && closed())) parts.push(lines[at++].trim());
    const fold = (pieces) => pieces.reduce((text, piece, index) => text + (index === 0 ? "" : piece === "" ? "\n" : pieces[index - 1] === "" ? "" : " ") + piece, "");
    if (quote !== "") return scalar(fold(parts));
    const kept = parts.map(uncomment);
    let text = fold(kept).trim();
    if (!/^[[{]/.test(text)) return text;
    // A flow collection ends where its brackets close, at whatever indent.
    text = kept.filter(Boolean).join(" ");
    const from = at;
    const whole = text;
    let found = flow(text, anchors);
    while (found === undefined && at < lines.length) {
      text += ` ${uncomment(lines[at++])}`;
      found = flow(text, anchors);
    }
    if (found !== undefined) return found;
    at = from;
    return whole;
  }

  function mapping(indent) {
    const result = {};
    for (skipBlank(); at < lines.length && indentOf(lines[at]) === indent; skipBlank()) {
      const line = lines[at].slice(indent);
      const key = KEY.exec(line);
      if (!key) break;
      at += 1;
      const name = scalar(key[1]);
      const found = value(line.slice(key[0].length), indent, true);
      // `<<` merges the keys of the mapping, or mappings, it is given.
      if (name === "<<") for (const merged of [found].flat()) for (const [k, v] of Object.entries(asMap(merged))) result[k] ??= v;
      else result[name] = found;
    }
    return result;
  }

  function sequence(indent) {
    const result = [];
    for (skipBlank(); at < lines.length && indentOf(lines[at]) === indent && /^-(\s|$)/.test(lines[at].slice(indent)); skipBlank()) {
      let rest = lines[at].slice(indent + 1);
      // `- &name key: value` names the mapping that the item starts.
      const anchor = new RegExp(`^(\\s*)&(${NAME})\\s+(?=\\S)`).exec(rest);
      if (anchor) rest = " ".repeat(anchor[0].length) + rest.slice(anchor[0].length);
      const inner = rest.search(/\S/);
      if (inner !== -1 && KEY.test(rest.slice(inner))) {
        // `- key: value` starts a mapping whose keys line up with `key`.
        lines[at] = " ".repeat(indent + 1) + rest;
        result.push(mapping(indent + 1 + inner));
      } else {
        at += 1;
        result.push(value(rest, indent, false));
      }
      if (anchor) anchors.set(anchor[2], result.at(-1));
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
 * a backslash before a line break joins the lines outside a comment, and `;`,
 * `&&`, `||`, `|`, `&`, a parenthesis, and a line break end a command. A here-document's body is data, and is skipped. A `${{ }}`
 * expression is one word, EXPRESSION, whatever it holds.
 */
export function shellCommands(script) {
  const text = script.replace(/\$\{\{[\s\S]*?\}\}/g, "EXPRESSION").replace(/\r\n/g, "\n");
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
      const inside = text.slice(at + 1, end);
      // Double quotes keep a backslash except before these four characters.
      word = (word ?? "") + (char === '"' ? inside.replace(/\\\n/g, "").replace(/\\(["\\$`])/g, "$1") : inside);
      at = end;
    } else if (char === "\\" && text[at + 1] === "\n") {
      // The command goes on with the next line.
      at += 1;
    } else if (char === "\\" && at + 1 < text.length) {
      word = (word ?? "") + text[(at += 1)];
    } else if (char === "#" && word === null) {
      while (at + 1 < text.length && text[at + 1] !== "\n") at += 1;
    } else if (text.startsWith("$((", at)) {
      // Arithmetic: `<<` in it is a shift, and it ends at `))`.
      const end = text.indexOf("))", at);
      const stop = end === -1 ? text.length : end + 2;
      word = (word ?? "") + text.slice(at, stop);
      at = stop - 1;
    } else if (text.startsWith("<<<", at)) {
      // A here-string: the word after it is an argument, not a body.
      word = (word ?? "") + "<<<";
      at += 2;
    } else if (char === "<" && text[at + 1] === "<") {
      const tag = /^<<(-?)\s*\\?(["']?)([A-Za-z_][\w-]*)\2/.exec(text.slice(at));
      if (tag) {
        heredocs.push({ name: tag[3], tabs: tag[1] === "-" });
        at += tag[0].length - 1;
      } else word = (word ?? "") + char;
    } else if (char === "\n") {
      endCommand();
      // Skip the body of each here-document that this line opened.
      for (const tag of heredocs) {
        const end = new RegExp(`^${tag.tabs ? "\\t*" : ""}${tag.name}$`, "m").exec(text.slice(at + 1));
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

const asMap = (value) => (value !== null && typeof value === "object" && !Array.isArray(value) ? value : {});
const asList = (value) => (Array.isArray(value) ? value : []);
const off = (value) => value === undefined || value === null || /^(false|no|off|0|)$/i.test(String(value).trim());
/** Only a literal yes. A variable or an expression may be either, so it is not one. */
const yes = (value) => /^(true|yes|on|1)$/i.test(String(value ?? "").trim());
const fixed = (value) => !/[$`]|EXPRESSION/.test(value);

/** Shell words that stand before a command and are not one. */
const KEYWORDS = new Set(["if", "then", "else", "elif", "do", "while", "until", "!", "{", "time", "command", "exec", "nohup", "builtin"]);
/**
 * Programs that run another command: the options of each that take a value,
 * and how many words of its own come before the command.
 */
const WRAPPERS = {
  sudo: { valued: ["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T", "-U", "--user", "--group"], own: 0 },
  env: { valued: ["-u", "-C", "-S", "--unset", "--chdir"], own: 0 },
  timeout: { valued: ["-s", "-k", "--signal", "--kill-after"], own: 1 },
  xargs: { valued: ["-I", "-n", "-P", "-L", "-d", "-E", "-s", "-a"], own: 0 },
  nice: { valued: ["-n", "--adjustment"], own: 0 },
  npx: { valued: ["-p", "--package"], own: 0 },
  bunx: { valued: ["-p", "--package"], own: 0 },
  uvx: { valued: ["--from", "--with", "-p", "--python"], own: 0 },
  pipx: { valued: ["--spec", "--python"], own: 1 },
};
/**
 * Package managers that run a tool for you: `pnpm exec <tool>`. The words
 * listed for each are its own that come before the tool.
 */
const RUNNERS = { npm: ["exec", "x"], pnpm: ["exec", "dlx"], yarn: ["exec", "dlx"], bun: ["x"], uv: ["run", "tool"], poetry: ["run"], pdm: ["run"], hatch: ["run"] };
/** For each tool, the options that take a value, so that the value is not read as a subcommand. */
const VALUED = {
  npm: ["--workspace", "-w", "--prefix", "-C", "--userconfig", "--registry", "--tag", "--otp", "--access", "--loglevel", "--cache"],
  pnpm: ["--filter", "-F", "--dir", "-C", "--workspace-dir", "--tag", "--registry", "--access", "--otp", "--loglevel"],
  yarn: ["--cwd", "--tag", "--registry", "--access", "--otp", "--new-version"],
  bun: ["--cwd", "--tag", "--registry", "--access", "--otp"],
  cargo: ["--config", "-C", "-Z", "--color", "--manifest-path", "--registry", "--index", "--token", "-p", "--package", "--features", "-F", "--target", "--target-dir", "-j", "--jobs", "--exclude"],
  uv: ["--directory", "--project", "--config-file", "--cache-dir", "--color", "--python", "-p", "--with", "--from"],
  gh: ["-R", "--repo", "--hostname"],
  docker: ["--config", "-c", "--context", "-H", "--host", "-l", "--log-level", "-f", "--file", "-p", "--project-name", "--profile", "--env-file", "--builder", "-t", "--tag", "--label", "--build-arg", "--platform", "--target", "--cache-from", "--cache-to", "--secret", "--ssh", "-o", "--output"],
  goreleaser: ["--skip", "-f", "--config", "--parallelism", "-p", "--timeout", "--release-notes"],
};
VALUED.podman = VALUED.docker;
/** Tools that publish a package with one subcommand. */
const PUBLISH_VERBS = { cargo: ["publish"], uv: ["publish"], twine: ["upload"], poetry: ["publish"], hatch: ["publish"], flit: ["publish"], pdm: ["publish"], maturin: ["publish", "upload"], lerna: ["publish"], changeset: ["publish"], gem: ["push"], helm: ["push"], oras: ["push"], crane: ["push"], goreleaser: ["release"] };
const NPM_FAMILY = new Set(["npm", "pnpm", "yarn", "bun"]);

/**
 * How an option is set in a command: undefined when it is absent, and else its
 * value, where `--name`, `--name=value`, and `--name true|false` are all read.
 */
function setting(words, name) {
  for (const [index, word] of words.entries()) {
    if (word === name) return /^(true|false)$/i.test(words[index + 1] ?? "") ? words[index + 1] : "true";
    if (word.startsWith(`${name}=`)) return word.slice(name.length + 1);
  }
  return undefined;
}
/** The value given to an option that takes one, in either form, or undefined. */
function given(words, ...names) {
  for (const [index, word] of words.entries()) {
    for (const name of names) {
      if (word === name) return words[index + 1] ?? "";
      if (name.startsWith("--") && word.startsWith(`${name}=`)) return word.slice(name.length + 1);
    }
  }
  return undefined;
}
/** A single-letter option, alone or among others: `-d`, `-dp`. */
const letter = (words, char) => words.some((word) => new RegExp(`^-[A-Za-z]*${char}[A-Za-z]*$`).test(word));

/** The words of a command that are neither options nor the values of options. */
function positionals(words, valued) {
  const found = [];
  for (let at = 1; at < words.length; at += 1) {
    if (valued.includes(words[at])) at += 1;
    else if (!/^[-+]/.test(words[at])) found.push(words[at]);
  }
  return found;
}

/** A command without the words that stand before its tool, and the variables set for it. */
function unwrap(all) {
  const assignments = [];
  let words = [...all];
  for (;;) {
    const name = (words[0] ?? "").split("/").at(-1);
    if (/^[A-Za-z_]\w*=/.test(words[0] ?? "")) assignments.push(words.shift());
    else if (KEYWORDS.has(name)) words.shift();
    else if (Object.hasOwn(WRAPPERS, name)) {
      words.shift();
      while ((words[0] ?? "").startsWith("-")) words.splice(0, WRAPPERS[name].valued.includes(words[0]) ? 2 : 1);
      words.splice(0, WRAPPERS[name].own);
    } else if (/^python[\d.]*$/.test(name) && words[1] === "-m") {
      // `python -m twine upload` runs twine.
      words.splice(0, 2);
    } else if (Object.hasOwn(RUNNERS, name)) {
      // `pnpm exec changeset publish`, `uv run twine upload`, and the short
      // form `pnpm changeset publish` all run the tool that is named.
      const pos = positionals(words, VALUED[name] ?? []);
      const runs = RUNNERS[name].includes(pos[0]) ? (pos[0] === "tool" ? 2 : 1) : Object.hasOwn(PUBLISH_VERBS, pos[0]) && !PUBLISH_VERBS[name]?.includes(pos[0]) ? 0 : -1;
      if (runs === -1) break;
      const tool = pos[runs];
      if (tool === undefined) break;
      words = words.slice(words.indexOf(tool, 1));
    } else break;
  }
  return { words, assignments };
}

/**
 * Whether a verification names this repository, as far as can be told. `own`
 * is `owner/name` or null. A value that holds a variable may be this
 * repository, and so may any value when the repository's own name is unknown.
 */
function ours(value, own, part) {
  if (value === undefined || own === null || !fixed(value)) return true;
  // A file name says nothing; only a reference with a host names an owner.
  if (part === "image" && !/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(:\d+)?\//.test(value)) return true;
  const [owner] = own.toLowerCase().split("/");
  const named = value.toLowerCase().replace(/^https?:\/\/|^github\.com\//g, "");
  if (part === "owner") return named === owner;
  if (part === "repo") return named === own.toLowerCase();
  return named.split(/[/:@]/).includes(owner);
}

/**
 * What one shell command does about a release:
 * - `publish`: null, or what it makes public: its `kind` (npm, image,
 *   release, package), whether the same command also attests it, and whether
 *   it turns attestation off;
 * - `attests`: it signs or attests files that another step publishes;
 * - `verifies`: null, "npm" for a check of npm's own signatures, or "any";
 * - `releases`: it makes or changes a GitHub release.
 */
export function commandFacts(all, own = null) {
  const { words, assignments } = unwrap(all);
  const tool = (words[0] ?? "").split("/").at(-1);
  const facts = { publish: null, attests: false, verifies: null, releases: false };
  const pos = positionals(words, VALUED[tool] ?? []);
  // A dry run is one only when the command says so outright.
  const dry = yes(setting(words, "--dry-run"));

  if (NPM_FAMILY.has(tool)) {
    // Yarn also has `yarn npm publish` and `yarn workspaces foreach npm publish`.
    const verb = tool === "yarn" && pos.includes("npm") ? pos[pos.indexOf("npm") + 1] : pos[0];
    if (verb === "publish" && !dry) {
      const flagged = setting(words, "--provenance") ?? assignments.map((entry) => /^NPM_CONFIG_PROVENANCE=(.*)$/i.exec(entry)?.[1]).find((value) => value !== undefined);
      facts.publish = { kind: "npm", attested: flagged !== undefined && !off(flagged), off: flagged !== undefined && off(flagged) };
    }
    if (tool === "npm" && pos[0] === "audit" && pos[1] === "signatures") facts.verifies = "npm";
  } else if (Object.hasOwn(PUBLISH_VERBS, tool) && PUBLISH_VERBS[tool].includes(pos[0])) {
    const skipped = (given(words, "--skip") ?? "").split(",").includes("publish") || yes(setting(words, "--skip-publish")) || yes(setting(words, "--snapshot"));
    if (!dry && !skipped && !(tool === "cargo" && letter(words, "n"))) facts.publish = { kind: "package", attested: false, off: false };
  }
  if (tool === "gh" && pos[0] === "release") {
    facts.releases = ["create", "edit", "upload"].includes(pos[1]);
    // A draft is not public until an edit says so.
    const draft = setting(words, "--draft");
    const publishes = pos[1] === "upload" || (pos[1] === "create" && !yes(draft) && !letter(words, "d")) || (pos[1] === "edit" && draft !== undefined && !yes(draft));
    if (publishes) facts.publish = { kind: "release", attested: false, off: false };
    if ((pos[1] === "verify" || pos[1] === "verify-asset") && ours(given(words, "-R", "--repo"), own, "repo")) facts.verifies = "any";
  }
  if (tool === "gh" && pos[0] === "attestation" && pos[1] === "verify") {
    if (ours(given(words, "-R", "--repo"), own, "repo") && ours(given(words, "-o", "--owner"), own, "owner")) facts.verifies = "any";
  }
  if (tool === "docker" || tool === "podman") {
    const verb = pos.filter((word, index) => !(index < 2 && ["compose", "image", "manifest", "buildx"].includes(word)))[0];
    const build = verb === "build" || verb === "bake";
    const outputs = words.flatMap((word, index) => (word === "-o" || word === "--output" ? [words[index + 1] ?? ""] : word.startsWith("--output=") ? [word] : []));
    const pushes = build && (!off(setting(words, "--push")) || outputs.some((output) => /type=registry|push=true/.test(output)));
    // BuildKit attests provenance for an image it pushes, unless told not to.
    // A plain `push` sends an image that some earlier command built, with nothing.
    const provenance = setting(words, "--provenance");
    const attested = (provenance === undefined || !off(provenance)) || !off(setting(words, "--sbom")) || setting(words, "--attest") !== undefined;
    if (verb === "push") facts.publish = { kind: "image", attested: false, off: false };
    else if (pushes) facts.publish = { kind: "image", attested, off: !attested };
  }
  if (tool === "cosign") {
    facts.attests = /^(sign|sign-blob|attest|attest-blob)$/.test(pos[0] ?? "");
    if (/^verify/.test(pos[0] ?? "") && ours(pos.at(-1), own, "image")) facts.verifies = "any";
  }
  if (tool === "slsa-verifier" && /^verify-/.test(pos[0] ?? "") && ours(given(words, "--source-uri"), own, "image")) facts.verifies = "any";
  return facts;
}

// GitHub reads the owner and the name of an action without regard to case.
const RELEASE_ACTIONS = /^(softprops\/action-gh-release|ncipollo\/release-action)@/i;
const PYPI_ACTION = /^pypa\/gh-action-pypi-publish@/i;
const IMAGE_ACTIONS = /^docker\/(build-push-action|bake-action)@/i;
const GORELEASER_ACTION = /^goreleaser\/goreleaser-action@/i;
const CHANGESETS_ACTION = /^changesets\/action@/i;
const ATTEST_ACTIONS =
  /^actions\/attest[\w-]*@|^slsa-framework\/slsa-github-generator\/|^sigstore\/gh-action-sigstore-python@|\/(sign-and-attest|attest-release|reusable-attest-scan|reusable-cosign-sign)\.ya?ml@/i;
const VERIFY_ACTIONS = /\/(verify-attestation|reusable-verify-gates)\.ya?ml@/i;
const PROVENANCE = /^NPM_CONFIG_PROVENANCE$/i;
const provenanceIn = (env) => Object.entries(env).find(([name]) => PROVENANCE.test(name))?.[1];

/**
 * Every step of a workflow or a composite action. Each has its job, the `env`
 * of the workflow and the job (`outer`), its own `env` (`own`), and the folder
 * its commands run in. `inherited` is the environment a composite action gets
 * from the step that calls it.
 */
export function stepsOf(doc, inherited = {}) {
  const steps = [];
  const top = { ...inherited, ...asMap(asMap(doc).env) };
  const folder = (...levels) => levels.map((level) => asMap(asMap(asMap(level).defaults).run)["working-directory"]).findLast((found) => typeof found === "string");
  const step = (found, job, outer, dir) => ({ ...asMap(found), with: asMap(asMap(found).with), outer, own: asMap(asMap(found).env), job, dir: asMap(found)["working-directory"] ?? dir ?? "" });
  for (const [name, job] of Object.entries(asMap(asMap(doc).jobs))) {
    const outer = { ...top, ...asMap(asMap(job).env) };
    if (typeof asMap(job).uses === "string") steps.push({ uses: job.uses, with: asMap(job.with), outer, own: {}, job: name, dir: "" });
    for (const found of asList(asMap(job).steps)) steps.push(step(found, name, outer, folder(doc, job)));
  }
  for (const found of asList(asMap(asMap(doc).runs).steps)) steps.push(step(found, "", top, undefined));
  return steps;
}

/**
 * What one step does about a release: the things it publishes, whether it
 * attests files for other steps, what it verifies, the local file it calls,
 * and the npm provenance setting it leaves for the steps after it. `left` is
 * the setting that an earlier step of the job left.
 */
function stepFacts(step, left, own) {
  const facts = { publishes: [], attests: false, verifies: [], releases: false, local: null, leaves: undefined };
  const uses = typeof step.uses === "string" ? step.uses.trim() : "";
  const input = step.with;
  const publish = (kind, attested, turnedOff = false) => facts.publishes.push({ kind, attested, off: turnedOff, dir: String(step.dir) });
  if (uses.startsWith("./")) facts.local = uses.slice(2).replace(/\/+$/, "");
  if (RELEASE_ACTIONS.test(uses)) {
    facts.releases = true;
    if (!yes(input.draft)) publish("release", false);
  }
  // The PyPI action attests what it uploads under Trusted Publishing, so not with a token.
  if (PYPI_ACTION.test(uses)) publish("package", (input.attestations === undefined || !off(input.attestations)) && input.password === undefined && input.user === undefined);
  if (IMAGE_ACTIONS.test(uses) && (!off(input.push) || /type=registry|push=true/.test(String(input.outputs ?? "")))) {
    // BuildKit attests provenance for an image it pushes, unless told not to.
    const attested = !off(input.sbom) || !off(input.attests) || input.provenance === undefined || !off(input.provenance);
    publish("image", attested, !attested);
  }
  if (GORELEASER_ACTION.test(uses)) {
    const found = commandFacts(["goreleaser", ...shellCommands(String(input.args ?? "")).flat()]);
    if (found.publish) publish("package", false);
  }
  if (CHANGESETS_ACTION.test(uses) && typeof input.publish === "string") {
    for (const words of shellCommands(input.publish)) if (commandFacts(words).publish) publish("npm", !off(provenanceIn(step.own) ?? left ?? provenanceIn(step.outer)));
  }
  if (ATTEST_ACTIONS.test(uses)) facts.attests = true;
  if (VERIFY_ACTIONS.test(uses)) facts.verifies.push("any");
  if (typeof step.run === "string") {
    // npm reads its provenance setting from the environment of the command.
    // The step's own `env` wins over what an earlier step left, and that over
    // the `env` of the job and the workflow.
    let provenance = provenanceIn(step.own) ?? left ?? provenanceIn(step.outer);
    // Whatever writes the setting where later steps or npm will read it: a
    // line for GITHUB_ENV, by any means, or a line in an .npmrc file.
    const written = /GITHUB_ENV/.test(step.run) ? /NPM_CONFIG_PROVENANCE=["']?([\w-]+)/i.exec(step.run)?.[1] : undefined;
    const npmrc = /\.npmrc/.test(step.run) ? /(?:^|[\s"'])provenance\s*=\s*([\w-]+)/i.exec(step.run)?.[1] : undefined;
    facts.leaves = written ?? npmrc;
    if (npmrc !== undefined) provenance = npmrc;
    for (const words of shellCommands(step.run)) {
      const set = (words[0] === "export" ? words.slice(1) : words).map((word) => /^(\w+)=(.*)$/.exec(word));
      if (set.every(Boolean)) for (const [, name, value] of set) if (PROVENANCE.test(name)) provenance = value;
      const found = commandFacts(words, own);
      if (found.publish) {
        const { kind, attested, off: turnedOff } = found.publish;
        const byEnv = kind === "npm" && !turnedOff && provenance !== undefined;
        publish(kind, attested || (byEnv && !off(provenance)), turnedOff || (byEnv && off(provenance)));
      }
      facts.attests ||= found.attests;
      if (found.verifies) facts.verifies.push(found.verifies);
      facts.releases ||= found.releases;
    }
  }
  return facts;
}

/**
 * What a workflow does about a release, with every local action and local
 * workflow it calls read as part of it. `read` returns a file's text, or an
 * empty string, and `own` is this repository's `owner/name`, or null.
 *
 * `publishes` lists each thing made public, with whether its own step attests
 * it. `attests` says a step attests files for other steps, `verifies` lists
 * what is verified, `calls` the local workflows it calls, and `runsAfter` the
 * workflows whose run starts it. Returns null when the workflow cannot be read.
 */
export function releaseFacts(path, read, own = null) {
  const facts = { publishes: [], attests: false, verifies: [], releases: false, name: path, triggers: [], runsAfter: [], calls: [] };
  const seen = new Set();
  const visit = (file, top, inherited) => {
    if (seen.has(file)) return true;
    seen.add(file);
    const doc = parseYaml(read(file));
    if (doc === null) return false;
    if (top) {
      const trigger = asMap(doc).on;
      facts.triggers = typeof trigger === "string" ? [trigger] : Array.isArray(trigger) ? trigger.map(String) : Object.keys(asMap(trigger));
      facts.runsAfter = [asMap(asMap(trigger).workflow_run).workflows ?? []].flat().map(String);
      if (typeof asMap(doc).name === "string") facts.name = doc.name;
    }
    const left = new Map();
    for (const step of stepsOf(doc, inherited)) {
      const found = stepFacts(step, left.get(step.job), own);
      if (found.leaves !== undefined) left.set(step.job, found.leaves);
      facts.publishes.push(...found.publishes);
      facts.verifies.push(...found.verifies);
      facts.attests ||= found.attests;
      facts.releases ||= found.releases;
      if (found.local === null) continue;
      const targets = /\.ya?ml$/.test(found.local) ? [found.local] : ["action.yml", "action.yaml"].map((name) => (found.local === "" ? name : `${found.local}/${name}`));
      // A local action runs in the environment of the step that calls it.
      const env = { ...step.outer, ...(left.has(step.job) ? { NPM_CONFIG_PROVENANCE: left.get(step.job) } : {}), ...step.own };
      for (const target of targets) if (read(target) !== "" && visit(target, false, env) && /\.ya?ml$/.test(found.local)) facts.calls.push(target);
    }
    return true;
  };
  try {
    return visit(path, true, {}) ? facts : null;
  } catch {
    // A file too odd to read is treated as one that cannot be read.
    return null;
  }
}
