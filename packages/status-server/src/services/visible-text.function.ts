/** What is in a page and no reader sees: comments, and elements with their content. One without its end goes on to the last character. */
const unseen =
  /<!--[^]*?(?:-->|$)|<(head|noscript|script|style|template|textarea)\b[^]*?(?:<\/\1\s*>|$)/gi;

/** A tag with its attributes, in which there may be a `>` between quotes. */
const tags = /<[/!a-z](?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^"'>])*(?:>|$)/gi;

/** Characters that are written by a number or by a name. */
const characters = /&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|apos|gt|lt|nbsp|quot));/gi;

const namedCharacters: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['apos', "'"],
  ['gt', '>'],
  ['lt', '<'],
  ['nbsp', ' '],
  ['quot', '"'],
]);

/** @returns the character of a number; the text as it stands when there is none. */
function toCharacter(code: number, written: string): string {
  return code <= 0x10ffff ? String.fromCodePoint(code) : written;
}

/**
 * Reads what a reader sees of some HTML, without its markup, to compare it with other HTML (F50, task 1908).
 *
 * @remarks
 * What it does not understand makes the text another one, so that two texts are rather taken for different than for the same.
 *
 * @param html - a page, or a part of one.
 * @returns the words, with one space between them.
 */
export function readVisibleText(html: string): string {
  return html
    .replaceAll(unseen, ' ')
    .replaceAll(tags, ' ')
    .replaceAll(
      characters,
      (written: string, decimal?: string, hexadecimal?: string, name?: string) => {
        if (decimal !== undefined) return toCharacter(Number(decimal), written);
        if (hexadecimal !== undefined)
          return toCharacter(Number.parseInt(hexadecimal, 16), written);
        return namedCharacters.get((name ?? '').toLowerCase()) ?? written;
      },
    )
    .replaceAll(/\s+/g, ' ')
    .trim();
}
