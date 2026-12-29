import { SlackTextService } from '@stainlex/monitor';

const slackText = new SlackTextService();

/**
 * Characters that Slack reads as formatting and that no escape exists for, each with one that looks alike. An underscore
 * inside a word, as in `card_payments`, is no formatting and stays.
 */
const formattingReplacements: ReadonlyArray<readonly [RegExp, string]> = [
  [/\*/g, '∗'],
  [/~/g, '∼'],
  [/`/g, 'ˋ'],
  [/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '＿'],
  [/^>/gm, '›'],
];

/**
 * Makes a text show in Slack as it was written: no mention, no link and no formatting comes out of it (F50, design part 1
 * §2).
 *
 * @param text - the text, such as a component's name.
 * @param maximumLength - how many characters to keep; it is cut before it is escaped, so an escape is never cut in two.
 * @returns the text for a `mrkdwn` message.
 */
export function toSlackText(text: string, maximumLength: number): string {
  const characters = Array.from(text);
  const shortText =
    characters.length > maximumLength
      ? `${characters.slice(0, maximumLength - 1).join('')}…`
      : text;
  return slackText.escape(
    formattingReplacements.reduce(
      (replaced, [pattern, lookAlike]) => replaced.replace(pattern, lookAlike),
      shortText,
    ),
  );
}

/**
 * Makes a link of a Slack message.
 *
 * @param address - where it leads.
 * @param label - its text, from the code.
 * @returns the link; an empty text when the address is no web address.
 */
export function toSlackLink(address: string, label: string): string {
  if (!URL.canParse(address)) {
    return '';
  }
  const { protocol, href } = new URL(address);
  return protocol === 'https:' || protocol === 'http:'
    ? `<${slackText.escape(href).replaceAll('|', '%7C')}|${label}>`
    : '';
}
