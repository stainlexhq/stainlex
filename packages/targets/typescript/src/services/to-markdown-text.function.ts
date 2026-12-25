/** Characters Markdown reads as syntax, or an HTML parser as markup, in running text and table cells. */
const markdownSyntaxPattern = /[\\`*_{}[\]()<>#+!|~&$]/gu;

/**
 * Escapes text from the API (an option's name, a description) so Markdown shows it as written and it can neither
 * break a table nor open a link, an image or an HTML tag.
 *
 * @param text - the API's text.
 * @returns the text on one line, with each syntax character escaped.
 */
export function toMarkdownText(text: string): string {
  return text.replaceAll(/\s+/gu, ' ').trim().replaceAll(markdownSyntaxPattern, '\\$&');
}

/**
 * Wraps text from the API in a code span that no backtick inside it can end early.
 *
 * @param text - the API's text.
 * @returns a code span on one line; a `|` is escaped so the span stays in its table cell.
 */
export function toCodeSpan(text: string): string {
  const line = text.replaceAll(/\s+/gu, ' ').trim().replaceAll('|', '\\|');
  const longestRun = Math.max(0, ...[...line.matchAll(/`+/gu)].map(([run]) => run.length));
  const fence = '`'.repeat(longestRun + 1);
  const padding = line.startsWith('`') || line.endsWith('`') ? ' ' : '';
  return `${fence}${padding}${line}${padding}${fence}`;
}

/**
 * Wraps text in a fenced code block that nothing inside it can close early.
 *
 * @param language - the language tag after the opening fence.
 * @param text - the block's content, which may come from the API.
 * @returns the block, its fence one backtick longer than the longest run inside, and at least three.
 */
export function toCodeBlock(language: string, text: string): string {
  const longestRun = Math.max(0, ...[...text.matchAll(/`+/gu)].map(([run]) => run.length));
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  return `${fence}${language}\n${text}\n${fence}`;
}
