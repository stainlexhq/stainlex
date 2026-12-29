import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Draws the text of an update as plain paragraphs, one for each block of lines (F50, task 1733).
 *
 * @param text - the text, in Markdown. Its marks are shown as they are typed until task 1734 draws them.
 * @returns the paragraphs.
 */
export function renderUpdateText(text: string): SafeHtml {
  const paragraphs = text
    .split(/\r?\n[ \t]*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '');
  return safeHtml`${paragraphs.map((paragraph) => safeHtml`<p>${paragraph}</p>`)}`;
}
