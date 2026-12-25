/**
 * What a terminal acts on rather than shows: the control characters, less the tab and the line break,
 * and the characters that change the direction text is shown in.
 */
const hiddenCharacters = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;

/** The control characters help keeps. */
const keptCharacters: readonly string[] = ['\t', '\n'];

/**
 * Prepares text of the spec for help, a man page or a completion: without the characters that would let
 * it recolour, move or rewrite what a user's terminal shows.
 *
 * @param text - the text, as the spec writes it.
 * @returns the text, each line break a `\n`.
 */
export const toHelpText = (text: string): string =>
  text
    .replaceAll('\r\n', '\n')
    .replace(hiddenCharacters, (character) =>
      keptCharacters.includes(character) ? character : '',
    );
