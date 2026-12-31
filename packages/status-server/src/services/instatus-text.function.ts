/** Code, or one tag: what is in either stays as it is. */
const markup = /<code\b[^<>]*>[^]*?<\/code>|<[^<>]*>/gi;

/** Signs that mean something anywhere in Markdown. */
const signs = /[\\*_~|[\]]/g;

/** Signs that mean something at the beginning of a line. */
const lineSigns = /^(#{1,6}|[-+=>])/gm;

/** The number that makes a line the item of a list. */
const lineNumbers = /^(\d+)([.)])/gm;

/** @returns a text between two tags with every sign of Markdown as a mere sign. */
function escapeSigns(text: string): string {
  return (
    text
      // Four spaces would make a line code. In HTML they mean nothing.
      .replaceAll(/^[ \t]+/gm, '')
      .replaceAll(signs, String.raw`\$&`)
      // Named, since what turns the HTML takes a text between two of them for code.
      .replaceAll('`', '&#96;')
      .replaceAll(lineSigns, String.raw`\$&`)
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
 * @param messageHtml - the text of the field `messageHtml`.
 * @returns the same HTML, for `HtmlToMarkdownService`.
 */
export function keepMarkdownSigns(messageHtml: string): string {
  let kept = '';
  let end = 0;
  for (const { 0: piece, index } of messageHtml.matchAll(markup)) {
    kept += escapeSigns(messageHtml.slice(end, index)) + piece;
    end = index + piece.length;
  }
  return kept + escapeSigns(messageHtml.slice(end));
}
