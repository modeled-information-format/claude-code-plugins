// Which closing message asks the owner something. The question hook of project-process has the same rule,
// and a test holds the two to the same words.

// No space before the mark, so that `a ? b : c` is not a question.
const QUESTION = /[^.!?\uff1f\n]*[^\s.!?\uff1f](?:\?(?=[\s*_)\]]|$)|\uff1f)/;
// What hands a decision over: "that's your call" does, and "I recorded your decision" does not.
const REQUEST = new RegExp(
  [
    String.raw`(?<!\b(?:no|without|any) (?:\w+ )?)(?:decisions?|questions?) for you\b`,
    String.raw`\b(?:needs?|wait(?:s|ing)? (?:for|on)|still|stays|is|are|then|for|(?:that|it)['\u2019]s) your (?:call|decision)\b`,
    String.raw`\*\*your (?:call|decision)(?! (?:is|was|today)\b)[^*\n]*\*\*`,
    String.raw`you need to (?:decide|choose)|let me know (?:if|whether|which|what)|tell me (?:if|whether|which)`,
    String.raw`want me to|would you like|should i\b|do you want|shall i\b`,
  ].join("|"),
  "i",
);

/** The words that ask the owner something, or null. Code, quotations, tables, and links do not count. */
export function asks(message) {
  const text = message
    .replace(/^ *(```|~~~)[\s\S]*?^ *\1/gm, "")
    .replace(/`[^`\n]*`/g, "code")
    .replace(/"[^"\n]*"|\u201c[^\u201d\n]*\u201d/g, "words")
    .replace(/^\s*[>|].*$/gm, "")
    .replace(/https?:\/\/[^\s)]*[^\s).,!?*_\]]/g, "link");
  const found = QUESTION.exec(text) ?? REQUEST.exec(text);
  return found ? found[0].trim().slice(0, 160) : null;
}
