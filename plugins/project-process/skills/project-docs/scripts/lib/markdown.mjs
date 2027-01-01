// Reads one Markdown document: front matter, headings, links, code, and prose, with line numbers.

const unquote = (value) => {
  const text = value.trim();
  const quoted = /^(["'])(.*)\1\s*(?:#.*)?$/.exec(text);
  return quoted ? quoted[2] : text.replace(/(^|\s)#.*$/, "").trim();
};

/** The top-level keys only: enough for the checks here, and no YAML package to install. */
export function frontMatter(text) {
  const found = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)??---[ \t]*(?:\r?\n|$)/.exec(text);
  if (found === null) return { raw: "", keys: new Map(), lines: 0, size: 0, present: false };
  const keys = new Map();
  const raw = found[1] ?? "";
  for (const line of raw.split(/\r?\n/)) {
    const entry = /^(["']?)([@\w.-]+)\1:(?:\s+(.*))?$/.exec(line);
    if (entry) keys.set(entry[2], unquote(entry[3] ?? ""));
  }
  return { raw, keys, lines: found[0].split("\n").length - 1, size: found[0].length, present: true };
}

/** The anchor that GitHub and Starlight give a heading. */
export const slugOf = (heading) =>
  heading.trim().toLowerCase().replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").split(/(`+.+?`+)/)
    // Text in code marks is kept as written; outside them, tags and emphasis are markup.
    .map((part, index) => (index % 2 === 1 ? part : part.replace(/<[^>]+>/g, "").replace(/(?<!\w)(_{1,2})(\S(?:.*?\S)?)\1(?!\w)/g, "$2"))).join("").replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "").replace(/\s/g, "-");

const CODE = /(`+)(.+?)\1/g;
const LINK = /(!?)\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*(<[^>]*>|(?:[^()\s]|\([^()\s]*\))+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;

export function parse(text) {
  const front = frontMatter(text);
  const doc = { front, headings: [], anchors: new Set(), links: [], codes: [], commands: [], blocks: [], text };
  const shell = [];
  const seen = new Map();
  let fence = null;
  let comment = false;
  let block = null;
  const end = () => {
    if (block !== null && block.text.trim() !== "") doc.blocks.push(block);
    block = null;
  };
  const addHeading = (line, level, title) => {
    const custom = /\s*\{#([\w-]+)\}$/.exec(title);
    const base = custom ? custom[1] : slugOf(title);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    doc.anchors.add(count === 0 ? base : `${base}-${count}`);
    doc.headings.push({ line, level, text: title });
  };
  text.split(/\r?\n/).forEach((whole, index) => {
    if (index < front.lines) return;
    const number = index + 1;
    const marker = /^\s*(?:>\s*)*(`{3,}(?=[^`]*$)|~{3,})(.*)$/.exec(whole);
    if (fence !== null) {
      if (marker && marker[1][0] === fence.mark[0] && marker[1].length >= fence.mark.length && marker[2].trim() === "") fence = null;
      else {
        doc.codes.push({ line: number, text: whole, fenced: true });
        if (/^(|ba|z)sh$|^shell|^console/.test(fence.language)) shell.push({ line: number, whole, block: fence });
      }
      return;
    }
    if (marker && !comment) {
      end();
      fence = { mark: marker[1], language: marker[2].trim().split(/[\s{]/)[0].toLowerCase() };
      return;
    }
    // A comment may start and end on one line, or run over many.
    let line = whole;
    if (comment) {
      const stop = line.indexOf("-->");
      if (stop < 0) return;
      line = line.slice(stop + 3);
      comment = false;
    }
    for (;;) {
      // A comment mark inside code marks is an example of one.
      const start = line.replace(CODE, (code) => " ".repeat(code.length)).indexOf("<!--");
      if (start < 0) break;
      const stop = line.indexOf("-->", start + 4);
      comment = stop < 0;
      line = line.slice(0, start) + (comment ? "" : line.slice(stop + 3));
      if (comment) break;
    }
    for (const [, id] of line.matchAll(/<[a-z][^>]*\s(?:id|name)=["']([^"']+)["']/gi)) doc.anchors.add(id);
    const withoutCode = line.replace(CODE, (_, ticks, code) => {
      doc.codes.push({ line: number, text: code.trim(), fenced: false });
      return "CODE";
    });
    for (const [, image, label, target] of withoutCode.matchAll(LINK)) doc.links.push({ line: number, image: image === "!", label: label.trim(), target: target.replace(/^<|>$/g, "") });
    const definition = /^\s{0,3}\[(?!\^)[^\]]+\]:\s*(\S+)/.exec(withoutCode);
    if (definition) doc.links.push({ line: number, image: false, label: null, target: definition[1].replace(/^<|>$/g, "") });
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      end();
      return addHeading(number, heading[1].length, heading[2]);
    }
    const underline = /^\s{0,3}(=+|-{2,})\s*$/.exec(line);
    if (underline && block !== null && !block.item && !block.raw.startsWith(">")) {
      const { line: first, raw } = block;
      block = null;
      return addHeading(first, underline[1][0] === "=" ? 1 : 2, raw);
    }
    if (line.trim() === "" || /^\s*\|/.test(line) || definition || /^\s*(import|export)\s/.test(line) || /^\s*([-*_]\s*){3,}$/.test(line)) return end();
    const item = /^\s*(?:[-*+]|\d+[.)])\s+/.test(line);
    if (item) end();
    const prose = withoutCode.replace(LINK, "$2").replace(/<[^>]+>/g, "").replace(/^\s*(?:>\s*|[-*+]\s+|\d+[.)]\s+)+/, "").replace(/[*]{1,3}|(?<!\w)_{1,2}|_{1,2}(?!\w)/g, "").trim();
    if (block === null) block = { line: number, item, raw: line.trim(), text: prose, lines: [{ at: 0, line: number }] };
    else {
      block.lines.push({ at: block.text.length + 1, line: number });
      block.text += ` ${prose}`;
      block.raw += ` ${line.trim()}`;
    }
  });
  end();
  // Where a block shows prompts, the lines without one are output. Comments are never commands.
  const prompted = new Set(shell.filter(({ whole }) => /^\s*\$\s/.test(whole)).map(({ block: one }) => one));
  let open = null; // the block whose last command goes on in the next line
  for (const { line, whole, block: one } of shell) {
    const goesOn = open === one;
    if (/^\s*#/.test(whole) && (goesOn || !prompted.has(one))) continue;
    if (!goesOn && prompted.has(one) && !/^\s*\$\s/.test(whole)) continue;
    doc.commands.push({ line, text: whole.replace(goesOn && prompted.has(one) ? /^\s*[$>]\s+/ : /^\s*\$\s+/, "").trim() });
    open = /(?:\\|\||&&)\s*$/.test(whole) ? one : null;
  }
  return doc;
}

/** The sentences of a block of prose, each with the line it starts on. */
export function sentencesOf(block) {
  const found = [];
  for (const match of block.text.matchAll(/\S[\s\S]*?(?:[.!?](?=["')\]]*\s+["'([]?[A-Z0-9])["')\]]*|$)/g)) {
    const line = block.lines.findLast((entry) => entry.at <= match.index).line;
    found.push({ text: match[0], line, words: match[0].split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length });
  }
  return found;
}
