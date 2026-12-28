/** Control characters but tab and line feed, which no page text may carry. */
const controlCharacters = /[^\P{Cc}\t\n]|[\u2028\u2029]/gu;

/** The characters that start a heading, list item, quote or numbered item when they open a line. */
const lineStartMarker = /^[#>+-]/u;

/** A numbered item's opening: digits and the dot or parenthesis that makes them a list marker. */
const numberedMarker = /^(\d+)([.)])/u;

/** The characters Markdown reads as syntax in running text. */
const inlineSyntax = /[\\`*_[\]()<>|~]/gu;

/**
 * Finds the longest run of one character in a text.
 *
 * @param text - the text.
 * @param character - the character.
 * @returns the length of the longest run, 0 when there is none.
 */
function longestRun(text: string, character: string): number {
  return Math.max(
    0,
    ...(text.match(new RegExp(`${character}+`, 'gu')) ?? []).map((run) => run.length),
  );
}

/**
 * Removes the control characters that Markdown tools and terminals act on, keeping tabs and line breaks.
 *
 * @param text - text from the spec.
 * @returns the text without them.
 */
export function stripControlCharacters(text: string): string {
  return text.replace(controlCharacters, '');
}

/**
 * Makes a title, name or summary from the spec safe to put inside a heading, a list item or a link text: one line,
 * with every Markdown character escaped, so it can start no block and end no link.
 *
 * @param text - text from the spec.
 * @returns the text on one line.
 */
export function toInlineText(text: string): string {
  const oneLine = text.replace(controlCharacters, ' ').replace(/\s+/gu, ' ').trim();
  return oneLine
    .replace(inlineSyntax, (character) => `\\${character}`)
    .replace(lineStartMarker, (marker) => `\\${marker}`)
    .replace(numberedMarker, (_match, digits: string, stop: string) => `${digits}\\${stop}`);
}

/**
 * Closes a code fence that a Markdown text leaves open, so what follows the text is not swallowed by it.
 *
 * @param markdown - text from the spec that is Markdown, such as a description.
 * @returns the text, with a closing fence appended when one is open at its end.
 */
export function closeOpenFence(markdown: string): string {
  let open: string | undefined;
  for (const line of markdown.split('\n')) {
    const run = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
    if (run === undefined) {
      continue;
    }
    if (open === undefined) {
      open = run;
    } else if (run.startsWith(open.charAt(0)) && run.length >= open.length && line.trim() === run) {
      open = undefined;
    }
  }
  return open === undefined ? markdown : `${markdown}\n${open}`;
}

/**
 * Writes text as an inline code span, with backticks long enough that the text cannot close it.
 *
 * @param text - the code.
 * @returns the span.
 */
export function toCodeSpan(text: string): string {
  const code = text.replace(controlCharacters, ' ').replace(/\s+/gu, ' ').trim();
  const ticks = '`'.repeat(longestRun(code, '`') + 1);
  const pad = code.startsWith('`') || code.endsWith('`') ? ' ' : '';
  return `${ticks}${pad}${code}${pad}${ticks}`;
}

/**
 * Writes a fenced code block whose fence is longer than any run of backticks inside it, so the content cannot close
 * it.
 *
 * @param info - the language on the opening fence; anything but letters, digits and `+#._-` is dropped.
 * @param content - the program.
 * @returns the block.
 */
export function toFencedBlock(info: string, content: string): string {
  const fence = '`'.repeat(Math.max(3, longestRun(content, '`') + 1));
  return `${fence}${info.replace(/[^A-Za-z0-9+#._-]/gu, '')}\n${stripControlCharacters(content)}\n${fence}`;
}

/** What follows a deprecated method's link in a list, on the resource's twin and in `llms.txt`. */
export const deprecatedMark = ' (deprecated)';

/**
 * Says whether a body is JSON, for the highlighter; any other body is shown as plain text.
 *
 * @param contentType - the body's media type.
 * @returns `true` for `application/json` and any `+json` type.
 */
export function isJsonMediaType(contentType: string): boolean {
  return /[/+]json\b/iu.test(contentType);
}

/**
 * Makes a link target safe inside `(...)`: spaces, parentheses and angle brackets are percent-encoded.
 *
 * @param href - a target built from a page's path.
 * @returns the target.
 */
export function toLinkTarget(href: string): string {
  return href.replace(/[\s()<>]/gu, (character) =>
    encodeURIComponent(character).replace(
      /[()]/u,
      (paren) => `%${paren.charCodeAt(0).toString(16).toUpperCase()}`,
    ),
  );
}
