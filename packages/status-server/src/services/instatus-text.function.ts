/** Tags within a line. After any other one a line begins. */
const inlineTag = /^<\/?(?:a|b|strong|i|em|tt|code|big|small|img)\b/i;

/** Code, or one tag: what is in either stays as it is. */
const markup = /<code\b[^<>]*>[^]*?<\/code>|<[^<>]*>/gi;

/** Signs that mean something anywhere in Markdown. */
const signs = /[\\*_~|[\]]/g;

/** Signs that mean something at the beginning of a line. */
const lineSigns = /^([ \t]*)(#{1,6}|[-+=>])/gm;

/** The number that makes a line the item of a list. */
const lineNumbers = /^([ \t]*\d+)([.)])/gm;

/** @returns a text between two tags with every sign of Markdown as a mere sign. Its spaces count unless a line begins with them. */
function escapeSigns(text: string, isLineStart: boolean): string {
  return (
    text
      // Four spaces would make a line code. In HTML they mean nothing.
      .replaceAll(isLineStart ? /^[ \t]+/gm : /(?<=\n)[ \t]+/g, '')
      .replaceAll(signs, String.raw`\$&`)
      // Named, since what turns the HTML takes a text between two of them for code.
      .replaceAll('`', '&#96;')
      .replaceAll(lineSigns, String.raw`$1\$2`)
      .replaceAll(lineNumbers, String.raw`$1\$2`)
  );
}

/**
 * Makes sure that a message of Instatus reads here as it does there (F50, task 1908).
 *
 * @remarks
 * Instatus takes what is sent for HTML and shows it so: stars that somebody typed stand there as stars (raw 21 §4). What turns HTML
 * into Markdown here leaves them alone, because people at Statuspage type Markdown, and readers would see bold text.
 *
 * @param messageHtml - the text of the field `messageHtml`, of which only what readers see is left (`keepVisibleHtml`).
 * @returns the same HTML, for `HtmlToMarkdownService`.
 */
export function keepMarkdownSigns(messageHtml: string): string {
  let kept = '';
  let end = 0;
  let isLineStart = true;
  for (const { 0: piece, index } of messageHtml.matchAll(markup)) {
    const text = messageHtml.slice(end, index);
    kept += escapeSigns(text, isLineStart) + piece;
    isLineStart =
      !inlineTag.test(piece) || (isLineStart && text.trim() === '' && !piece.endsWith('</code>'));
    end = index + piece.length;
  }
  return kept + escapeSigns(messageHtml.slice(end), isLineStart);
}
