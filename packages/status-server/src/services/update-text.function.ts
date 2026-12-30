import { IncidentMarkdownService, type SafeHtml } from '@stainlex/status';

const markdown = new IncidentMarkdownService();

/**
 * Draws the text of an update the way the public page does. The script of the admin draws the same while somebody types.
 *
 * @param text - the text, in Markdown.
 * @returns the markup; its headings stand under the title of a panel.
 */
export function renderUpdateText(text: string): SafeHtml {
  return markdown.renderText(text, 3);
}
