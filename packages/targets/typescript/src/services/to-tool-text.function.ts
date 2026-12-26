/**
 * Characters that show nothing, or change how what follows is shown: control and format characters, and private ones. The
 * two joiners stay, because some scripts are written with them.
 */
const hiddenCharacterPattern = /(?:(?!\u200C|\u200D)[\p{Cc}\p{Cf}\p{Co}\p{Cs}\u2028\u2029])+/gu;

/**
 * Turns a text of the spec into one line for the list of an MCP server's tools (F31, M9 task 770).
 *
 * @remarks
 * The spec's author writes it and a model reads it, so nothing may be in it that a person who reviews it cannot see.
 *
 * @param text - the text, as the spec has it.
 * @param limit - how many characters it may have.
 * @returns the text without hidden characters, each run of blanks as one space, cut at the limit with an ellipsis.
 */
export function toToolText(text: string, limit: number): string {
  const line = text.replaceAll(hiddenCharacterPattern, ' ').replaceAll(/\s+/gu, ' ').trim();
  // Whole characters are kept, as half of one is no text.
  const characters = [...line.slice(0, limit * 2 + 2)];
  return characters.length <= limit
    ? line
    : `${characters
        .slice(0, limit - 1)
        .join('')
        .trimEnd()}…`;
}
