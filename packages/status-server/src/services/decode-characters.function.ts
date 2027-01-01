/** Characters that are written by a number or by a name. A browser takes a number without its semicolon too. */
const characters =
  /&(?:#(\d{1,7});?|#x([\da-f]{1,6});?|(amp|apos|colon|gt|lpar|lt|nbsp|quot|rpar|semi);)/gi;

const namedCharacters: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['apos', "'"],
  ['colon', ':'],
  ['gt', '>'],
  ['lpar', '('],
  ['lt', '<'],
  ['nbsp', ' '],
  ['quot', '"'],
  ['rpar', ')'],
  ['semi', ';'],
]);

/** @returns the character of a number; the text as it stands when there is none. */
function toCharacter(code: number, written: string): string {
  return code <= 0x10ffff ? String.fromCodePoint(code) : written;
}

/**
 * Turns the characters that HTML writes by a number or a name into themselves (F50, task 1908).
 *
 * @param text - a text of HTML, without tags.
 * @returns the text. A name that is not known here stays as it is.
 */
export function decodeCharacters(text: string): string {
  return text.replaceAll(
    characters,
    (written: string, decimal?: string, hexadecimal?: string, name?: string) => {
      if (decimal !== undefined) return toCharacter(Number(decimal), written);
      if (hexadecimal !== undefined) return toCharacter(Number.parseInt(hexadecimal, 16), written);
      return namedCharacters.get((name ?? '').toLowerCase()) ?? written;
    },
  );
}
