import { drawMarkdown, type TextHeadingLevel } from './draw-markdown.function.js';
import { type SafeHtml, trustRenderedMarkup, safeHtml } from './safe-html.function.js';

/**
 * Draws the text of an update or a postmortem: Markdown with GitHub's tables, crossed-out text and plain addresses (F50,
 * SP-35, design part 3 §15).
 *
 * @remarks
 * Nothing in the text can run: see `drawMarkdown`.
 */
export class IncidentMarkdownService {
  /**
   * @param text - the text as the team wrote it.
   * @param firstHeading - the level its highest heading gets.
   * @param lead - plain words to put before it, in its first paragraph if it begins with one.
   * @returns the markup; empty for an empty text.
   */
  renderText(text: string, firstHeading: TextHeadingLevel, lead = ''): SafeHtml {
    const markup = drawMarkdown(text, firstHeading);
    if (lead === '') return trustRenderedMarkup(markup);
    const leadMarkup = safeHtml`${lead}`.toString();
    return trustRenderedMarkup(
      markup.startsWith('<p>')
        ? markup.replace('<p>', () => `<p>${leadMarkup} `)
        : `<p>${leadMarkup}</p>${markup === '' ? '' : `\n${markup}`}`,
    );
  }
}
