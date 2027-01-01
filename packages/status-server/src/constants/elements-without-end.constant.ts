/** The elements of HTML that have no end, and so nothing in them. */
export const elementsWithoutEnd: ReadonlySet<string> = new Set([
  ...['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source'],
  ...['param', 'track', 'wbr'],
]);
