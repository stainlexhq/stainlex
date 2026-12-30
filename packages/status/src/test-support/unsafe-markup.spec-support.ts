/**
 * Lists what the content policy of a page forbids, or the page never has: a style in the page, a script that is not a file of
 * its own, and a form.
 *
 * @param page - the page.
 * @returns the start of each such piece, in lower case; empty for a page that is right.
 */
export function listUnsafeMarkup(page: string): string[] {
  const markup = page.toLowerCase();
  const scripts = markup.split('<script').slice(1);
  return [
    ...[' style="', '<style', '<form'].filter((start) => markup.includes(start)),
    ...scripts.filter((rest) => !rest.startsWith(' src="')).map((rest) => rest.slice(0, 40)),
  ];
}
