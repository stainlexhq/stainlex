import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';

import { isSafeLink } from './page-address.function.js';

/** The level of the heading an event's text stands under is one less, so that a page's headings stay in order. */
export type TextHeadingLevel = 3 | 4;

/**
 * What the page does not draw. It stays as it was typed.
 *
 * @remarks
 * - An image would be asked of another host, which the page never does; its address stays as a link.
 * - A footnote has an id, and two updates with a footnote would have the same one.
 * - A task's box is a field without a label.
 */
const notDrawn = [
  'labelStartImage',
  'gfmFootnoteDefinition',
  'gfmFootnoteCall',
  'gfmPotentialFootnoteCall',
  'tasklistCheck',
];

/**
 * Turns Markdown into markup in which nothing can run (F50, SP-35, design part 3 §15). `IncidentMarkdownService` draws the
 * page with it, and the script of the admin the preview, so that both follow the same rules.
 *
 * @remarks
 * `micromark` writes HTML in the text as text, so every tag in what it gives is its own; the replacements below rely on
 * that. A link that opens neither a page nor an email loses its address and keeps its words.
 *
 * @param text - the text as the team wrote it.
 * @param firstHeading - the level its highest heading gets.
 * @returns the markup; empty for an empty text.
 */
export function drawMarkdown(text: string, firstHeading: TextHeadingLevel): string {
  const drawn = micromark(text, {
    extensions: [gfm(), { disable: { null: notDrawn } }],
    htmlExtensions: [gfmHtml()],
  }).trim();
  return placeHeadings(drawn, firstHeading).replaceAll(
    /<a href="([^"]*)"[^>]*>([^]*?)<\/a>/g,
    (link: string, address: string, words: string) =>
      isSafeLink(address.replaceAll('&amp;', '&')) ? link : words,
  );
}

/** @returns the markup with its highest heading at a level, and the others as far under it as they were. */
function placeHeadings(markup: string, firstHeading: TextHeadingLevel): string {
  const headingTag = /<(\/?)h([1-6])>/g;
  const ranks = Array.from(markup.matchAll(headingTag), ([, , rank]) => Number(rank));
  const highest = Math.min(...ranks);
  return markup.replaceAll(headingTag, (_, slash: string, rank: string) => {
    const level = Math.min(Number(rank) - highest + firstHeading, 6);
    return `<${slash}h${String(level)}>`;
  });
}
