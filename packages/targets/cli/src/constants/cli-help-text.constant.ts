/**
 * What a terminal acts on rather than shows: the control characters, less the tab and the line break,
 * and the characters that change the direction text is shown in.
 */
const hiddenCharacters = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;

/** The control characters help keeps. */
const keptCharacters: readonly string[] = ['\t', '\n'];

/** The HTML line break, which CommonMark texts use and a terminal shows as it is. */
const htmlLineBreak = /<br\s*\/?>/giu;

/**
 * Prepares text of the spec for help, a man page or a completion: without the characters that would let
 * it recolour, move or rewrite what a user's terminal shows, and with each `<br>` as the line break it is.
 *
 * @param text - the text, as the spec writes it.
 * @returns the text, each line break a `\n`.
 */
export const toHelpText = (text: string): string =>
  text
    .replaceAll('\r\n', '\n')
    .replace(htmlLineBreak, '\n')
    .replace(hiddenCharacters, (character) =>
      keptCharacters.includes(character) ? character : '',
    );

/**
 * Prepares text of the spec for a flag's help. The command library takes the first words between backticks for the
 * name of the flag's value, so "Keep `limit` items" would show as "--count limit"; quotes stay as they are.
 *
 * @param text - the text, as the spec writes it.
 * @returns the text on its own, each backtick a single quote.
 */
export const toFlagHelpText = (text: string): string =>
  toHelpText(text).trim().replaceAll('`', "'");
