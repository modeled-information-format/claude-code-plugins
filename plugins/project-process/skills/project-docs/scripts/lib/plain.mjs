// Finds text that is likely to be hard to read. A script cannot say that text is plain:
// every result here is advice, for a reader to judge.

import { sentencesOf } from "./markdown.mjs";

export const LIMITS = { sentence: 30, paragraph: 120, section: 450 };

const WORDY = new Map(Object.entries({
  "in order to": "to", "utilize": "use", "utilizes": "uses", "utilizing": "using", "utilise": "use", "leverage": "use", "leverages": "uses", "leveraging": "using",
  "prior to": "before", "subsequent to": "after", "due to the fact that": "because", "in the event that": "if", "at this point in time": "now", "for the purpose of": "to",
  "with regard to": "about", "in the absence of": "without", "is able to": "can", "are able to": "can", "commence": "start", "facilitate": "help", "facilitates": "helps",
  "it is worth noting that": "", "it's worth noting that": "", "it should be noted that": "", "please note that": "", "furthermore": "", "moreover": "",
  "robust": "", "seamless": "", "seamlessly": "", "simply": "", "obviously": "",
}));
const WORDY_PATTERN = new RegExp(`\\b(${[...WORDY.keys()].sort((a, b) => b.length - a.length).join("|")})\\b`, "gi");

const VAGUE = /^(click )?here$|^(this|link|this link|this page|read more|more|learn more|see more|details)$/i;

/** Short forms that a reader of software documents is more likely to know than the long ones. */
const KNOWN = new Set("AI API ASCII AWS CI CD CLI CPU CSS CSV DNS FAQ GB GPU HTML HTTP HTTPS ID IDE IP ISO JSON KB MB MIT OK OS PDF PNG PR RAM README REST SDK SHA SQL SSH SVG TCP TLS TODO TOML UI URI URL US USB UTC UTF UUID VS XML YAML".split(" "));
/** Written in capitals for another reason: the words of a requirement, and stand-ins for a value. */
const NOT_SHORT = new Set("MUST SHOULD SHALL MAY NOT REQUIRED WHEN WHILE WHERE IF THEN AND OR NO YES CODE CODEs FILE PATH NAME ALL ANY ONLY NEVER".split(" "));

export function plainFindings(doc) {
  const found = [];
  const add = (check, line, message) => found.push({ check, line, message });
  for (const block of doc.blocks) {
    const sentences = sentencesOf(block);
    for (const sentence of sentences) {
      if (sentence.words > LIMITS.sentence) add("long-sentence", sentence.line, `a sentence of ${sentence.words} words: "${sentence.text.split(/\s+/).slice(0, 8).join(" ")}..."`);
      for (const [phrase] of sentence.text.matchAll(WORDY_PATTERN)) {
        const instead = WORDY.get(phrase.toLowerCase());
        add("wordy-phrase", sentence.line, instead === "" ? `leave out "${phrase}"` : `write "${instead}" for "${phrase}"`);
      }
    }
    const words = sentences.reduce((sum, sentence) => sum + sentence.words, 0);
    if (words > LIMITS.paragraph) add("long-paragraph", block.line, `a paragraph of ${words} words`);
  }
  for (const link of doc.links) if (!link.image && link.label !== null && VAGUE.test(link.label)) add("vague-link", link.line, `the link text "${link.label}" does not say where it goes`);

  const prose = doc.blocks.map((block) => block.text).join("\n");
  const met = new Set();
  for (const block of doc.blocks) {
    for (const match of block.text.matchAll(/(?<![\w-])[A-Z]{2,6}s?(?![\w-])/g)) {
      const short = match[0].replace(/s$/, "");
      if (met.has(short) || KNOWN.has(short) || NOT_SHORT.has(match[0])) continue;
      met.add(short);
      const explained = new RegExp(`\\(${short}s?\\)|\\b${short} \\(|\\b${short} (?:is|means|stands for)\\b`).test(prose);
      if (!explained) add("unexplained-acronym", block.lines.findLast((entry) => entry.at <= match.index).line, `"${short}" is not spelled out`);
    }
  }

  const starts = [{ line: 0, text: "the opening" }, ...doc.headings];
  starts.forEach((heading, index) => {
    const stop = starts[index + 1]?.line ?? Infinity;
    const words = doc.blocks.filter((block) => block.line > heading.line && block.line < stop).reduce((sum, block) => sum + block.text.split(/\s+/).length, 0);
    if (words > LIMITS.section) add("long-section", Math.max(1, heading.line), `${words} words under "${heading.text}" with no heading to find a place by`);
  });
  return found;
}
