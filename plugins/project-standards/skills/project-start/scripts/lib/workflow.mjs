// Reads a GitHub workflow or a composite action as what it is: YAML that holds
// steps, and steps that hold shell commands. The release check judges those
// steps and commands, never the raw text, so that a word in a comment, a step
// name, a description, or a quoted argument is not taken for a command.
//
// The YAML reader covers what workflows use: block and flow mappings and
// sequences, anchors and aliases, block scalars, quoted and plain scalars, and
// comments. Every scalar is read as text, and a tag is not applied. It needs
// no package.

const KEY = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#:"'[\]{},&*!|>%@`-](?:[^:#]|:(?=\S)|(?<=\S)#)*?|-[^\s:#](?:[^:#]|:(?=\S)|(?<=\S)#)*?)\s*:(?:\s+|$)/;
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

/** Whether the quote that opens this text also closes in it: `''` and `\"` do not close one. */
function quoteCloses(text) {
  for (let at = 1; at < text.length; at += 1) {
    if (text[0] === '"' && text[at] === "\\") at += 1;
    else if (text[at] === text[0] && text[0] === "'" && text[at + 1] === "'") at += 1;
    else if (text[at] === text[0]) return true;
  }
  return false;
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
    while (at < lines.length && (isBlank(lines[at]) || /^(---|\.\.\.)\s*(#.*)?$/.test(lines[at]) || /^%[A-Z]/.test(lines[at]))) at += 1;
  };

  function blockScalar(style, parent, given) {
    const body = [];
    while (at < lines.length && (lines[at].trim() === "" || indentOf(lines[at]) > parent)) body.push(lines[at++]);
    while (body.length > 0 && body.at(-1).trim() === "") body.pop();
    // The header may give the indent as a digit; else it is that of the least indented line.
    const indent = given !== "" ? Math.max(parent, 0) + Number(given) : body.reduce((least, line) => (line.trim() === "" ? least : Math.min(least, indentOf(line))), Infinity);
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
    if (header) return blockScalar(header[1], parent, header[2].replace(/[+-]/, ""));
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
    const closed = () => quoteCloses(parts.join(" "));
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
      if (inner !== -1 && /^-(\s|$)/.test(rest.slice(inner))) {
        // `- - item` starts a sequence inside this one.
        lines[at] = " ".repeat(indent + 1) + rest;
        result.push(sequence(indent + 1 + inner));
      } else if (inner !== -1 && KEY.test(rest.slice(inner))) {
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
 * `&&`, `||`, `|`, `&`, a parenthesis, and a line break end a command. A
 * here-document's body is data, and is skipped. A `${{ }}` expression is one
 * word, EXPRESSION, whatever it holds. The commands inside `$( )` and
 * backticks are commands too, in or out of double quotes, and the
 * substitution stays in its word as written.
 */
export function shellCommands(script) {
  const text = script.replace(/\$\{\{[\s\S]*?\}\}/g, "EXPRESSION").replace(/\r\n/g, "\n");
  const commands = [];
  let words = [];
  let word = null;
  let heredocs = [];
  let last = [];
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    if (words.length > 0) last = words;
    for (const tag of heredocs) tag.holder ??= words;
    words = [];
  };
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (char === "'" || char === '"') {
      // In `$'...'` a backslash escapes the next character, a quote included.
      const ansi = char === "'" && text[at - 1] === "$" && word !== null && word.endsWith("$");
      const close = ansi ? closingQuote(text, at + 1, "'") : char === "'" ? text.indexOf("'", at + 1) : closingQuote(text, at + 1);
      const end = close === -1 ? text.length : close;
      const inside = text.slice(at + 1, end);
      if (char === '"') for (const body of substitutions(inside)) commands.push(...shellCommands(body));
      // Double quotes keep a backslash except before these four characters.
      if (ansi) word = word.slice(0, -1) + inside.replace(/\\([\s\S])/g, "$1");
      else word = (word ?? "") + (char === '"' ? inside.replace(/\\\n/g, "").replace(/\\(["\\$`])/g, "$1") : inside);
      at = end;
    } else if (char === "\\" && text[at + 1] === "\n") {
      // The command goes on with the next line.
      at += 1;
    } else if (char === "\\" && at + 1 < text.length) {
      word = (word ?? "") + text[(at += 1)];
    } else if (char === "#" && word === null) {
      while (at + 1 < text.length && text[at + 1] !== "\n") at += 1;
    } else if (arithmeticEnd(text, at, word) !== -1) {
      // Arithmetic: `<<` in it is a shift, and it ends at its `))`.
      const stop = arithmeticEnd(text, at, word);
      word = (word ?? "") + text.slice(at, stop);
      at = stop - 1;
    } else if (char === "$" && text[at + 1] === "{" && closeBrace(text, at + 2) !== -1) {
      // `${name...}` is one piece of its word, whatever it holds.
      const end = closeBrace(text, at + 2);
      for (const body of substitutions(text.slice(at + 2, end))) commands.push(...shellCommands(body));
      word = (word ?? "") + text.slice(at, end + 1);
      at = end;
    } else if (char === "(" && ((word === null && words.length > 0) || /[<>]$/.test(word ?? "")) && closeParen(text, at + 1) !== -1 && text.slice(at + 1, closeParen(text, at + 1)).trim() !== "") {
      // A group in an argument's place, as in `<(command)` or PowerShell's
      // `(command)`, is part of the word, and what it runs is read.
      const end = closeParen(text, at + 1);
      commands.push(...shellCommands(text.slice(at + 1, end)));
      word = (word ?? "") + text.slice(at, end + 1);
      at = end;
    } else if ((char === "$" && text[at + 1] === "(") || char === "`") {
      const end = char === "`" ? text.indexOf("`", at + 1) : closeParen(text, at + 2);
      const stop = end === -1 ? text.length : end;
      commands.push(...shellCommands(text.slice(at + (char === "`" ? 1 : 2), stop)));
      word = (word ?? "") + text.slice(at, stop + 1);
      at = stop;
    } else if (char === "&" && (/[<>]/.test(text[at - 1] ?? "") || (text[at + 1] === ">" && text[at - 1] !== "&"))) {
      // `2>&1` and `&>file` redirect; they do not end the command.
      word = (word ?? "") + char;
    } else if (text.startsWith("<<<", at)) {
      // A here-string: the word after it is an argument, not a body.
      word = (word ?? "") + "<<<";
      at += 2;
    } else if (char === "<" && text[at + 1] === "<") {
      const tag = HERE.exec(text.slice(at));
      if (tag) {
        heredocs.push({ name: tag[3], tabs: tag[1] === "-", holder: null });
        at += tag[0].length - 1;
      } else word = (word ?? "") + char;
    } else if (char === "\n") {
      endCommand();
      // Skip the body of each here-document that this line opened.
      for (const tag of heredocs) {
        const end = hereEnd(tag, text.slice(at + 1));
        // With no end in sight it was not a here-document: read on.
        if (!end) continue;
        // Given to a shell, by the command that opens it or by a pipe from
        // that command, the body is a script; given to anything else, data.
        if ([...tag.holder, ...last].some((name) => SHELL.test(toolName(name)))) commands.push(...shellCommands(text.slice(at + 1, at + 1 + end.index)));
        at = at + 1 + end.index + end[0].length - 1;
      }
      heredocs = [];
    } else if (char === "<" || char === ">") {
      if (word !== null && !/^\d*[<>&]*$/.test(word)) endWord();
      word = (word ?? "") + char;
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

const SHELL = /^(ba|z|da|k)?sh$/;
const HERE = /^<<(-?)\s*\\?(["']?)([A-Za-z_][\w-]*)\2/;
/** The line that ends a here-document, found in the text after the line that opens it. */
const hereEnd = (tag, rest) => new RegExp(`^${tag.tabs ? "\\t*" : ""}${tag.name}$`, "m").exec(rest);

/**
 * Where arithmetic that opens at `at` ends, or -1 when what opens there is
 * not arithmetic. `$((` and, at the start of a word, `((` open arithmetic
 * only when the two parentheses close together: `((a) && (b))` is two
 * subshells, and `$((a) 2>&1)` is a substitution.
 */
function arithmeticEnd(text, at, word) {
  const open = text.startsWith("$((", at) ? at + 3 : word === null && text.startsWith("((", at) ? at + 2 : -1;
  const inner = open === -1 ? -1 : closeParen(text, open);
  return inner !== -1 && text[inner + 1] === ")" ? inner + 2 : -1;
}

function closingQuote(text, from, quote = '"') {
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === "\\") at += 1;
    else if (text[at] === quote) return at;
    else if (quote === '"' && text.startsWith("$(", at) && closeParen(text, at + 2) !== -1) at = closeParen(text, at + 2);
  }
  return -1;
}

/** Where the brace opened just before `from` closes, or -1. */
function closeBrace(text, from) {
  let depth = 1;
  for (let at = from; at < text.length; at += 1) {
    const char = text[at];
    if (char === "\\") at += 1;
    else if (char === "'" || char === '"') {
      const end = char === "'" ? text.indexOf("'", at + 1) : closingQuote(text, at + 1);
      if (end === -1) return -1;
      at = end;
    } else if (char === "{") depth += 1;
    else if (char === "}" && (depth -= 1) === 0) return at;
  }
  return -1;
}

/** Where the parenthesis opened just before `from` closes, or -1. */
function closeParen(text, from) {
  let depth = 1;
  let heredocs = [];
  for (let at = from; at < text.length; at += 1) {
    const char = text[at];
    if (char === "\\") at += 1;
    else if (char === "<" && text[at + 1] === "<" && text[at + 2] !== "<" && HERE.test(text.slice(at))) {
      const tag = HERE.exec(text.slice(at));
      heredocs.push({ name: tag[3], tabs: tag[1] === "-" });
      at += tag[0].length - 1;
    } else if (char === "\n") {
      // The body of a here-document is data, parentheses and all.
      for (const tag of heredocs) {
        const end = hereEnd(tag, text.slice(at + 1));
        if (end) at = at + 1 + end.index + end[0].length - 1;
      }
      heredocs = [];
    }
    else if (char === "'" || char === '"') {
      const end = char === "'" ? text.indexOf("'", at + 1) : closingQuote(text, at + 1);
      if (end === -1) return -1;
      at = end;
    } else if (char === "(") depth += 1;
    else if (char === ")" && (depth -= 1) === 0) return at;
  }
  return -1;
}

/** The scripts inside each `$( )` and each pair of backticks in the text of a double-quoted word. */
function substitutions(text) {
  const bodies = [];
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === "\\") at += 1;
    else if (text.startsWith("$((", at)) at += 2;
    else if (text.startsWith("$(", at) || text[at] === "`") {
      const end = text[at] === "`" ? text.indexOf("`", at + 1) : closeParen(text, at + 2);
      if (end === -1) break;
      bodies.push(text.slice(at + (text[at] === "`" ? 1 : 2), end));
      at = end;
    }
  }
  return bodies;
}

const asMap = (value) => (value !== null && typeof value === "object" && !Array.isArray(value) ? value : {});
const asList = (value) => (Array.isArray(value) ? value : []);
const off = (value) => value === undefined || value === null || /^(false|no|off|0|)$/i.test(String(value).trim());
/** Only a literal yes. A variable or an expression may be either, so it is not one. */
const yes = (value) => /^(true|yes|on|1)$/i.test(String(value ?? "").trim());

// What the release check claims, and no more: a workflow publishes, and
// nothing it can reach shows any sign of attesting, or any sign of verifying.
// So every reading here leans one way. Whatever may be a publish is one;
// whatever may be an attestation or a verification is one. The check does not
// ask whether an attestation covers the very thing published, whose file a
// verification names, or which setting wins: rules that fine are wrong too
// often to be worth a finding.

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
  xargs: { valued: ["-I", "-n", "-P", "-L", "-d", "-E", "-s", "-a", "--max-args", "--max-procs", "--max-lines", "--max-chars", "--replace", "--delimiter", "--arg-file", "--eof", "--process-slot-var"], own: 0 },
  corepack: { valued: [], own: 0 },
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
const RUNNERS = { npm: ["exec", "x"], pnpm: ["exec", "dlx", "run"], yarn: ["exec", "dlx", "run"], bun: ["x", "run"], uv: ["run", "tool"], poetry: ["run"], pdm: ["run"], hatch: ["run"], lerna: ["exec", "run"] };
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
for (const name of ["podman", "docker-compose", "podman-compose"]) VALUED[name] = [...VALUED.docker, "--set"];
VALUED.docker.push("--set");
/** Tools that publish with one subcommand. */
const PUBLISH_VERBS = {
  npm: ["publish"], pnpm: ["publish"], yarn: ["publish"], bun: ["publish"], lerna: ["publish"], changeset: ["publish"],
  cargo: ["publish"], uv: ["publish"], twine: ["upload"], poetry: ["publish"], hatch: ["publish"], flit: ["publish"], pdm: ["publish"],
  maturin: ["publish", "upload"], gem: ["push"], helm: ["push"], oras: ["push"], crane: ["push"], goreleaser: ["release"],
};
/** Tools that publish to an npm registry, where npm's provenance setting applies. */
const NPM_TOOLS = new Set(["npm", "pnpm", "yarn", "bun", "lerna", "changeset"]);
/** The tools the check knows by name. */
const KNOWN = new Set([...Object.keys(PUBLISH_VERBS), "gh", "docker", "podman", "docker-compose", "podman-compose", "cosign", "slsa-verifier"]);
/** A tool's name without a version, and a package's name as the tool it installs. */
const toolName = (word) => {
  const name = (word ?? "").replace(/(?<=.)(@|==).*$/, "");
  return name === "@changesets/cli" ? "changeset" : name.split("/").at(-1);
};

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
/** A single-letter option, alone or among others: `-d`, `-dp`. */
function letter(words, char, valued) {
  return words.some((word) => {
    if (!/^-[A-Za-z]+$/.test(word)) return false;
    // After a letter that takes a value, the rest of the word is that value.
    for (const found of word.slice(1)) if (found === char || valued.includes(found)) return found === char;
    return false;
  });
}

/** The places in a command of the words that are neither options nor the values of options. */
function positions(words, valued) {
  const found = [];
  for (let at = 1; at < words.length; at += 1) {
    if (valued.includes(words[at])) at += 1;
    else if (!/^[-+]/.test(words[at])) found.push(at);
  }
  return found;
}

/** Where `-m` stands among the options of a Python command, or -1. */
function moduleAt(words) {
  for (let at = 1; at < words.length && words[at].startsWith("-"); at += 1) {
    if (words[at] === "-m") return at;
    if (words[at] === "-W" || words[at] === "-X") at += 1;
  }
  return -1;
}

const valuedOf = (tool) => (Object.hasOwn(VALUED, tool) ? VALUED[tool] : []);

/** A command without the words that stand before its tool, and the variables set for it. */
function unwrap(all) {
  const assignments = [];
  let words = [...all];
  for (;;) {
    const name = toolName(words[0]);
    if (/^[A-Za-z_]\w*=(?!=)/.test(words[0] ?? "")) assignments.push(words.shift());
    else if (KEYWORDS.has(name)) words.shift();
    else if (Object.hasOwn(WRAPPERS, name)) {
      words.shift();
      const options = () => {
        while ((words[0] ?? "").startsWith("-")) words.splice(0, WRAPPERS[name].valued.includes(words[0]) ? 2 : 1);
      };
      options();
      words.splice(0, WRAPPERS[name].own);
      options();
    } else if (name === "function") {
      // `function name { command` defines a function; the command is what counts.
      words.splice(0, words.includes("{") ? words.indexOf("{") + 1 : 2);
    } else if (/^python[\d.]*$/.test(name) && moduleAt(words) !== -1) {
      // `python -m twine upload` runs twine.
      words.splice(0, moduleAt(words) + 1);
    } else if (name === "pnpm" && /^(recursive|multi|m)$/.test(words[positions(words, valuedOf(name))[0]] ?? "")) {
      // `pnpm recursive publish` is `pnpm publish` in every package.
      words.splice(positions(words, valuedOf(name))[0], 1);
    } else if (Object.hasOwn(RUNNERS, name)) {
      // `pnpm exec changeset publish`, `uv run twine upload`, and the short
      // form `pnpm changeset publish` all run the tool that is named.
      const at = positions(words, valuedOf(name));
      const first = words[at[0]];
      const skip = RUNNERS[name].includes(first) ? (first === "tool" ? 2 : 1) : Object.hasOwn(PUBLISH_VERBS, toolName(first)) && !PUBLISH_VERBS[name]?.includes(first) ? 0 : -1;
      if (skip === -1 || at[skip] === undefined) break;
      // After the runner's own word comes the tool. An option of the runner
      // not listed here may take a value, so a known tool further on is it.
      const known = skip === 0 ? -1 : words.findIndex((word, index) => index >= at[skip] && KNOWN.has(toolName(word)));
      words = words.slice(known === -1 ? at[skip] : known);
    } else if (name === "find" && words.some((word) => /^-(exec|execdir|ok|okdir)$/.test(word))) {
      // `find ... -exec command` runs the command.
      words = words.slice(words.findIndex((word) => /^-(exec|execdir|ok|okdir)$/.test(word)) + 1);
    } else break;
  }
  return { words, assignments };
}

/** What one shell command does about a release: whether it publishes, attests, or verifies. */
export function commandFacts(all, { noDefault = false } = {}) {
  // A redirect, and the file a lone one names, is no part of the command.
  const plain = [];
  for (let at = 0; at < all.length; at += 1) {
    if (!/^(\d*|&)[<>]/.test(all[at])) plain.push(all[at]);
    else if (/^(\d*|&)[<>]+&?$/.test(all[at])) at += 1;
  }
  const { words, assignments } = unwrap(plain);
  const tool = toolName(words[0]);
  const facts = { publishes: false, npm: false, attests: false, verifies: false, provenance: false };
  // `eval` and `sh -c` run the script they are given.
  const flag = words.findIndex((word) => /^-[A-Za-z]*c$/.test(word));
  const script = tool === "eval" ? words.slice(1).join(" ") : SHELL.test(tool) && flag !== -1 ? (words[flag + 1] ?? "") : null;
  if (script !== null) {
    for (const inner of shellCommands(script)) for (const [fact, found] of Object.entries(commandFacts(inner, { noDefault }))) facts[fact] ||= found;
    return facts;
  }
  const pos = positions(words, valuedOf(tool)).map((at) => words[at]);
  // An option not listed here may take a value, and that value then stands
  // where the subcommand is looked for. The subcommand is the word after it.
  const firsts = Object.hasOwn(PUBLISH_VERBS, tool) ? PUBLISH_VERBS[tool] : tool === "gh" ? ["release", "attestation"] : [];
  if (pos.length > 1 && !firsts.includes(pos[0]) && firsts.includes(pos[1]) && words[words.indexOf(pos[0]) - 1].startsWith("-")) pos.shift();
  // A dry run is one only when the command says so outright.
  const dry = yes(setting(words, "--dry-run"));

  if (Object.hasOwn(PUBLISH_VERBS, tool)) {
    // Yarn also has `yarn npm publish` and `yarn workspaces foreach npm publish`.
    // GoReleaser with no subcommand releases, unless it is only asked what it is.
    const bare = tool === "goreleaser" && pos.length === 0 && !words.some((word) => /^(-h|--help|-v|--version)$/.test(word));
    // An expression in the subcommand's place may be `release`.
    const verb = bare || (tool === "goreleaser" && /EXPRESSION/.test(pos[0])) ? "release" : tool === "yarn" && pos.includes("npm") ? pos[pos.indexOf("npm") + 1] : pos[0];
    const skips = words.flatMap((word, index) => (word === "--skip" ? [words[index + 1] ?? ""] : word.startsWith("--skip=") ? [word.slice(7)] : []));
    const skipped = tool === "goreleaser" && (skips.some((skip) => skip.split(",").includes("publish")) || yes(setting(words, "--skip-publish")) || yes(setting(words, "--snapshot")));
    if (PUBLISH_VERBS[tool].includes(verb) && !dry && !skipped && !(tool === "cargo" && letter(words, "n", "pFjZ"))) {
      facts.publishes = true;
      facts.npm = NPM_TOOLS.has(tool);
      const provenance = setting(words, "--provenance") ?? assignments.map((entry) => /^NPM_CONFIG_PROVENANCE=(.*)$/i.exec(entry)?.[1]).find((value) => value !== undefined);
      facts.attests = facts.npm && !off(provenance);
    }
  }
  if (tool === "npm" && pos[0] === "audit" && pos[1] === "signatures") facts.verifies = true;
  // `npm config set provenance true` writes the setting that `.npmrc` holds.
  if ((tool === "npm" || tool === "pnpm") && pos[0] === "config" && pos[1] === "set" && pos[2] === "provenance") facts.provenance = !off(pos[3] ?? "true");
  if (tool === "gh" && pos[0] === "release") {
    // A draft is not public until an edit says so.
    const draft = setting(words, "--draft");
    facts.publishes = pos[1] === "upload" || (pos[1] === "create" && !yes(draft) && !letter(words, "d", "tnFR")) || (pos[1] === "edit" && draft !== undefined && !yes(draft));
    facts.verifies = pos[1] === "verify" || pos[1] === "verify-asset";
  }
  if (tool === "gh" && pos[0] === "attestation" && pos[1] === "verify") facts.verifies = true;
  if (/^(docker|podman)(-compose)?$/.test(tool)) {
    const named = pos.filter((word, index) => !(index < 2 && ["compose", "image", "manifest", "buildx", "builder"].includes(word)))[0];
    const verb = named === "b" ? "build" : named;
    // An output is named by `-o`, by `--output`, or for a bake target by `--set target.output=`.
    const outputs = words.flatMap((word, index) => (/^(-o|--output|--set)$/.test(word) ? [words[index + 1] ?? ""] : /^--(output|set)=/.test(word) ? [word] : []));
    const pushes = (verb === "build" || verb === "bake") && (!off(setting(words, "--push")) || outputs.some((output) => /type=registry|push=true/.test(output)));
    facts.publishes = verb === "push" || pushes;
    // BuildKit attests provenance for an image it pushes, unless told not to.
    const provenance = setting(words, "--provenance");
    const turnedOff = noDefault || assignments.some((entry) => /^BUILDX_NO_DEFAULT_ATTESTATIONS=/.test(entry) && !off(entry.split("=")[1]));
    facts.attests = pushes && ((provenance === undefined ? !turnedOff : !off(provenance)) || !off(setting(words, "--sbom")) || setting(words, "--attest") !== undefined);
  }
  if (tool === "cosign") {
    facts.attests = /^(sign|sign-blob|attest|attest-blob)$/.test(pos[0] ?? "");
    facts.verifies = /^verify/.test(pos[0] ?? "");
  }
  if (tool === "slsa-verifier") facts.verifies = /^verify-/.test(pos[0] ?? "");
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
/** `NPM_CONFIG_PROVENANCE` set to anything but off, in an `env` map. */
const provenanceOn = (env) => Object.entries(asMap(env)).some(([name, value]) => /^NPM_CONFIG_PROVENANCE$/i.test(name) && !off(value));
/** The same in a script, by any means: an assignment, a line for GITHUB_ENV, a line of an .npmrc file. */
const provenanceWritten = (script) => [...script.split("\n").map(uncomment).join("\n").matchAll(/NPM_CONFIG_PROVENANCE\s*=\s*["']?([\w-]*)|(?:^|[\s"'.])provenance\s*=\s*([\w-]+)/gi)].some((found) => !off(found[1] ?? found[2]));

/** Every step of a workflow or a composite action, each with every `env` set above it and on it. */
export function stepsOf(doc) {
  const steps = [];
  const top = asMap(asMap(doc).env);
  const shellOf = (holder) => asMap(asMap(asMap(holder).defaults).run).shell;
  const step = (found, env, shell) => ({ ...asMap(found), with: asMap(asMap(found).with), env: { ...env, ...asMap(asMap(found).env) }, shell: String(asMap(found).shell ?? shell ?? "") });
  for (const job of Object.values(asMap(asMap(doc).jobs))) {
    const env = { ...top, ...asMap(asMap(job).env) };
    if (typeof asMap(job).uses === "string") steps.push({ uses: job.uses, with: asMap(job.with), env, shell: "" });
    // A Windows runner's shell is PowerShell unless the workflow says otherwise.
    const shell = shellOf(job) ?? shellOf(doc) ?? (/windows/i.test(JSON.stringify(asMap(job)["runs-on"] ?? "")) ? "pwsh" : "");
    for (const found of asList(asMap(job).steps)) steps.push(step(found, env, shell));
  }
  for (const found of asList(asMap(asMap(doc).runs).steps)) steps.push(step(found, top, ""));
  return steps;
}

/** The scripts a step runs: its `run`, and the command given to the changesets action. PowerShell's line joins are undone, and its backslash, which escapes nothing, is kept as one. */
function scriptsOf(step) {
  const uses = typeof step.uses === "string" ? step.uses.trim() : "";
  const scriptOf = (text) => (/^(pwsh|powershell)/i.test(step.shell ?? "") ? text.replace(/`\r?\n/g, " ").replaceAll("`", "").replaceAll("\\", "\\\\") : text);
  return [step.run, CHANGESETS_ACTION.test(uses) ? step.with.publish : undefined].filter((script) => typeof script === "string").map(scriptOf);
}

/** Whether a step turns BuildKit's default attestations off, by its `env` or by a line it writes. */
function noDefaultOf(step) {
  const written = scriptsOf(step).some((script) => [...script.split("\n").map(uncomment).join("\n").matchAll(/BUILDX_NO_DEFAULT_ATTESTATIONS\s*=\s*["']?([\w-]*)/g)].some((found) => !off(found[1])));
  return written || Object.entries(step.env).some(([name, value]) => name === "BUILDX_NO_DEFAULT_ATTESTATIONS" && !off(value));
}

/**
 * What one step does about a release, and the local file it calls, if any.
 * `turnedOff` says BuildKit's default attestations are off where it runs.
 */
function stepFacts(step, turnedOff) {
  const facts = { publishes: false, npm: false, attests: false, verifies: false, provenance: false, local: null };
  const add = (found) => {
    for (const fact of ["publishes", "npm", "attests", "verifies", "provenance"]) facts[fact] ||= found[fact] ?? false;
  };
  const uses = typeof step.uses === "string" ? step.uses.trim() : "";
  const input = step.with;
  if (uses.startsWith("./")) facts.local = uses.slice(2).replace(/\/+$/, "");
  if (RELEASE_ACTIONS.test(uses)) facts.publishes = !yes(input.draft);
  // The PyPI action attests what it uploads under Trusted Publishing, so not with a token.
  if (PYPI_ACTION.test(uses)) add({ publishes: true, attests: (input.attestations === undefined || !off(input.attestations)) && input.password === undefined && input.user === undefined });
  const scripts = scriptsOf(step);
  const noDefault = turnedOff;
  if (IMAGE_ACTIONS.test(uses) && (!off(input.push) || /type=registry|push=true/.test(`${input.outputs ?? ""} ${input.set ?? ""}`))) {
    // BuildKit attests provenance for an image it pushes, unless told not to.
    add({ publishes: true, attests: !off(input.sbom) || !off(input.attests) || (input.provenance === undefined ? !noDefault : !off(input.provenance)) });
  }
  // The changesets action publishes with whatever command it is given, often a package script.
  if (CHANGESETS_ACTION.test(uses) && String(input.publish ?? "").trim() !== "") add({ publishes: true, npm: true });
  if (GORELEASER_ACTION.test(uses) && !yes(input["install-only"])) add({ publishes: commandFacts(["goreleaser", ...shellCommands(String(input.args ?? "")).flat()]).publishes });
  for (const script of scripts) {
    for (const words of shellCommands(script)) add(commandFacts(words, { noDefault }));
    // npm reads its provenance setting from the environment, however it got
    // there. It is a sign for an npm publish, and for nothing else.
    if (provenanceWritten(script)) facts.provenance = true;
  }
  if (provenanceOn(step.env)) facts.provenance = true;
  if (ATTEST_ACTIONS.test(uses)) facts.attests = true;
  if (VERIFY_ACTIONS.test(uses)) facts.verifies = true;
  return facts;
}

/**
 * What a workflow does about a release, with every local action and local
 * workflow it calls read as part of it. `read` returns a file's text, or an
 * empty string.
 *
 * `publishes` says a step of this file, or of a local action it uses,
 * publishes; a publish inside a called workflow is that workflow's own.
 * `npm` says such a publish goes to an npm registry. `attests` and `verifies`
 * say that anything reached shows a sign of either, and `provenance` that npm's
 * provenance setting is turned on, which is a sign for an npm publish only. `calls` lists the local
 * workflows called, and `runsAfter` the workflows whose run starts this one.
 * Returns null when the workflow cannot be read.
 */
export function releaseFacts(path, read) {
  const facts = { publishes: false, npm: false, attests: false, verifies: false, provenance: false, name: path, triggers: [], runsAfter: [], calls: [] };
  const seen = new Set();
  const visit = (file, top, called, inherited) => {
    if (seen.has(`${called} ${file}`)) return true;
    seen.add(`${called} ${file}`);
    const doc = parseYaml(read(file));
    if (doc === null) return false;
    if (top) {
      const trigger = asMap(doc).on;
      facts.triggers = typeof trigger === "string" ? [trigger] : Array.isArray(trigger) ? trigger.map(String) : Object.keys(asMap(trigger));
      facts.runsAfter = [asMap(asMap(trigger).workflow_run).workflows ?? []].flat().map(String);
      if (typeof asMap(doc).name === "string") facts.name = doc.name;
    }
    // BuildKit's switch may be set by one step for the steps after it, and
    // it reaches a local action from the workflow that uses it.
    const steps = stepsOf(doc);
    const turnedOff = inherited || steps.some(noDefaultOf);
    for (const step of steps) {
      const found = stepFacts(step, turnedOff);
      facts.provenance ||= found.provenance;
      facts.attests ||= found.attests;
      facts.verifies ||= found.verifies;
      if (!called) {
        facts.publishes ||= found.publishes;
        facts.npm ||= found.npm;
      }
      if (found.local === null) continue;
      const workflow = /\.ya?ml$/.test(found.local);
      const targets = workflow ? [found.local] : ["action.yml", "action.yaml"].map((name) => (found.local === "" ? name : `${found.local}/${name}`));
      for (const target of targets) {
        if (read(target) === "") continue;
        // What cannot be read may attest or verify, so nothing is said of the workflow.
        if (!visit(target, false, called || workflow, !workflow && turnedOff)) throw new SyntaxError(target);
        if (workflow && !facts.calls.includes(target)) facts.calls.push(target);
      }
    }
    return true;
  };
  try {
    return visit(path, true, false, false) ? facts : null;
  } catch {
    // A file too odd to read is treated as one that cannot be read.
    return null;
  }
}
