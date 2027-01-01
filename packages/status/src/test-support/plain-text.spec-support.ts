/**
 * Reads some HTML of the page as text: what stands before the first tag, and behind the end of each.
 *
 * @param html - the HTML.
 * @returns the text, its entities as they are. A tag that never ends stays, so that a test sees it.
 */
export function toPlainText(html: string): string {
  const [before = '', ...pieces] = html.split('<');
  const texts = pieces.map((piece) => {
    const end = piece.indexOf('>');
    return end === -1 ? `<${piece}` : piece.slice(end + 1);
  });
  return [before, ...texts].join('');
}
